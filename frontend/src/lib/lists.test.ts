import { createApi, type Transport } from "./api";
import { CHAIN_PAGE_SIZE, chainHref, chainQuery, isAreaKind, loadArea, loadChain, pageRange } from "./lists";
import { sampleTransport } from "./samples-fs";

const api = createApi(sampleTransport);

function spyApi() {
  const calls: string[] = [];
  const spy: Transport = async (path) => {
    calls.push(path);
    return sampleTransport(path);
  };
  return { api: createApi(spy), calls };
}

describe("chainQuery", () => {
  it("defaults to the first page, best first", () => {
    expect(chainQuery({})).toEqual({ sort: "best", page: 1 });
  });

  it("reads the sort and page", () => {
    expect(chainQuery({ sort: "worst", page: "3" })).toEqual({ sort: "worst", page: 3 });
    expect(chainQuery({ sort: ["name", "worst"] })).toEqual({ sort: "name", page: 1 });
  });

  it("ignores values it doesn't know", () => {
    expect(chainQuery({ sort: "random", page: "-2" })).toEqual({ sort: "best", page: 1 });
    expect(chainQuery({ page: "2.5" })).toEqual({ sort: "best", page: 1 });
    expect(chainQuery({ page: "abc" })).toEqual({ sort: "best", page: 1 });
  });
});

describe("chainHref", () => {
  it("leaves the defaults out", () => {
    expect(chainHref("safeway", { sort: "best", page: 1 })).toBe("/chains/safeway");
  });

  it("keeps the sort and page", () => {
    expect(chainHref("safeway", { sort: "worst", page: 2 })).toBe("/chains/safeway?sort=worst&page=2");
    expect(chainHref("safeway", { sort: "best", page: 3 })).toBe("/chains/safeway?page=3");
  });
});

describe("pageRange", () => {
  it("says which rows a page holds", () => {
    expect(pageRange(1, 100, 291)).toEqual({ from: 1, to: 100, prev: null, next: 2 });
    expect(pageRange(3, 100, 291)).toEqual({ from: 201, to: 291, prev: 2, next: null });
  });

  it("is null past the end or when there's nothing", () => {
    expect(pageRange(4, 100, 291)).toBeNull();
    expect(pageRange(1, 100, 0)).toBeNull();
  });
});

describe("isAreaKind", () => {
  it("knows the five kinds", () => {
    for (const k of ["city", "zip", "neighborhood", "cdp", "county"]) expect(isAreaKind(k)).toBe(true);
    expect(isAreaKind("state")).toBe(false);
  });
});

describe("loadArea", () => {
  it("loads a city, a ZIP and a neighborhood", async () => {
    expect((await loadArea(api, "city", "seattle"))?.area.name).toBe("Seattle");
    expect((await loadArea(api, "zip", "98101"))?.area.places).toBe(454);
    const n = await loadArea(api, "neighborhood", "central-business-district");
    expect(n?.area.name).toBe("Central Business District");
    expect(n?.attribution).toMatch(/King County/);
  });

  it("is null for an area that doesn't exist", async () => {
    expect(await loadArea(api, "city", "atlantis")).toBeNull();
  });
});

describe("loadChain", () => {
  it("loads the chain and one page of its locations", async () => {
    const { api, calls } = spyApi();
    const c = await loadChain(api, "safeway", { sort: "best", page: 1 });
    expect(c?.chain.name).toBe("Safeway");
    expect(c?.places?.length).toBe(CHAIN_PAGE_SIZE);
    expect(c?.total).toBe(291);
    expect(c?.attribution).toMatch(/King County/);
    expect(calls).toEqual(["/chains/safeway", `/chains/safeway/places?limit=${CHAIN_PAGE_SIZE}`]);
  });

  it("asks for the sort and offset", async () => {
    const { api, calls } = spyApi();
    await loadChain(api, "safeway", { sort: "worst", page: 2 });
    expect(calls[1]).toBe(`/chains/safeway/places?sort=worst&limit=${CHAIN_PAGE_SIZE}&offset=${CHAIN_PAGE_SIZE}`);
  });

  it("is null for a chain that doesn't exist", async () => {
    expect(await loadChain(api, "notachain", { sort: "best", page: 1 })).toBeNull();
  });

  it("still shows the summary when the list fails", async () => {
    const failing: Transport = async (path) =>
      path.includes("/places")
        ? { status: 503, body: { type: "about:blank", title: "Unavailable", status: 503 } }
        : sampleTransport(path);
    const c = await loadChain(createApi(failing), "safeway", { sort: "best", page: 1 });
    expect(c?.chain.name).toBe("Safeway");
    expect(c?.places).toBeNull();
  });

  it("throws when the API is down", async () => {
    const down: Transport = async () => ({
      status: 503,
      body: { type: "about:blank", title: "Unavailable", status: 503 },
    });
    await expect(loadChain(createApi(down), "safeway", { sort: "best", page: 1 })).rejects.toThrow();
  });
});
