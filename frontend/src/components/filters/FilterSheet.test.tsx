import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { type Facts, MAP_DIMS, NO_FILTERS, RESULT_DIMS } from "@/lib/filters";
import { FilterSheet } from "./FilterSheet";

const NOW = new Date("2026-11-25T12:00:00Z");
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

const items: Facts[] = [
  { tier: "A", official: 1, type: "restaurant", closed: false, inspected: "2026-10-01" },
  { tier: "A", official: 1, type: "bakery", closed: false, inspected: "2026-01-10" },
  { tier: "B", official: 2, type: "restaurant", closed: false, inspected: "2025-01-10" },
  { tier: "D", official: 4, type: "restaurant", closed: true, inspected: "2026-11-01" },
  { tier: "NEW", official: null, type: "grocery", closed: false, inspected: null },
];

function setup(over: Partial<Parameters<typeof FilterSheet>[0]> = {}) {
  const onApply = vi.fn();
  const onClose = vi.fn();
  render(
    <FilterSheet
      value={NO_FILTERS}
      items={items}
      dims={MAP_DIMS}
      official={OFFICIAL}
      onApply={onApply}
      onClose={onClose}
      now={NOW}
      {...over}
    />,
  );
  return { onApply, onClose, dialog: screen.getByRole("dialog", { name: "Filters" }) };
}

const option = (name: RegExp | string) => screen.getByRole("checkbox", { name });

describe("FilterSheet", () => {
  it("shows a group for each filter the screen supports", () => {
    setup();
    for (const name of ["Klybite rating", "Official rating", "Type of place", "Closures"]) {
      expect(screen.getByRole("group", { name })).toBeInTheDocument();
    }
    expect(screen.queryByRole("radiogroup", { name: "Last inspected" })).not.toBeInTheDocument();
  });

  it("puts a count on every option", () => {
    setup();
    expect(option(/Klybite A/)).toHaveAccessibleName("Klybite A 2");
    expect(option(/Restaurant/)).toHaveAccessibleName("Restaurant 3");
    expect(option(/Excellent/)).toHaveAccessibleName("Excellent 2");
    expect(option(/No official rating/)).toHaveAccessibleName("No official rating 1");
    expect(option(/Closed recently/)).toHaveAccessibleName("Closed recently 1");
  });

  it("leaves out options nothing has", () => {
    setup();
    expect(screen.queryByRole("checkbox", { name: /Klybite C/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: /Food truck/ })).not.toBeInTheDocument();
  });

  it("offers counties once there are two to pick between", () => {
    const names = { "us-wa-king": "King County", "us-wa-snohomish": "Snohomish County" };
    const king = items.map((i) => ({ ...i, county: "us-wa-king" }));
    const { unmount } = render(
      <FilterSheet value={NO_FILTERS} items={king} dims={MAP_DIMS} official={OFFICIAL} countyNames={names} onApply={vi.fn()} onClose={vi.fn()} />,
    );
    expect(screen.queryByRole("group", { name: "County" })).not.toBeInTheDocument();
    unmount();

    const { onApply } = setup({ items: [...king, { ...items[0]!, county: "us-wa-snohomish" }], countyNames: names });
    expect(option(/King County/)).toHaveAccessibleName("King County 5");
    fireEvent.click(option(/Snohomish County/));
    fireEvent.click(screen.getByRole("button", { name: "Show 1 place" }));
    expect(onApply).toHaveBeenCalledWith({ ...NO_FILTERS, county: ["us-wa-snohomish"] });
  });

  it("uses the official labels as published", () => {
    setup();
    expect(option(/Needs To Improve/)).toBeInTheDocument();
  });

  it("keeps each county's own labels apart", () => {
    const kitsap = { key: "us-wa-kitsap.okay", label: "Okay" };
    const { onApply } = setup({
      items: [
        ...items,
        { tier: "B", official: 3, type: "restaurant", county: "us-wa-king" },
        { tier: "B", official: 0, officialLabel: "OKAY", type: "restaurant", county: "us-wa-kitsap" },
      ],
      official: [...OFFICIAL, { county: "Kitsap County", options: [kitsap, { key: "us-wa-kitsap.best", label: "Best" }] }],
    });
    const king = screen.getByRole("group", { name: "King County" });
    const other = screen.getByRole("group", { name: "Kitsap County" });
    expect(within(king).getByRole("checkbox", { name: "Okay 1" })).toBeInTheDocument();
    expect(within(other).getAllByRole("checkbox")).toHaveLength(1);
    fireEvent.click(within(other).getByRole("checkbox", { name: "Okay 1" }));
    fireEvent.click(screen.getByRole("button", { name: "Show 1 place" }));
    expect(onApply).toHaveBeenCalledWith({ ...NO_FILTERS, official: ["us-wa-kitsap.okay"] });
  });

  it("doesn't name the county when only one has a rating", () => {
    setup();
    expect(screen.queryByRole("group", { name: "King County" })).not.toBeInTheDocument();
  });

  it("updates the counts as you pick, without applying yet", () => {
    const { onApply } = setup();
    expect(screen.getByRole("button", { name: "Show 5 places" })).toBeInTheDocument();
    fireEvent.click(option(/Klybite A/));
    expect(option(/Klybite A/)).toBeChecked();
    expect(screen.getByRole("button", { name: "Show 2 places" })).toBeInTheDocument();
    // Types narrow to what's left among A places
    expect(option(/Restaurant/)).toHaveAccessibleName("Restaurant 1");
    expect(onApply).not.toHaveBeenCalled();
  });

  it("can't pick an option that would show nothing", () => {
    setup({ value: { ...NO_FILTERS, tier: ["A"] } });
    expect(option(/Closed recently/)).toBeDisabled();
    expect(option(/Grocery/)).toBeDisabled();
  });

  it("applies what's picked when you ask to see the places", () => {
    const { onApply } = setup();
    fireEvent.click(option(/Klybite D/));
    fireEvent.click(option(/Klybite B/));
    fireEvent.click(screen.getByRole("button", { name: "Show 2 places" }));
    expect(onApply).toHaveBeenCalledWith({ ...NO_FILTERS, tier: ["B", "D"] });
  });

  it("clears everything in the sheet", () => {
    const { onApply } = setup({ value: { ...NO_FILTERS, tier: ["A"], closed: false, type: ["bakery"] } });
    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(option(/Klybite A/)).not.toBeChecked();
    fireEvent.click(screen.getByRole("button", { name: "Show 5 places" }));
    expect(onApply).toHaveBeenCalledWith(NO_FILTERS);
  });

  it("closes without applying", () => {
    const { onApply, onClose } = setup();
    fireEvent.click(option(/Klybite A/));
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalled();
    expect(onApply).not.toHaveBeenCalled();
  });

  it("closes on Escape, and holds focus while it's open", async () => {
    const { onApply, onClose, dialog } = setup();
    await waitFor(() => expect(dialog).toContainElement(document.activeElement as HTMLElement));
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(onClose).toHaveBeenCalledOnce();
    expect(onApply).not.toHaveBeenCalled();
  });

  it("offers last inspected on search, as one choice", () => {
    const { onApply } = setup({ dims: RESULT_DIMS });
    const group = screen.getByRole("radiogroup", { name: "Last inspected" });
    expect(within(group).getByRole("radio", { name: "Any time" })).toBeChecked();
    expect(within(group).getByRole("radio", { name: "In the last 6 months 2" })).toBeInTheDocument();
    fireEvent.click(within(group).getByRole("radio", { name: "In the last 12 months 3" }));
    fireEvent.click(screen.getByRole("button", { name: "Show 3 places" }));
    expect(onApply).toHaveBeenCalledWith({ ...NO_FILTERS, within: "12m" });
  });
});
