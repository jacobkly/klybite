import { fireEvent, render, screen, within } from "@testing-library/react";
import { NO_FILTERS } from "@/lib/filters";
import { LetterKeys } from "./LetterKeys";

const MIX = { A: 2539, B: 610, C: 201, D: 1, NEW: 176 };

function keys(over: Partial<Parameters<typeof LetterKeys>[0]> = {}) {
  const props = { value: NO_FILTERS, mix: MIX, onChange: vi.fn(), disabled: false, ...over };
  render(<LetterKeys {...props} />);
  return props;
}

describe("LetterKeys", () => {
  it("has a switch for each letter with its exact count, then one for no letter", () => {
    keys();
    const buttons = within(screen.getByRole("group", { name: "Klybite rating" })).getAllByRole("button");
    expect(buttons).toHaveLength(5);
    expect(buttons[0]).toHaveAccessibleName(/Klybite A.*2,539 places/);
    expect(buttons[0]).toHaveTextContent("2.5k");
    expect(buttons[3]).toHaveAccessibleName(/Klybite D.*1 place$/);
    for (const b of buttons) expect(b).toHaveAttribute("aria-pressed", "false");
  });

  it("shows which letters are on, and switches one with a click", () => {
    const props = keys({ value: { ...NO_FILTERS, tier: ["A", "B"] } });
    const [a, b, , d] = screen.getAllByRole("button");
    expect(a).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(b!);
    expect(props.onChange).toHaveBeenLastCalledWith({ ...NO_FILTERS, tier: ["A"] });
    fireEvent.click(d!);
    expect(props.onChange).toHaveBeenLastCalledWith({ ...NO_FILTERS, tier: ["A", "B", "D"] });
  });

  it("switches both kinds of no letter together", () => {
    const props = keys();
    fireEvent.click(screen.getAllByRole("button")[4]!);
    expect(props.onChange).toHaveBeenLastCalledWith({ ...NO_FILTERS, tier: ["NEW", "UNRATED"] });
  });

  it("switches both off again, even when a link had only one on", () => {
    const props = keys({ value: { ...NO_FILTERS, tier: ["C", "NEW"] } });
    fireEvent.click(screen.getAllByRole("button")[4]!);
    expect(props.onChange).toHaveBeenLastCalledWith({ ...NO_FILTERS, tier: ["C"] });
  });

  it("waits for the places to load", () => {
    keys({ disabled: true });
    for (const b of screen.getAllByRole("button")) expect(b).toBeDisabled();
  });
});
