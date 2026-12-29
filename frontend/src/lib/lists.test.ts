import { createApi, type Transport } from "./api";
import {
  CHAIN_PAGE_SIZE,
  FEED_MAX,
  FEED_SLUGS,
  chainHref,
  chainQuery,
  feedCount,
  feedItems,
  feedNote,
  isAreaKind,
  isFeedSlug,
  loadArea,
  loadChain,
  loadFeeds,
  pageRange,
} from "./lists";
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
    expect(chainQuery({})).toEqual({ sort: "best", page: 1, county: null });
  });

  it("reads the sort and page", () => {
    expect(chainQuery({ sort: "worst", page: "3" })).toEqual({ sort: "worst", page: 3, county: null });
    expect(chainQuery({ sort: ["name", "worst"] })).toEqual({ sort: "name", page: 1, county: null });
  });

  it("reads the county, for a chain that's in more than one", () => {
    expect(chainQuery({ county: "us-wa-snohomish" }).county).toBe("us-wa-snohomish");
    expect(chainQuery({ county: "" }).county).toBeNull();
  });

  it("ignores values it doesn't know", () => {
    expect(chainQuery({ sort: "random", page: "-2" })).toEqual({ sort: "best", page: 1, county: null });
    expect(chainQuery({ page: "2.5" })).toEqual({ sort: "best", page: 1, county: null });
    expect(chainQuery({ page: "abc" })).toEqual({ sort: "best", page: 1, county: null });
  });
});

describe("chainHref", () => {
  it("leaves the defaults out", () => {
    expect(chainHref("safeway", { sort: "best", page: 1, county: null })).toBe("/chains/safeway");
  });

  it("keeps the sort and page", () => {
    expect(chainHref("safeway", { sort: "worst", page: 2, county: null })).toBe("/chains/safeway?sort=worst&page=2");
    expect(chainHref("safeway", { sort: "best", page: 3, county: null })).toBe("/chains/safeway?page=3");
  });

  it("keeps the county", () => {
    expect(chainHref("safeway", { sort: "worst", page: 1, county: "us-wa-king" })).toBe(
      "/chains/safeway?county=us-wa-king&sort=worst",
    );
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
    expect((await loadArea(api, "zip", "98101"))?.area.places).toBe(459);
    const n = await loadArea(api, "neighborhood", "central-business-district");
    expect(n?.area.name).toBe("Central Business District");
    expect(n?.attribution).toMatch(/King County/);
  });

  it("is null for an area that doesn't exist", async () => {
    expect(await loadArea(api, "city", "atlantis")).toBeNull();
  });
});

describe("feeds", () => {
  it("knows the three feed pages", () => {
    expect(FEED_SLUGS.every(isFeedSlug)).toBe(true);
    expect(isFeedSlug("food-trucks")).toBe(false);
  });

  it("loads every feed in one call", async () => {
    const { api, calls } = spyApi();
    const { feeds, attribution } = await loadFeeds(api, FEED_MAX);
    expect(calls).toEqual([`/feeds?limit=${FEED_MAX}`]);
    expect(feedItems(feeds, "recently-inspected")).toHaveLength(10);
    expect(feedItems(feeds, "recent-closures")[0]?.closed_on).toBe("2026-12-22");
    expect(feedItems(feeds, "biggest-improvements")[0]?.was?.tier).toBe("D");
    expect(attribution).toMatch(/King County/);
  });

  it("leaves out dates that haven't happened yet, which are typos at the source", async () => {
    const { feeds } = await loadFeeds(api, undefined, new Date("2026-12-01T20:00:00Z"));
    expect(feeds.recent_closures.every((p) => p.closed_on! <= "2026-12-01")).toBe(true);
    expect(feeds.recent_closures.length).toBeGreaterThan(0);
    expect(feeds.recently_inspected.every((p) => p.last_inspection_date! <= "2026-12-01")).toBe(true);
  });

  it("gives each row the fact that put it in the feed", async () => {
    const { feeds } = await loadFeeds(api);
    const first = (slug: (typeof FEED_SLUGS)[number]) => feedItems(feeds, slug)[0]!;
    expect(feedNote("recently-inspected", first("recently-inspected"))).toBe("Inspected Dec 29, 2026");
    expect(feedNote("recent-closures", first("recent-closures"))).toBe("Closed Dec 22, 2026");
    expect(feedNote("biggest-improvements", first("biggest-improvements"))).toBe("Up from a D in Dec 2025");
  });

  it("puts the count with the feed it belongs to", async () => {
    const { feeds } = await loadFeeds(api);
    const counted = { ...feeds, counts: { ...feeds.counts, closures_30d: 6 } };
    expect(feedCount("recent-closures", counted)).toBe("6 closures in King County in the last 30 days.");
    expect(feedCount("biggest-improvements", feeds)).toBe("485 places moved up to an A or B in the last 12 months.");
    expect(feedCount("recently-inspected", feeds)).toBeNull();
  });

  it("counts no closures when no county here publishes them", async () => {
    const { feeds } = await loadFeeds(api);
    const none = { ...feeds, counts: { ...feeds.counts, closures_30d: null, closures_in: [] } };
    expect(feedCount("recent-closures", none)).toBeNull();
  });
});

describe("loadChain", () => {
  it("loads the chain and one page of its locations", async () => {
    const { api, calls } = spyApi();
    const c = await loadChain(api, "safeway", { sort: "best", page: 1, county: null });
    expect(c?.chain.name).toBe("Safeway");
    expect(c?.places?.length).toBe(58);
    expect(c?.total).toBe(58);
    // Each store once, with all of its permits inside
    expect(c?.places?.reduce((n, p) => n + Math.max(p.counters.length, 1), 0)).toBe(c?.chain.permits);
    expect(c?.attribution).toMatch(/King County/);
    expect(calls).toEqual(["/chains/safeway", `/chains/safeway/places?limit=${CHAIN_PAGE_SIZE}`]);
  });

  it("asks for the sort and offset", async () => {
    const { api, calls } = spyApi();
    await loadChain(api, "safeway", { sort: "worst", page: 2, county: null });
    expect(calls[1]).toBe(`/chains/safeway/places?sort=worst&limit=${CHAIN_PAGE_SIZE}&offset=${CHAIN_PAGE_SIZE}`);
  });

  it("asks for one county's locations when the URL names it", async () => {
    const { api, calls } = spyApi();
    await loadChain(api, "safeway", { sort: "best", page: 1, county: "us-wa-king" });
    expect(calls).toEqual([
      "/chains/safeway?jurisdiction=us-wa-king",
      `/chains/safeway/places?jurisdiction=us-wa-king&limit=${CHAIN_PAGE_SIZE}`,
    ]);
  });

  it("is null for a chain that doesn't exist", async () => {
    expect(await loadChain(api, "notachain", { sort: "best", page: 1, county: null })).toBeNull();
  });

  it("still shows the summary when the list fails", async () => {
    const failing: Transport = async (path) =>
      path.includes("/places")
        ? { status: 503, body: { type: "about:blank", title: "Unavailable", status: 503 } }
        : sampleTransport(path);
    const c = await loadChain(createApi(failing), "safeway", { sort: "best", page: 1, county: null });
    expect(c?.chain.name).toBe("Safeway");
    expect(c?.places).toBeNull();
  });

  it("throws when the API is down", async () => {
    const down: Transport = async () => ({
      status: 503,
      body: { type: "about:blank", title: "Unavailable", status: 503 },
    });
    await expect(loadChain(createApi(down), "safeway", { sort: "best", page: 1, county: null })).rejects.toThrow();
  });
});
