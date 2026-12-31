import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import pinsSample from "@samples/pins.json";
import emptySample from "@samples/search-no-results.json";
import searchSample from "@samples/search.json";
import { ApiError } from "@/lib/api";
import { NO_FILTERS } from "@/lib/filters";
import type { PlaceSummary } from "@/lib/types";
import { DESKTOP, ROOMY, WIDE } from "@/lib/use-media";
import { MapView } from "./MapView";
import type { MapSearch } from "./useMapSearch";

const search = vi.fn();
const areas = vi.fn();
const never = () => new Promise(() => {});
const pins = vi.fn(never);
const mapKit = vi.fn(never);
const boundaries = vi.fn();
const countiesInProgress = vi.fn();
const createMap = vi.fn();
const drawCounties = vi.fn();
vi.mock("@/lib/api-client", () => ({
  clientApi: {
    search: (p: unknown) => search(p),
    areas: (p: unknown) => areas(p),
    pins: () => pins(),
    place: () => never(),
    placeSummary: () => never(),
    boundaries: (slug: string) => boundaries(slug),
    countiesInProgress: () => countiesInProgress(),
  },
}));
// The real map needs WebGL. These tests are about search and what's around the map.
vi.mock("./live-map", () => ({
  loadMapKit: () => mapKit(),
  createMap: () => createMap(),
  addCounties: () => {},
  addPinLayers: () => {},
  drawPins: () => {},
  raisePin: () => {},
  drawCounties: (...args: unknown[]) => drawCounties(...args),
}));

/** Just enough of a map to see where it's told to go. */
function fakeMap(zoom: number) {
  const container = document.createElement("div");
  return {
    zoom,
    getZoom() {
      return this.zoom;
    },
    easeTo: vi.fn(function (this: { zoom: number }, to: { zoom?: number }) {
      if (to.zoom) this.zoom = to.zoom;
    }),
    fitBounds: vi.fn(),
    project: () => ({ x: 0, y: 0 }),
    unproject: () => ({ lng: -122, lat: 47 }),
    once: (_: string, ready: () => void) => ready(),
    on: () => {},
    off: () => {},
    resize: () => {},
    panBy: () => {},
    remove: () => {},
    getCanvas: () => document.createElement("canvas"),
    getContainer: () => container,
  };
}

const results = searchSample.data as PlaceSummary[];
const OFFICIAL = [
  {
    county: "King County",
    options: [
      { key: "1", label: "Excellent" },
      { key: "2", label: "Good" },
      { key: "3", label: "Okay" },
      { key: "4", label: "Needs To Improve" },
    ],
  },
];
const pho: MapSearch = { q: "pho", status: "ready", places: results, areas: [], error: null, fit: true };

const screenIs = (...matching: string[]) =>
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: matching.includes(query),
    addEventListener: () => {},
    removeEventListener: () => {},
  }));

/** The page as the server sends it, at the address it would have. */
function view(address: string, over: Partial<Parameters<typeof MapView>[0]> = {}) {
  window.history.replaceState(null, "", address);
  return render(<MapView initialId={null} official={OFFICIAL} {...over} />);
}
const viewPho = (over: Partial<Parameters<typeof MapView>[0]> = {}) =>
  view("/map?q=pho", { initialQuery: "pho", initialSearch: pho, ...over });

const box = () => screen.getByRole("searchbox", { name: "Search for a place" });
const list = () => screen.getByRole("list", { name: /^Results for/ });
const rows = () => within(list()).getAllByRole("link");
const frame = (c: HTMLElement) => c.firstElementChild!;

/** Types in the box and waits out the pause before it searches. */
async function type(text: string) {
  fireEvent.focus(box());
  fireEvent.change(box(), { target: { value: text } });
  await act(async () => {
    await vi.advanceTimersByTimeAsync(400);
  });
}

beforeEach(() => {
  window.localStorage.clear();
  search.mockReset().mockResolvedValue(emptySample);
  areas.mockReset().mockResolvedValue({ data: [] });
  pins.mockReset().mockImplementation(never);
  mapKit.mockReset().mockImplementation(never);
  boundaries.mockReset().mockResolvedValue({ features: [] });
  countiesInProgress.mockReset().mockResolvedValue({ features: [] });
  drawCounties.mockReset();
  createMap.mockReset().mockImplementation(() => {
    throw new Error("No WebGL");
  });
  screenIs(DESKTOP);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("MapView search", () => {
  it("shows what the server found in best match order, without searching again", () => {
    viewPho();
    expect(rows()).toHaveLength(results.length);
    expect(rows()[0]).toHaveAttribute("href", `/p/${results[0]!.id}`);
    expect(box()).toHaveValue("pho");
    expect(search).not.toHaveBeenCalled();
  });

  it("offers ways in before a search, and drops them once there are results", () => {
    const first = view("/map");
    const explore = within(screen.getByRole("navigation", { name: "Explore" }));
    expect(explore.getByRole("link", { name: "Recent closures" })).toHaveAttribute("href", "/discover/recent-closures");
    first.unmount();
    viewPho();
    expect(screen.queryByRole("navigation", { name: "Explore" })).not.toBeInTheDocument();
  });

  it("turns a way in that's already this page into a filter", () => {
    view("/map");
    fireEvent.click(screen.getByRole("link", { name: "Bakeries" }));
    expect(window.location.search).toBe("?type=bakery");
    expect(screen.getByRole("button", { name: "Filters, 1 on" })).toBeInTheDocument();
  });

  it("searches as you type, never sends a location, and keeps the address current", async () => {
    vi.useFakeTimers();
    view("/map");
    fireEvent.change(box(), { target: { value: "  tacos " } });
    expect(search).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    expect(search).toHaveBeenCalledExactlyOnceWith({ q: "tacos", limit: 50 });
    expect(screen.getByText('Nothing found for "tacos". Try a street or a ZIP code.')).toBeInTheDocument();
    expect(window.location.search).toBe("?q=tacos");
  });

  it("waits for a second letter", async () => {
    vi.useFakeTimers();
    view("/map");
    await type("t");
    expect(search).not.toHaveBeenCalled();
  });

  it("clears the search and goes back to the ways in", async () => {
    viewPho();
    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(await screen.findByRole("navigation", { name: "Explore" })).toBeInTheDocument();
    expect(box()).toHaveFocus();
    await waitFor(() => expect(window.location.search).toBe(""));
  });

  it("filters the results and keeps the filters in the address", () => {
    viewPho({ initialFilters: { ...NO_FILTERS, type: ["lodging"] } });
    expect(screen.getByText("No places match these filters.")).toBeInTheDocument();
    fireEvent.click(within(screen.getByRole("region", { name: /^Results/ })).getByRole("button", { name: "Clear filters" }));
    expect(rows()).toHaveLength(results.length);

    fireEvent.click(screen.getByRole("button", { name: "Filters" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("checkbox", { name: /Klybite B/ }));
    fireEvent.click(screen.getByRole("button", { name: /^Show \d+ places?$/ }));
    expect(new URLSearchParams(window.location.search).get("tier")).toBe("B");
    expect(rows()).toHaveLength(results.filter((r) => r.klybite.tier === "B").length);
  });

  it("says Klybite is busy when the API is rate limiting", async () => {
    vi.useFakeTimers();
    search.mockRejectedValue(new ApiError({ type: "about:blank", title: "Too Many Requests", status: 429 }));
    view("/map");
    await type("tacos");
    expect(screen.getByRole("alert")).toHaveTextContent("Klybite is busy right now. Try again in a minute.");
  });

  it("searches again by itself when the connection is back", async () => {
    const setOnline = (online: boolean) => {
      Object.defineProperty(navigator, "onLine", { configurable: true, get: () => online });
      window.dispatchEvent(new Event(online ? "online" : "offline"));
    };
    search.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    vi.useFakeTimers();
    try {
      view("/map");
      act(() => setOnline(false));
      await type("tacos");
      expect(screen.getByRole("alert")).toHaveTextContent("You're offline. Search works again once you're connected.");
      await act(async () => setOnline(true));
      expect(search).toHaveBeenCalledTimes(2);
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    } finally {
      Reflect.deleteProperty(navigator, "onLine");
    }
  });

  it("remembers a search on this device once it's used, and runs it again from there", async () => {
    const first = viewPho();
    fireEvent.click(rows()[0]!);
    await waitFor(() => expect(JSON.parse(window.localStorage.getItem("klybite:recent-searches")!)).toEqual(["pho"]));
    first.unmount();

    view("/map");
    fireEvent.click(within(screen.getByRole("list", { name: "Recent searches" })).getByRole("button", { name: "pho" }));
    expect(box()).toHaveValue("pho");
    await waitFor(() => expect(search).toHaveBeenLastCalledWith({ q: "pho", limit: 50 }));
  });
});

describe("MapView on a phone", () => {
  beforeEach(() => screenIs());

  it("opens a search on its list, with a button to the map and back", () => {
    const { container } = viewPho();
    expect(frame(container)).toHaveAttribute("data-list");
    fireEvent.click(screen.getByRole("button", { name: "Map" }));
    expect(frame(container)).not.toHaveAttribute("data-list");
    expect(new URLSearchParams(window.location.search).get("view")).toBe("map");
    fireEvent.click(screen.getByRole("button", { name: "List" }));
    expect(frame(container)).toHaveAttribute("data-list");
  });

  it("starts on the map, and opens the list when the search box is tapped", () => {
    const { container } = view("/map");
    expect(frame(container)).not.toHaveAttribute("data-list");
    fireEvent.focus(box());
    expect(frame(container)).toHaveAttribute("data-list");
  });

  it("picks up the search in the address when coming back from a place", async () => {
    // The router only remembers how the page was first opened, which was without a search
    view("/map?q=pho");
    expect(box()).toHaveValue("pho");
    await waitFor(() => expect(search).toHaveBeenCalledWith({ q: "pho", limit: 50 }));
  });
});

describe("MapView history", () => {
  it("closes a place opened beside the map on Back", async () => {
    viewPho();
    fireEvent.click(rows()[0]!);
    expect(new URLSearchParams(window.location.search).get("p")).toBe(results[0]!.id);
    act(() => window.history.back());
    await waitFor(() => expect(window.location.search).toBe("?q=pho"));
    expect(screen.queryByRole("button", { name: "Back to results" })).not.toBeInTheDocument();
  });

  it("starts over from the link to this page in the header", async () => {
    viewPho();
    render(<a href="/map?view=list">Search the map</a>);
    fireEvent.click(screen.getByRole("link", { name: "Search the map" }));
    expect(await screen.findByRole("navigation", { name: "Explore" })).toBeInTheDocument();
    expect(box()).toHaveValue("");
    expect(window.location.search).toBe("");
  });
});

describe("MapView with a place's card open", () => {
  const id = pinsSample.rows[0]![0] as string;
  const nav = () => screen.queryByRole("navigation", { name: "Place view" });
  const address = () => new URLSearchParams(window.location.search);
  beforeEach(() => {
    pins.mockResolvedValue(pinsSample);
    mapKit.mockResolvedValue({});
  });

  it("switches between the map and the split, both ways", async () => {
    screenIs(DESKTOP, WIDE);
    view(`/map?p=${id}&view=map`, { initialId: id, mapOnly: true });
    await waitFor(() => expect(nav()).toBeInTheDocument());
    expect(within(nav()!).getByText("Map")).toHaveAttribute("aria-current", "page");
    fireEvent.click(within(nav()!).getByRole("button", { name: "Split" }));
    expect(address().get("view")).toBeNull();
    const toMap = within(nav()!).getByRole("button", { name: "Map" });
    expect(toMap).toHaveFocus();
    fireEvent.click(toMap);
    expect(address().get("view")).toBe("map");
    expect(address().get("p")).toBe(id);
    expect(within(nav()!).getByRole("button", { name: "Split" })).toHaveFocus();
  });

  it("has no switch without a place", async () => {
    screenIs(DESKTOP, WIDE);
    view("/map");
    await screen.findByRole("alert");
    expect(nav()).not.toBeInTheDocument();
  });

  it("has no switch where a split doesn't fit", async () => {
    view(`/map?p=${id}&view=map`, { initialId: id, mapOnly: true });
    await screen.findByRole("alert");
    expect(nav()).not.toBeInTheDocument();
  });
});

describe("MapView picking a place", () => {
  // Results that are on the map too
  const onMap = results.map((r, i) => ({ ...r, id: pinsSample.rows[i]![0] as string }));
  const found = { ...pho, places: onMap };
  const pinAt = (i: number) => [pinsSample.rows[i]![2], pinsSample.rows[i]![1]];
  let map: ReturnType<typeof fakeMap>;
  beforeEach(() => {
    map = fakeMap(10);
    pins.mockResolvedValue(pinsSample);
    mapKit.mockResolvedValue({});
    createMap.mockImplementation(() => map);
  });
  const row = (i: number) => rows().find((r) => r.getAttribute("href") === `/p/${onMap[i]!.id}`)!;

  it("zooms in on it", async () => {
    screenIs(DESKTOP, WIDE);
    viewPho({ initialSearch: found });
    await waitFor(() => expect(map.fitBounds).toHaveBeenCalledOnce());
    expect(map.easeTo).not.toHaveBeenCalled();
    fireEvent.click(row(0));
    await waitFor(() => expect(map.easeTo).toHaveBeenCalledOnce());
    expect(map.easeTo.mock.lastCall![0]).toMatchObject({ center: pinAt(0), zoom: 16 });
  });

  it("doesn't zoom back in when the view switches", async () => {
    screenIs(DESKTOP, WIDE);
    viewPho({ initialSearch: found });
    await waitFor(() => expect(map.fitBounds).toHaveBeenCalledOnce());
    fireEvent.click(row(0));
    await waitFor(() => expect(map.easeTo).toHaveBeenCalled());
    map.easeTo.mockClear();
    map.zoom = 11;
    fireEvent.click(within(screen.getByRole("navigation", { name: "Place view" })).getByRole("button", { name: "Map" }));
    for (const [to] of map.easeTo.mock.calls) expect(to).not.toHaveProperty("zoom");
    expect(map.zoom).toBe(11);
  });

  it("never zooms out", async () => {
    screenIs(DESKTOP, WIDE);
    map.zoom = 18;
    viewPho({ initialSearch: found });
    await waitFor(() => expect(map.fitBounds).toHaveBeenCalledOnce());
    fireEvent.click(row(0));
    for (const [to] of map.easeTo.mock.calls) expect(to).not.toHaveProperty("zoom");
    expect(map.zoom).toBe(18);
  });

  it("stays on the place in a link that has a search too", async () => {
    screenIs(DESKTOP, WIDE);
    map.zoom = 16;
    view(`/map?q=pho&p=${onMap[0]!.id}`, { initialId: onMap[0]!.id, initialQuery: "pho", initialSearch: found });
    await waitFor(() => expect(createMap).toHaveBeenCalled());
    await act(() => new Promise((r) => setTimeout(r, 20)));
    expect(map.fitBounds).not.toHaveBeenCalled();
  });
});

describe("MapView counties in progress", () => {
  const pierce = { properties: { jurisdiction: "us-wa-pierce", name: "Pierce County" } };
  const king = { properties: { jurisdiction: "us-wa-king", name: "King County" } };
  beforeEach(() => {
    pins.mockResolvedValue(pinsSample);
    mapKit.mockResolvedValue({});
    createMap.mockImplementation(() => fakeMap(10));
    // An older answer can still have a county that's live by now
    countiesInProgress.mockResolvedValue({ features: [pierce, king] });
  });
  const counties = [{ slug: "us-wa-king", name: "King County" }] as Parameters<typeof MapView>[0]["counties"];
  const drawn = () => drawCounties.mock.lastCall?.[3];

  it("draws only the ones that aren't live, and hides them with the borders", async () => {
    screenIs(DESKTOP, WIDE, ROOMY);
    view("/map", { counties });
    await waitFor(() => expect(drawn()).toEqual([pierce]));
    fireEvent.click(screen.getByRole("switch", { name: "Show county borders" }));
    await waitFor(() => expect(drawn()).toEqual([]));
  });

  it("works the same when that answer fails", async () => {
    countiesInProgress.mockRejectedValue(new Error("nope"));
    view("/map", { counties });
    await waitFor(() => expect(drawn()).toEqual([]));
  });
});

describe("MapView map key", () => {
  const key = () => screen.getByRole("button", { name: "Map key" });

  it("starts open on a desktop with room, and stays closed once closed", () => {
    screenIs(DESKTOP, WIDE, ROOMY);
    view("/map");
    expect(key()).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(key());
    expect(key()).toHaveAttribute("aria-expanded", "false");
  });

  it("starts closed on a smaller desktop", () => {
    view("/map");
    expect(key()).toHaveAttribute("aria-expanded", "false");
  });

  it("makes room for a place opened beside the map", () => {
    screenIs(DESKTOP, WIDE, ROOMY);
    viewPho({ initialId: results[0]!.id });
    expect(key()).toHaveAttribute("aria-expanded", "false");
  });
});
