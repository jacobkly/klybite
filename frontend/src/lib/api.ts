// Typed client for the Klybite read API. The transport decides where requests go
// (the real API over fetch, or the saved samples), so the same calls work everywhere.
import type {
  AreaEnvelope,
  AreaKind,
  AreaRefListEnvelope,
  BoundaryCollection,
  BoundaryFeature,
  ChainEnvelope,
  ChainListEnvelope,
  ChainPlacesEnvelope,
  FacetsEnvelope,
  FeedsEnvelope,
  GridCollection,
  InProgressCollection,
  InspectionPage,
  JurisdictionList,
  PlaceEnvelope,
  Pins,
  Problem,
  SearchEnvelope,
  Status,
  SummaryEnvelope,
  SummaryListEnvelope,
  ViolationCatalogEnvelope,
} from "./types";

/**
 * Takes a path under /v1 (like `/places/k7gvt5uz`) and returns the status and parsed body.
 * `retryAfter` is the Retry-After header in seconds, when the API sent one.
 */
export type Transport = (path: string) => Promise<{ status: number; body: unknown; retryAfter?: number }>;

/**
 * Set on a 429. Next keeps a digest that's already there, and the digest is the one thing that
 * reaches error.tsx from the server in production, so this is how the page knows it was "busy".
 */
export const BUSY_DIGEST = "klybite-busy";

export class ApiError extends Error {
  readonly status: number;
  readonly problem: Problem;
  readonly digest?: string;

  constructor(problem: Problem) {
    super(problem.detail ?? problem.title);
    this.name = "ApiError";
    this.status = problem.status;
    this.problem = problem;
    if (problem.status === 429) this.digest = BUSY_DIGEST;
  }
}

/** True when the API is rate limiting us, whether the error was thrown here or on the server. */
export function isBusy(err: unknown): boolean {
  if (err instanceof ApiError) return err.status === 429;
  return typeof err === "object" && err !== null && (err as { digest?: unknown }).digest === BUSY_DIGEST;
}

type RetryOptions = {
  /** Every try, the first one included. */
  tries: number;
  /** The longest single wait in ms. If the API asks for longer, give up now instead. */
  maxWait: number;
  sleep?: (ms: number) => Promise<void>;
};

const BACKOFF_MS = 500;
const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Retries a 429 quietly. Waits as long as the API asks, or backs off, then hands back the last reply. */
export function retryOnBusy(transport: Transport, { tries, maxWait, sleep = wait }: RetryOptions): Transport {
  return async (path) => {
    for (let attempt = 1; ; attempt++) {
      const res = await transport(path);
      if (res.status !== 429 || attempt >= tries) return res;
      const ms = res.retryAfter !== undefined ? res.retryAfter * 1000 : BACKOFF_MS * 2 ** (attempt - 1);
      if (ms > maxWait) return res;
      await sleep(ms);
    }
  };
}

/** Reads a Retry-After header, which is either seconds or a date. */
export function parseRetryAfter(value: string | null, now = Date.now()): number | undefined {
  if (!value) return undefined;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds);
  const at = Date.parse(value);
  return Number.isNaN(at) ? undefined : Math.max(0, (at - now) / 1000);
}

type Params = Record<string, string | number | boolean | null | undefined>;

function withQuery(path: string, params: Params = {}): string {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    query.set(key, String(value));
  }
  const qs = query.toString();
  return qs ? `${path}?${qs}` : path;
}

const seg = encodeURIComponent;

function isProblem(body: unknown): body is Problem {
  return typeof body === "object" && body !== null && "title" in body && "status" in body;
}

export function createApi(transport: Transport) {
  async function get<T>(path: string, params?: Params): Promise<T> {
    const { status, body } = await transport(withQuery(path, params));
    if (status >= 200 && status < 300) return body as T;
    throw new ApiError(
      isProblem(body) ? body : { type: "about:blank", title: "Request failed", status },
    );
  }

  return {
    jurisdictions: () => get<JurisdictionList>("/jurisdictions"),
    status: () => get<Status>("/status"),
    pins: () => get<Pins>("/pins"),
    grid: (jurisdiction: string) => get<GridCollection>("/grid", { jurisdiction }),
    feeds: (limit?: number) => get<FeedsEnvelope>("/feeds", { limit }),
    facets: (jurisdiction: string) => get<FacetsEnvelope>("/facets", { jurisdiction }),
    violationCodes: () => get<ViolationCatalogEnvelope>("/violation-codes"),

    search: (p: { q: string; lat?: number; lng?: number; limit?: number; cursor?: string }) =>
      get<SearchEnvelope>("/search", p),
    areas: (p: { q: string; jurisdiction?: string; kind?: AreaKind; limit?: number }) =>
      get<AreaRefListEnvelope>("/areas", p),

    place: (id: string) => get<PlaceEnvelope>(`/places/${seg(id)}`),
    placeSummary: (id: string) => get<SummaryEnvelope>(`/places/${seg(id)}/summary`),
    placeInspections: (id: string, cursor?: string, limit?: number) =>
      get<InspectionPage>(`/places/${seg(id)}/inspections`, { limit, cursor }),
    nearby: (id: string, p: { limit?: number; type?: string } = {}) =>
      get<SummaryListEnvelope>(`/places/${seg(id)}/nearby`, p),

    area: (kind: AreaKind, key: string) => get<AreaEnvelope>(`/areas/${kind}/${seg(key)}`),
    areaBoundary: (kind: AreaKind, key: string) =>
      get<BoundaryFeature>(`/areas/${kind}/${seg(key)}/boundary`),
    /** `full` outlines line up exactly where two areas meet. The usual ones are lighter. */
    boundaries: (jurisdiction: string, kind: AreaKind, detail?: "low" | "full") =>
      get<BoundaryCollection>("/boundaries", { jurisdiction, kind, detail }),
    /** The borders of the counties we're working on, which aren't on the map yet. */
    countiesInProgress: () => get<InProgressCollection>("/boundaries/in-progress"),

    chains: (jurisdiction: string, p: { q?: string; limit?: number; offset?: number } = {}) =>
      get<ChainListEnvelope>("/chains", { jurisdiction, ...p }),
    chain: (slug: string, jurisdiction?: string | null) =>
      get<ChainEnvelope>(`/chains/${seg(slug)}`, { jurisdiction }),
    chainPlaces: (
      slug: string,
      p: { jurisdiction?: string | null; sort?: string; limit?: number; offset?: number } = {},
    ) => get<ChainPlacesEnvelope>(`/chains/${seg(slug)}/places`, p),
  };
}

export type Api = ReturnType<typeof createApi>;

/** A transport that calls a real API base like `http://localhost:8000/v1`. No cookies. */
export function fetchTransport(base: string, init: RequestInit = {}): Transport {
  return async (path) => {
    const res = await fetch(`${base}${path}`, {
      ...init,
      credentials: "omit",
      headers: { accept: "application/json", ...init.headers },
    });
    const type = res.headers.get("content-type") ?? "";
    const body: unknown = type.includes("json") ? await res.json() : await res.text();
    return { status: res.status, body, retryAfter: parseRetryAfter(res.headers.get("retry-after")) };
  };
}
