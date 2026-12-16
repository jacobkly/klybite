import {
  ApiError,
  BUSY_DIGEST,
  createApi,
  fetchTransport,
  isBusy,
  parseRetryAfter,
  retryOnBusy,
  type Transport,
} from "./api";
import { sampleTransport } from "./samples-fs";

function recording(): { transport: Transport; paths: string[] } {
  const paths: string[] = [];
  return {
    paths,
    transport: async (path) => {
      paths.push(path);
      return { status: 200, body: { data: [], meta: {} } };
    },
  };
}

describe("createApi", () => {
  it("builds paths with stable query order and skips empty params", async () => {
    const { transport, paths } = recording();
    const api = createApi(transport);
    await api.search({ q: "pho tai", lat: 47.6062, lng: -122.3321, cursor: undefined });
    await api.placeInspections("k7gvt5uz", "abc=");
    await api.feeds();
    await api.chain("safeway", "us-wa-king");
    await api.area("city", "seattle");
    expect(paths).toEqual([
      "/search?q=pho+tai&lat=47.6062&lng=-122.3321",
      "/places/k7gvt5uz/inspections?cursor=abc%3D",
      "/feeds",
      "/chains/safeway?jurisdiction=us-wa-king",
      "/areas/city/seattle",
    ]);
  });

  it("escapes ids so a path can't be smuggled in", async () => {
    const { transport, paths } = recording();
    await createApi(transport).place("../auth/me");
    expect(paths).toEqual(["/places/..%2Fauth%2Fme"]);
  });

  it("reads a real place from the samples", async () => {
    const api = createApi(sampleTransport);
    const { data, meta } = await api.place("k7gvt5uz");
    expect(data.display_name).toBe("Tan Dinh Deli");
    expect(data.klybite_rating?.tier).toBe("A");
    expect(meta.attribution).toMatch(/King County/);
  });

  it("follows a cursor to the second page", async () => {
    const api = createApi(sampleTransport);
    const first = await api.placeInspections("k7gvt5uz");
    expect(first.next_cursor).toBeTruthy();
    const second = await api.placeInspections("k7gvt5uz", first.next_cursor ?? undefined);
    expect(second.data.length).toBeGreaterThan(0);
    expect(second.data[0]?.date).not.toBe(first.data[0]?.date);
  });

  it("throws an ApiError carrying the problem for a 404", async () => {
    const api = createApi(sampleTransport);
    const err = await api.place("notaplace").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(404);
    expect((err as ApiError).problem.title).toBe("Not Found");
  });

  it("makes a problem when the body isn't one", async () => {
    const api = createApi(async () => ({ status: 502, body: "Bad Gateway" }));
    const err = (await api.status().catch((e: unknown) => e)) as ApiError;
    expect(err.status).toBe(502);
    expect(err.problem).toEqual({ type: "about:blank", title: "Request failed", status: 502 });
  });
});

const BUSY = { status: 429, body: { type: "about:blank", title: "Too Many Requests", status: 429 } };
const OK = { status: 200, body: { data: [], meta: {} } };

/** A transport that answers from a script, one reply per call, and counts the calls. */
function scripted(...replies: { status: number; body: unknown; retryAfter?: number }[]) {
  let calls = 0;
  const transport: Transport = async () => replies[Math.min(calls++, replies.length - 1)]!;
  return { transport, calls: () => calls };
}

describe("busy errors", () => {
  it("marks a 429 so the error page can tell it apart", async () => {
    const err = await createApi(async () => BUSY)
      .status()
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).digest).toBe(BUSY_DIGEST);
    expect(isBusy(err)).toBe(true);
  });

  it("still knows it's busy after crossing from the server, where only the digest survives", () => {
    expect(isBusy(Object.assign(new Error("An error occurred"), { digest: BUSY_DIGEST }))).toBe(true);
  });

  it("doesn't call other errors busy", async () => {
    const err = await createApi(sampleTransport)
      .place("notaplace")
      .catch((e: unknown) => e);
    expect(isBusy(err)).toBe(false);
    expect((err as ApiError).digest).toBeUndefined();
    expect(isBusy(new Error("boom"))).toBe(false);
    expect(isBusy(null)).toBe(false);
  });
});

describe("retryOnBusy", () => {
  it("passes anything but a 429 straight through", async () => {
    const sleep = vi.fn(async () => undefined);
    const { transport, calls } = scripted({ status: 404, body: {} });
    const res = await retryOnBusy(transport, { tries: 3, maxWait: 4000, sleep })("/places/x");
    expect(res.status).toBe(404);
    expect(calls()).toBe(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it("waits and tries again quietly, backing off each time", async () => {
    const sleep = vi.fn(async () => undefined);
    const { transport, calls } = scripted(BUSY, BUSY, OK);
    const res = await retryOnBusy(transport, { tries: 3, maxWait: 4000, sleep })("/status");
    expect(res.status).toBe(200);
    expect(calls()).toBe(3);
    expect(sleep.mock.calls).toEqual([[500], [1000]]);
  });

  it("waits as long as the API asks", async () => {
    const sleep = vi.fn(async () => undefined);
    const { transport } = scripted({ ...BUSY, retryAfter: 2 }, OK);
    await retryOnBusy(transport, { tries: 3, maxWait: 4000, sleep })("/status");
    expect(sleep.mock.calls).toEqual([[2000]]);
  });

  it("gives up after the last try and hands back the 429", async () => {
    const sleep = vi.fn(async () => undefined);
    const { transport, calls } = scripted(BUSY);
    const api = createApi(retryOnBusy(transport, { tries: 2, maxWait: 1000, sleep }));
    const err = await api.status().catch((e: unknown) => e);
    expect(isBusy(err)).toBe(true);
    expect(calls()).toBe(2);
  });

  it("doesn't wait at all when the API asks for longer than the limit", async () => {
    const sleep = vi.fn(async () => undefined);
    const { transport, calls } = scripted({ ...BUSY, retryAfter: 60 }, OK);
    const res = await retryOnBusy(transport, { tries: 3, maxWait: 4000, sleep })("/status");
    expect(res.status).toBe(429);
    expect(calls()).toBe(1);
    expect(sleep).not.toHaveBeenCalled();
  });
});

describe("parseRetryAfter", () => {
  const now = Date.parse("2026-11-25T20:00:00Z");

  it("reads seconds or a date", () => {
    expect(parseRetryAfter("3", now)).toBe(3);
    expect(parseRetryAfter("Wed, 25 Nov 2026 20:00:05 GMT", now)).toBe(5);
    expect(parseRetryAfter("Wed, 25 Nov 2026 19:59:00 GMT", now)).toBe(0);
  });

  it("ignores a missing or broken header", () => {
    expect(parseRetryAfter(null, now)).toBeUndefined();
    expect(parseRetryAfter("", now)).toBeUndefined();
    expect(parseRetryAfter("soon", now)).toBeUndefined();
  });
});

describe("fetchTransport", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("sends no cookies and passes Retry-After along", async () => {
    const fetch = vi.fn(
      async () =>
        new Response(JSON.stringify(BUSY.body), {
          status: 429,
          headers: { "content-type": "application/problem+json", "retry-after": "4" },
        }),
    );
    vi.stubGlobal("fetch", fetch);
    const res = await fetchTransport("https://api.example.test/v1")("/status");
    expect(res).toEqual({ status: 429, body: BUSY.body, retryAfter: 4 });
    expect(fetch).toHaveBeenCalledWith(
      "https://api.example.test/v1/status",
      expect.objectContaining({ credentials: "omit" }),
    );
  });
});
