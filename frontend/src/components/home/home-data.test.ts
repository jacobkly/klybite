import feedsSample from "@samples/feeds.json";
import jurisdictionsSample from "@samples/jurisdictions.json";
import pinsSample from "@samples/pins.json";
import type { Api } from "@/lib/api";
import type { FeedItem } from "@/lib/lists";
import { decodePins, type Pin } from "@/lib/pins";
import type { Feeds, Tier } from "@/lib/types";
import { loadHome, picturePins, pickSigns } from "./home-data";

const feeds = (feedsSample as unknown as { data: Feeds }).data;
const now = new Date("2026-12-24T20:00:00Z");
const HOUR = 36e5;

const base = feeds.recently_inspected[0]!;
const place = (id: string, tier: Tier, over: Partial<FeedItem> = {}): FeedItem => ({
  ...base,
  id,
  display_name: `Cafe ${id}`,
  klybite: { ...base.klybite, tier },
  last_inspection_date: "2026-12-20",
  ...over,
});
const only = (recently_inspected: FeedItem[], recent_closures: FeedItem[] = []) =>
  ({ ...feeds, recently_inspected, recent_closures, biggest_improvements: [] }) as unknown as Feeds;

type HomeApi = Pick<Api, "jurisdictions" | "feeds" | "pins" | "placeSummary">;
const working = {
  jurisdictions: async () => jurisdictionsSample,
  feeds: async () => feedsSample,
  pins: async () => (pinsSample as { data?: unknown }).data ?? pinsSample,
  placeSummary: async () => Promise.reject(new Error("not here")),
} as unknown as HomeApi;
const down = () => Promise.reject(new Error("down"));

describe("pickSigns", () => {
  it("shows one of each letter, in order", () => {
    const some = [place("d", "D"), place("c", "C"), place("a", "A"), place("b", "B"), place("a2", "A")];
    expect(pickSigns(only(some), now).map((p) => p.klybite.tier)).toEqual(["A", "B", "C", "D"]);
  });

  it("finds a D in the closures when the other lists hold none", () => {
    const shut = place("shut", "D", { closed_on: "2026-12-19" });
    expect(pickSigns(only([], [shut]), now).map((p) => p.id)).toEqual(["shut"]);
  });

  it("leaves out a place with no letter yet, and a closure whose letter hasn't caught up", () => {
    const shut = place("shut", "C", { closed_on: "2026-12-19" });
    expect(pickSigns(only([place("n", "NEW"), shut], [shut]), now)).toEqual([]);
  });

  it("skips dates that haven't happened and names too long for the shop", () => {
    const later = place("later", "A", { last_inspection_date: "2026-12-29" });
    const long = place("long", "A", { display_name: "The Very Long Name Of A Restaurant Downtown" });
    expect(pickSigns(only([later, long]), now)).toEqual([]);
  });

  it("prefers a name a shop would paint over its door", () => {
    const picked = pickSigns(only([place("x", "A", { display_name: "Food Group LLC" }), place("y", "A", { display_name: "Corner Cafe" })]), now);
    expect(picked.map((p) => p.id)).toEqual(["y"]);
  });

  it("leaves out a store, which has no letter of its own", () => {
    expect(pickSigns(only([place("counter", "A", { permits: 3 })]), now)).toEqual([]);
  });

  it("changes places each hour and stays put within it", () => {
    const some = only([place("one", "A"), place("two", "A")]);
    const at = (ms: number) => pickSigns(some, new Date(now.getTime() + ms))[0]!.id;
    expect(at(HOUR / 2)).toBe(at(0));
    expect(at(HOUR)).not.toBe(at(0));
    expect(at(2 * HOUR)).toBe(at(0));
  });
});

describe("picturePins", () => {
  const pin = (id: string, over: Partial<Pin> = {}) =>
    ({ id, lng: -122.3355, lat: 47.6083, tier: "A", recentlyClosed: false, ...over }) as Pin;

  it("puts a place in the middle of the picture where the picture's middle is", () => {
    expect(picturePins([pin("a")])).toEqual([{ id: "a", tier: "A", x: 50, y: 50 }]);
  });

  it("puts north up and east to the right", () => {
    const [p] = picturePins([pin("a", { lng: -122.32, lat: 47.615 })]);
    expect(p!.x).toBeGreaterThan(50);
    expect(p!.y).toBeLessThan(50);
  });

  it("leaves out places that overlap, are off the picture, closed or unrated", () => {
    const kept = picturePins([
      pin("a"),
      pin("b", { lng: -122.335 }),
      pin("c", { lng: -121 }),
      pin("d", { lng: -122.32, recentlyClosed: true }),
      pin("e", { lng: -122.35, tier: "UNRATED" }),
    ]);
    expect(kept.map((p) => p.id)).toEqual(["a"]);
  });
});

describe("loadHome", () => {
  it("fills every part from the API", async () => {
    const home = await loadHome(working, now);
    expect(home.counties.length).toBeGreaterThan(0);
    expect(home.signs.length).toBeGreaterThan(0);
    expect(home.inspected).toHaveLength(6);
    expect(home.closed).toHaveLength(5);
    expect(home.closed.every((p) => p.closed_on)).toBe(true);
    expect(home.counts).not.toBeNull();
  });

  it("looks up a place on the map for a letter the feeds don't have", async () => {
    const tiers = new Map(decodePins(await working.pins()).map((p) => [p.id, p.tier]));
    const asked: string[] = [];
    const home = await loadHome(
      {
        ...working,
        feeds: async () => ({ data: only([place("a", "A"), place("b", "B"), place("d", "D")]) }),
        placeSummary: async (id: string) => {
          asked.push(id);
          return { data: place(id, tiers.get(id)!) };
        },
      } as unknown as HomeApi,
      now,
    );
    expect(home.signs.map((p) => p.klybite.tier)).toEqual(["A", "B", "C", "D"]);
    expect(asked).toHaveLength(8);
    expect(asked.every((id) => tiers.get(id) === "C")).toBe(true);
  });

  it("drops inspections and closures dated in the future", async () => {
    const data = only(
      [place("later", "A", { last_inspection_date: "2026-12-25" }), place("today", "A", { last_inspection_date: "2026-12-24" })],
      [place("soon", "D", { closed_on: "2026-12-26" })],
    );
    const home = await loadHome({ ...working, feeds: async () => ({ data }) } as unknown as HomeApi, now);
    expect(home.inspected.map((p) => p.id)).toEqual(["today"]);
    expect(home.closed).toEqual([]);
  });

  it("says which counter of a store is closed", async () => {
    const [one] = feeds.recently_inspected.filter((p) => p.counters.length > 1);
    const ids = one!.counters.map((c) => c.id);
    const store = place(ids[0]!, "A", { counters: one!.counters, permits: ids.length });
    const data = only([store], [place(ids[1]!, "D", { closed_on: "2026-12-19" })]);
    const home = await loadHome({ ...working, feeds: async () => ({ data }) } as unknown as HomeApi, now);
    expect(home.inspected[0]!.closed_counters).toEqual([ids[1]]);
    expect(home.inspected[0]!.closed_on).toBeUndefined();
  });

  it("keeps the other parts when one fails", async () => {
    const noFeeds = await loadHome({ ...working, feeds: down }, now);
    expect(noFeeds.signs).toEqual([]);
    expect(noFeeds.counts).not.toBeNull();
    const noPins = await loadHome({ ...working, pins: down }, now);
    expect(noPins.counts).toBeNull();
    expect(noPins.picture).toEqual([]);
    expect(noPins.inspected.length).toBeGreaterThan(0);
  });

  it("gives up on an API that never answers", async () => {
    const never = () => new Promise<never>(() => undefined);
    const home = await loadHome({ jurisdictions: never, feeds: never, pins: never, placeSummary: never }, now, 10);
    expect(home).toEqual({ counties: [], signs: [], inspected: [], closed: [], picture: [], counts: null });
  });
});
