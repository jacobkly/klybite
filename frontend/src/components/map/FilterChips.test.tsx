import { fireEvent, render, screen, within } from "@testing-library/react";
import { NO_FILTERS } from "@/lib/filters";
import { FilterChips } from "./FilterChips";

function chips(over: Partial<Parameters<typeof FilterChips>[0]> = {}) {
  const props = { value: NO_FILTERS, onChange: vi.fn(), onMore: vi.fn(), disabled: false, ...over };
  render(<FilterChips {...props} />);
  return props;
}

describe("FilterChips", () => {
  it("has a toggle for each letter grade, then More filters", () => {
    chips();
    const group = screen.getByRole("group", { name: "Filters" });
    const names = ["Klybite A", "Klybite B", "Klybite C", "Klybite D", "More filters"];
    expect(within(group).getAllByRole("button")).toEqual(
      names.map((name) => within(group).getByRole("button", { name })),
    );
    for (const t of "ABCD") {
      expect(within(group).getByRole("button", { name: `Klybite ${t}` })).toHaveAttribute("aria-pressed", "false");
    }
  });

  it("shows which grades are on, and toggles one with a click", () => {
    const props = chips({ value: { ...NO_FILTERS, tier: ["A", "B"] } });
    expect(screen.getByRole("button", { name: "Klybite A" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Klybite C" })).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(screen.getByRole("button", { name: "Klybite B" }));
    expect(props.onChange).toHaveBeenCalledWith({ ...NO_FILTERS, tier: ["A"] });
    fireEvent.click(screen.getByRole("button", { name: "Klybite D" }));
    expect(props.onChange).toHaveBeenLastCalledWith({ ...NO_FILTERS, tier: ["A", "B", "D"] });
  });

  it("counts the filters that live behind More filters, not the grades", () => {
    const props = chips({ value: { ...NO_FILTERS, tier: ["A"], type: ["bakery", "restaurant"], closed: true } });
    const more = screen.getByRole("button", { name: "More filters, 3 on" });
    fireEvent.click(more);
    expect(props.onMore).toHaveBeenCalledTimes(1);
  });

  it("waits for the places to load", () => {
    chips({ disabled: true });
    for (const b of screen.getAllByRole("button")) expect(b).toBeDisabled();
  });
});
