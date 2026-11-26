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
  InspectionPage,
  JurisdictionList,
  PlaceEnvelope,
  Pins,
  Problem,
  SearchEnvelope,
  SimilarEnvelope,
  Status,
  SummaryEnvelope,
  SummaryListEnvelope,
  ViolationCatalogEnvelope,
} from "./types";

/** Takes a path under /v1 (like `/places/k7gvt5uz`) and returns the status and parsed body. */
export type Transport = (path: string) => Promise<{ status: number; body: unknown }>;

export class ApiError extends Error {
  readonly status: number;
  readonly problem: Problem;

  constructor(problem: Problem) {
    super(problem.detail ?? problem.title);
    this.name = "ApiError";
    this.status = problem.status;
    this.problem = problem;
  }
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
    pins: (jurisdiction: string) => get<Pins>(`/pins/${seg(jurisdiction)}`),
    grid: (jurisdiction: string) => get<GridCollection>("/grid", { jurisdiction }),
    feeds: (jurisdiction: string, limit?: number) =>
      get<FeedsEnvelope>("/feeds", { jurisdiction, limit }),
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
    similar: (id: string, limit?: number) =>
      get<SimilarEnvelope>(`/places/${seg(id)}/similar`, { limit }),

    area: (kind: AreaKind, key: string) => get<AreaEnvelope>(`/areas/${kind}/${seg(key)}`),
    areaBoundary: (kind: AreaKind, key: string) =>
      get<BoundaryFeature>(`/areas/${kind}/${seg(key)}/boundary`),
    boundaries: (jurisdiction: string, kind: AreaKind) =>
      get<BoundaryCollection>("/boundaries", { jurisdiction, kind }),

    chains: (jurisdiction: string, p: { q?: string; limit?: number; offset?: number } = {}) =>
      get<ChainListEnvelope>("/chains", { jurisdiction, ...p }),
    chain: (slug: string) => get<ChainEnvelope>(`/chains/${seg(slug)}`),
    chainPlaces: (slug: string, p: { sort?: string; limit?: number; offset?: number } = {}) =>
      get<ChainPlacesEnvelope>(`/chains/${seg(slug)}/places`, p),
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
    return { status: res.status, body };
  };
}
