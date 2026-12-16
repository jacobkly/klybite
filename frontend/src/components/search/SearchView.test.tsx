import { act, fireEvent, render, screen, within } from "@testing-library/react";
import areaSample from "@samples/area-search.json";
import emptySample from "@samples/search-no-results.json";
import searchSample from "@samples/search.json";
import { ApiError } from "@/lib/api";
import { NO_FILTERS } from "@/lib/filters";
import type { AreaRef, PlaceSummary } from "@/lib/types";
import { SearchView } from "./SearchView";

const search = vi.fn();
const areas = vi.fn();
vi.mock("@/lib/api-client", () => ({
  clientApi: { search: (p: unknown) => search(p), areas: (p: unknown) => areas(p) },
}));

const results = searchSample.data as PlaceSummary[];
const areaRefs = areaSample.data as AreaRef[];
const OFFICIAL = { "1": "Excellent", "2": "Good", "3": "Okay", "4": "Needs To Improve" };

function view(over: Partial<Parameters<typeof SearchView>[0]> = {}) {
  return render(
    <SearchView
      initialQuery="pho"
      initialResults={results}
      initialAreas={areaRefs}
      initialFailed={false}
      initialFilters={NO_FILTERS}
      openFilters={false}
      officialLabels={OFFICIAL}
      credit="Data from King County, updated Nov 25, 2026"
      {...over}
    />,
  );
}

const rows = () => within(screen.getByRole("list", { name: "Places" })).getAllByRole("link");

beforeEach(() => {
  search.mockReset().mockResolvedValue(emptySample);
  areas.mockReset().mockResolvedValue({ data: [] });
  window.history.replaceState(null, "", "/search?q=pho");
});

describe("SearchView", () => {
  it("lists the results in best match order with a count", () => {
    view();
    expect(rows()).toHaveLength(results.length);
    expect(rows()[0]).toHaveAttribute("href", `/p/${results[0].id}`);
    expect(screen.getByRole("status")).toHaveTextContent(`${results.length} places`);
    expect(screen.getByText("Best match first")).toBeInTheDocument();
  });

  it("notes places that have no map location", () => {
    view();
    expect(screen.getAllByText("No map location").length).toBe(results.filter((r) => !r.location).length);
  });

  it("links matching areas", () => {
    view();
    const list = screen.getByRole("list", { name: "Areas" });
    expect(within(list).getByRole("link", { name: /^Seattle/ })).toHaveAttribute("href", "/areas/city/seattle");
  });

  it("filters the results from the URL", () => {
    view({ initialFilters: { ...NO_FILTERS, tier: ["B"] } });
    expect(rows()).toHaveLength(results.filter((r) => r.klybite.tier === "B").length);
    expect(screen.getByRole("button", { name: "Filters, 1 on" })).toBeInTheDocument();
  });

  it("offers to clear filters that hide everything", () => {
    view({ initialFilters: { ...NO_FILTERS, type: ["lodging"] } });
    expect(screen.getByText("No places match these filters.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(rows()).toHaveLength(results.length);
  });

  it("drops the ways in once there are results", () => {
    view();
    expect(screen.queryByRole("navigation", { name: "Explore" })).not.toBeInTheDocument();
  });

  it("says when nothing was found", () => {
    view({ initialQuery: "zzqx", initialResults: [], initialAreas: [] });
    expect(screen.getByText('Nothing found for "zzqx". Try a street or a ZIP code.')).toBeInTheDocument();
  });

  it("explains itself before the first search", () => {
    view({ initialQuery: "", initialResults: null, initialAreas: [] });
    expect(screen.getByText("Type a name, street or ZIP code, or start with one of these.")).toBeInTheDocument();
    const explore = within(screen.getByRole("navigation", { name: "Explore" }));
    expect(explore.getByRole("link", { name: "Recent closures" })).toHaveAttribute("href", "/discover/recent-closures");
    expect(screen.queryByRole("list", { name: "Places" })).not.toBeInTheDocument();
  });

  it("opens the filters with counts", () => {
    view({ openFilters: true });
    const dialog = screen.getByRole("dialog", { name: "Filters" });
    expect(within(dialog).getByRole("button", { name: `Show ${results.length} places` })).toBeInTheDocument();
  });

  it("searches as you type, and never sends a location", async () => {
    vi.useFakeTimers();
    try {
      view();
      fireEvent.change(screen.getByRole("searchbox", { name: "Search for a place" }), { target: { value: "  tacos " } });
      expect(search).not.toHaveBeenCalled();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(400);
      });
      expect(search).toHaveBeenCalledWith({ q: "tacos", limit: 50 });
      expect(screen.getByText('Nothing found for "tacos". Try a street or a ZIP code.')).toBeInTheDocument();
      expect(window.location.search).toBe("?q=tacos");
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the filters in the URL", () => {
    view();
    fireEvent.click(screen.getByRole("button", { name: "Filters" }));
    fireEvent.click(screen.getByRole("checkbox", { name: /Klybite B/ }));
    const show = screen.getByRole("button", { name: /^Show \d+ places?$/ });
    fireEvent.click(show);
    expect(window.location.search).toBe("?q=pho&tier=B");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("sorts by distance on the device after you share your location", () => {
    const getCurrentPosition = vi.fn((ok: PositionCallback) =>
      ok({ coords: { latitude: 47.6062, longitude: -122.3321 } } as GeolocationPosition),
    );
    Object.defineProperty(navigator, "geolocation", { value: { getCurrentPosition }, configurable: true });
    try {
      view();
      fireEvent.click(screen.getByRole("button", { name: "Use my location" }));
      expect(screen.getByText("Closest first")).toBeInTheDocument();
      expect(screen.getByText("Your location stays on your device.")).toBeInTheDocument();
      const mapped = results.filter((r) => r.location).length;
      // The closest mapped place comes first and shows how far it is
      expect(rows()[0]).toHaveAccessibleName(/away\.$/);
      expect(rows()[mapped]).not.toHaveAccessibleName(/away\.$/);
      expect(search).not.toHaveBeenCalled();
    } finally {
      Reflect.deleteProperty(navigator, "geolocation");
    }
  });

  it("says so when search fails", () => {
    view({ initialQuery: "pho", initialResults: null, initialFailed: true });
    expect(screen.getByRole("alert")).toHaveTextContent("Search isn't working right now.");
  });

  it("says Klybite is busy when the API is rate limiting", async () => {
    search.mockRejectedValue(new ApiError({ type: "about:blank", title: "Too Many Requests", status: 429 }));
    vi.useFakeTimers();
    try {
      view();
      fireEvent.change(screen.getByRole("searchbox", { name: "Search for a place" }), { target: { value: "tacos" } });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(400);
      });
      expect(screen.getByRole("alert")).toHaveTextContent("Klybite is busy right now. Try again in a minute.");
    } finally {
      vi.useRealTimers();
    }
  });
});
