import { ApiError, createApi, type Transport } from "./api";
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
    await api.feeds("us-wa-king");
    await api.area("city", "seattle");
    expect(paths).toEqual([
      "/search?q=pho+tai&lat=47.6062&lng=-122.3321",
      "/places/k7gvt5uz/inspections?cursor=abc%3D",
      "/feeds?jurisdiction=us-wa-king",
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
