import { render, screen } from "@testing-library/react";
import { NOT_FOUND_BODY, NOT_FOUND_TITLE } from "@/lib/copy";
import { NotFoundView } from "./NotFoundView";

describe("NotFoundView", () => {
  it("says what happened and offers a search and the map", () => {
    render(<NotFoundView title={NOT_FOUND_TITLE} body={NOT_FOUND_BODY} />);
    expect(screen.getByRole("heading", { level: 1, name: NOT_FOUND_TITLE })).toBeInTheDocument();
    expect(screen.getByText(NOT_FOUND_BODY)).toBeInTheDocument();

    const search = screen.getByRole("search");
    expect(search).toHaveAttribute("action", "/search");
    expect(screen.getByRole("searchbox", { name: "Search places" })).toHaveAttribute("name", "q");
    expect(screen.getByRole("button", { name: "Search" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open the map" })).toHaveAttribute("href", "/map");
  });
});
