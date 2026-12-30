import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ViewSwitch } from "./ViewSwitch";

describe("ViewSwitch", () => {
  it("on the full page, links to the map and the split view", () => {
    render(<ViewSwitch id="kyzbevsj" current="page" />);
    const nav = screen.getByRole("navigation", { name: "Place view" });
    expect(within(nav).getByRole("link", { name: "Map" })).toHaveAttribute("href", "/map?p=kyzbevsj&view=map");
    expect(within(nav).getByRole("link", { name: "Split" })).toHaveAttribute("href", "/map?p=kyzbevsj");
    expect(within(nav).queryByRole("link", { name: "Full page" })).not.toBeInTheDocument();
    expect(within(nav).getByText("Full page").closest("[aria-current]")).toHaveAttribute("aria-current", "page");
  });

  it("in the split, closes to the map and opens the full page", async () => {
    const onMap = vi.fn();
    render(<ViewSwitch id="kyzbevsj" current="split" onMap={onMap} />);
    const nav = screen.getByRole("navigation", { name: "Place view" });
    const full = within(nav).getByRole("link", { name: "Full page" });
    expect(full).toHaveAttribute("href", "/p/kyzbevsj");
    // So the map lets this one through instead of opening it in the split again
    expect(full).toHaveAttribute("data-full-page");
    expect(within(nav).getByText("Split").closest("[aria-current]")).toHaveAttribute("aria-current", "page");
    await userEvent.click(within(nav).getByRole("button", { name: "Map" }));
    expect(onMap).toHaveBeenCalledOnce();
  });

  it("on the map alone, goes back to the split or on to the full page", async () => {
    const onSplit = vi.fn();
    render(<ViewSwitch id="kyzbevsj" current="map" onSplit={onSplit} />);
    const nav = screen.getByRole("navigation", { name: "Place view" });
    expect(within(nav).getByText("Map").closest("[aria-current]")).toHaveAttribute("aria-current", "page");
    expect(within(nav).getByRole("link", { name: "Full page" })).toHaveAttribute("data-full-page");
    await userEvent.click(within(nav).getByRole("button", { name: "Split" }));
    expect(onSplit).toHaveBeenCalledOnce();
  });
});
