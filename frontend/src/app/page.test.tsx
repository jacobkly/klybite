import { render, screen } from "@testing-library/react";
import HomePage from "./page";

describe("home page", () => {
  it("names the app", () => {
    render(<HomePage />);
    expect(screen.getByRole("heading", { name: "Klybite" })).toBeInTheDocument();
  });
});
