import { MAX_RECENT, RECENT_KEY, parseRecent, rememberSearch } from "./recent-searches";

const saved = () => parseRecent(window.localStorage.getItem(RECENT_KEY) ?? "");

beforeEach(() => window.localStorage.clear());

describe("recent searches", () => {
  it("keeps the newest first, once each, up to a limit", () => {
    for (const q of ["pho", "tacos", "  Pho ", "a", "b", "c", "d", "e"]) rememberSearch(q);
    expect(saved()).toEqual(["e", "d", "c", "b", "a", "Pho"]);
    expect(saved()).toHaveLength(MAX_RECENT);
  });

  it("skips an empty search", () => {
    rememberSearch("   ");
    expect(window.localStorage.getItem(RECENT_KEY)).toBeNull();
  });

  it("ignores anything odd in storage", () => {
    expect(parseRecent("")).toEqual([]);
    expect(parseRecent("{not json")).toEqual([]);
    expect(parseRecent('{"a":1}')).toEqual([]);
    expect(parseRecent('["pho", 3, "", null, " x "]')).toEqual(["pho"]);
  });

  it("doesn't throw when storage is blocked", () => {
    const set = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("blocked");
    });
    expect(() => rememberSearch("pho")).not.toThrow();
    set.mockRestore();
  });
});
