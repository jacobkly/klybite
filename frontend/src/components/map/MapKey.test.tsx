import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MapKey, MapKeyCard } from "./MapKey";

const BORDERS = { borders: true, onBorders: () => {} };

describe("MapKey", () => {
  it("explains the letters, rings and closures when opened", async () => {
    render(<MapKey {...BORDERS} />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Map key" }));
    const card = await screen.findByRole("dialog", { name: "What the map shows" });
    for (const t of "ABCD") expect(within(card).getByRole("img", { name: `Klybite ${t}` })).toBeInTheDocument();
    expect(card).toHaveTextContent("Several places close together");
    expect(card).toHaveTextContent("A small ✕ on it means one of them was closed recently");
    expect(card).toHaveTextContent("The health department closed it");

    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("MapKeyCard", () => {
  it("shows what's on the map while it's open", () => {
    render(<MapKeyCard open onToggle={() => {}} {...BORDERS} />);
    const card = screen.getByRole("region", { name: "Map key" });
    for (const t of "ABCD") expect(within(card).getByRole("img", { name: `Klybite ${t}` })).toBeInTheDocument();
    expect(card).toHaveTextContent("Several places close together");
  });

  it("asks to open and close from its top", async () => {
    const onToggle = vi.fn();
    const { rerender } = render(<MapKeyCard open onToggle={onToggle} {...BORDERS} />);
    await userEvent.click(screen.getByRole("button", { name: "Map key", expanded: true }));
    expect(onToggle).toHaveBeenLastCalledWith(false);
    rerender(<MapKeyCard open={false} onToggle={onToggle} {...BORDERS} />);
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Map key", expanded: false }));
    expect(onToggle).toHaveBeenLastCalledWith(true);
  });

  it("explains a county in progress only while its border is showing", () => {
    const text = "A county we're working on. Its places aren't on the map yet.";
    const { rerender } = render(<MapKeyCard open onToggle={() => {}} {...BORDERS} inProgress />);
    expect(screen.getByText(text)).toBeInTheDocument();
    rerender(<MapKeyCard open onToggle={() => {}} {...BORDERS} borders={false} inProgress />);
    expect(screen.queryByText(text)).not.toBeInTheDocument();
    rerender(<MapKeyCard open onToggle={() => {}} {...BORDERS} />);
    expect(screen.queryByText(text)).not.toBeInTheDocument();
  });

  it("turns the county borders on and off", async () => {
    const onBorders = vi.fn();
    const { rerender } = render(<MapKeyCard open onToggle={() => {}} borders onBorders={onBorders} />);
    await userEvent.click(screen.getByRole("switch", { name: "Show county borders", checked: true }));
    expect(onBorders).toHaveBeenLastCalledWith(false);
    rerender(<MapKeyCard open onToggle={() => {}} borders={false} onBorders={onBorders} />);
    await userEvent.click(screen.getByRole("switch", { name: "Show county borders", checked: false }));
    expect(onBorders).toHaveBeenLastCalledWith(true);
  });
});
