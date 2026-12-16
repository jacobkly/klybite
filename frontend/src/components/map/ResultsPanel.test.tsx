import { fireEvent, render, screen, within } from "@testing-library/react";
import searchSample from "@samples/search.json";
import type { PlaceSummary } from "@/lib/types";
import { ResultsPanel } from "./ResultsPanel";
import type { MapSearch } from "./useMapSearch";

const results = searchSample.data as PlaceSummary[];
const ready: MapSearch = { q: "pho", status: "ready", places: results, error: null, fit: true };

function panel(over: Partial<Parameters<typeof ResultsPanel>[0]> = {}) {
  const props = {
    search: ready,
    places: results,
    active: null,
    credit: "Data from King County, updated Nov 20, 2026",
    onHover: vi.fn(),
    onClose: vi.fn(),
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

  it("closes", () => {
    const props = panel();
    fireEvent.click(screen.getByRole("button", { name: "Close search" }));
    expect(props.onClose).toHaveBeenCalled();
  });

  it("lifts a row's pin on hover or focus, and lets go after", () => {
    const props = panel();
    const row = screen.getAllByRole("listitem")[1];
    fireEvent.mouseEnter(row);
    expect(props.onHover).toHaveBeenLastCalledWith(results[1].id);
    fireEvent.mouseLeave(row);
    expect(props.onHover).toHaveBeenLastCalledWith(null);
    fireEvent.focus(within(row).getByRole("link"));
    expect(props.onHover).toHaveBeenLastCalledWith(results[1].id);
    fireEvent.blur(within(row).getByRole("link"));
    expect(props.onHover).toHaveBeenLastCalledWith(null);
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
});
