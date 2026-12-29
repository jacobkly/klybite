import { act, fireEvent, render, screen, within } from "@testing-library/react";
import areaSample from "@samples/area-search.json";
import storeSample from "@samples/place-store-counter.json";
import searchSample from "@samples/search.json";
import type { AreaRef, Place, PlaceSummary } from "@/lib/types";
import { ResultsPanel } from "./ResultsPanel";
import type { MapSearch } from "./useMapSearch";

const results = searchSample.data as PlaceSummary[];
const ready: MapSearch = { q: "pho", status: "ready", places: results, areas: [], error: null, fit: true };
const areaRefs = areaSample.data as AreaRef[];

function panel(over: Partial<Parameters<typeof ResultsPanel>[0]> = {}) {
  const props = {
    search: ready,
    places: results,
    active: null,
    credit: "Data from King County, updated Nov 20, 2026",
    located: { here: null, locating: "off" as const, locate: vi.fn() },
    onHover: vi.fn(),
    onOpen: vi.fn(),
    onRetry: vi.fn(),
    onClearFilters: vi.fn(),
    onLeaveTop: vi.fn(),
    ...over,
  };
  render(<ResultsPanel {...props} />);
  return props;
}

describe("ResultsPanel", () => {
  it("lists the results with a count, each linking to its place, and credits the data", () => {
    panel();
    const region = screen.getByRole("region", { name: 'Results for "pho"' });
    expect(within(region).getByRole("status")).toHaveTextContent("20 places");
    const links = within(region).getAllByRole("link");
    expect(links).toHaveLength(20);
    expect(links[0]).toHaveAttribute("href", `/p/${results[0].id}`);
    expect(region).toHaveTextContent("Data from King County, updated Nov 20, 2026");
  });

  it("shows only what the map's filters let through", () => {
    panel({ places: results.slice(0, 3) });
    expect(screen.getByRole("status")).toHaveTextContent("3 places");
    expect(screen.getAllByRole("link")).toHaveLength(3);
  });

  it("offers to clear the filters when they hide every result", () => {
    const props = panel({ places: [] });
    expect(screen.getByText("No places match these filters.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(props.onClearFilters).toHaveBeenCalled();
  });

  it("says when nothing matched", () => {
    panel({ search: { ...ready, q: "zzqx", places: [] }, places: [] });
    expect(screen.getByText('Nothing found for "zzqx". Try a street or a ZIP code.')).toBeInTheDocument();
    expect(screen.queryByText(/Data from/)).not.toBeInTheDocument();
  });

  it("says it's searching", () => {
    panel({ search: { ...ready, status: "loading", places: [] }, places: [] });
    expect(screen.getByRole("region")).toHaveAttribute("aria-busy", "true");
    expect(screen.getByRole("status")).toHaveTextContent("Searching");
    expect(screen.queryByText(/Nothing found/)).not.toBeInTheDocument();
  });

  it("says when search failed", () => {
    panel({ search: { ...ready, status: "error", places: [], error: "Search isn't working right now." }, places: [] });
    expect(screen.getByRole("alert")).toHaveTextContent("Search isn't working right now.");
    expect(screen.queryByText(/Nothing found/)).not.toBeInTheDocument();
  });

  it("says when there may be more than it can show", () => {
    const fifty = Array.from({ length: 50 }, (_, i) => ({ ...results[i % results.length], id: `k${i}` }));
    panel({ search: { ...ready, places: fifty }, places: fifty });
    expect(screen.getByText(/These are the 50 best matches/)).toBeInTheDocument();
  });

  it("links matching areas above the places", () => {
    const props = panel({ search: { ...ready, areas: areaRefs } });
    const link = within(screen.getByRole("list", { name: "Areas" })).getByRole("link", { name: /^Seattle/ });
    expect(link).toHaveAttribute("href", "/areas/city/seattle");
    fireEvent.click(link);
    expect(props.onOpen).toHaveBeenCalled();
  });

  it("points to the area when only the area matches", () => {
    const zip = { ...areaRefs[0]!, kind: "zip", key: "98101", name: "98101" } as AreaRef;
    panel({ search: { ...ready, q: "98101", places: [], areas: [zip] }, places: [] });
    expect(screen.queryByText(/^Nothing found/)).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "See places in ZIP 98101" })).toHaveAttribute("href", "/areas/zip/98101");
  });

  it("puts the closest first once there's a location", () => {
    panel({ located: { here: { lat: 47.6062, lng: -122.3321 }, locating: "on" as const, locate: vi.fn() } });
    const mapped = results.filter((r) => r.location).length;
    const links = screen.getAllByRole("link");
    expect(screen.getByText("Closest first")).toBeInTheDocument();
    expect(links[0]).toHaveAccessibleName(/away\.$/);
    expect(links[mapped]).not.toHaveAccessibleName(/away\.$/);
  });

  it("tries again when asked", () => {
    const props = panel({ search: { ...ready, status: "error", places: [], error: "Down." }, places: [] });
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(props.onRetry).toHaveBeenCalled();
  });

  it("says so when a search is slow", () => {
    vi.useFakeTimers();
    try {
      panel({ search: { ...ready, status: "loading", places: [] }, places: [] });
      act(() => void vi.advanceTimersByTime(4000));
      expect(screen.getByRole("status")).toHaveTextContent("Still looking. This is taking longer than usual.");
    } finally {
      vi.useRealTimers();
    }
  });

  it("lifts a row's pin on hover or focus, and lets go after", () => {
    const props = panel();
    const row = screen.getAllByRole("listitem")[1];
    fireEvent.mouseOver(row);
    expect(props.onHover).toHaveBeenLastCalledWith([results[1].id]);
    fireEvent.mouseLeave(row);
    expect(props.onHover).toHaveBeenLastCalledWith([]);
    fireEvent.focus(within(row).getByRole("link"));
    expect(props.onHover).toHaveBeenLastCalledWith([results[1].id]);
    fireEvent.blur(within(row).getByRole("link"));
    expect(props.onHover).toHaveBeenLastCalledWith([]);
  });

  it("marks the row whose pin is under the mouse", () => {
    panel({ active: results[2].id });
    const rows = screen.getAllByRole("listitem");
    expect(rows[2]).toHaveAttribute("data-active");
    expect(rows[1]).not.toHaveAttribute("data-active");
  });

  it("moves through the rows with the arrow keys, and back up to search from the top", () => {
    const props = panel();
    const links = screen.getAllByRole("link");
    links[0].focus();
    fireEvent.keyDown(links[0], { key: "ArrowDown" });
    expect(links[1]).toHaveFocus();
    fireEvent.keyDown(links[1], { key: "ArrowUp" });
    expect(links[0]).toHaveFocus();
    fireEvent.keyDown(links[0], { key: "ArrowUp" });
    expect(props.onLeaveTop).toHaveBeenCalled();
    links[19].focus();
    fireEvent.keyDown(links[19], { key: "ArrowDown" });
    expect(links[19]).toHaveFocus();
  });

  it("lifts a store's whole ring from its row, and one pin from a counter", () => {
    const store = (storeSample as unknown as { data: Place }).data;
    const props = panel({ search: { ...ready, places: [store] }, places: [store] });
    const details = screen.getByRole("group");
    fireEvent.mouseOver(details.querySelector("summary")!);
    expect(props.onHover).toHaveBeenLastCalledWith(store.counters.map((c) => c.id));
    fireEvent.mouseOver(details.querySelectorAll("li a")[1]!);
    expect(props.onHover).toHaveBeenLastCalledWith([store.counters[1]!.id]);
  });
});
