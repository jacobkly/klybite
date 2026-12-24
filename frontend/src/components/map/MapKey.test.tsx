import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MapKey } from "./MapKey";

describe("MapKey", () => {
  it("explains the letters, rings and closures when opened", async () => {
    render(<MapKey />);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Map key" }));
    const card = await screen.findByRole("dialog", { name: "What the map shows" });
    for (const t of "ABCD") expect(within(card).getByRole("img", { name: `Klybite ${t}` })).toBeInTheDocument();
    expect(card).toHaveTextContent("Several places close together");
    expect(card).toHaveTextContent("The health department closed it");

    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
