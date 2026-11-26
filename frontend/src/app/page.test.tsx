import { render, screen, within } from "@testing-library/react";
import HomePage from "./page";

describe("home page", () => {
  beforeEach(() => render(<HomePage />));

  it("says what it's for", () => {
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Check a place before you eat");
  });

  it("puts search first, as a plain form that works without JavaScript", () => {
    const form = screen.getByRole("search");
    expect(form).toHaveAttribute("action", "/search");
    expect(form).toHaveAttribute("method", "get");
    const box = within(form).getByRole("searchbox", { name: "Search for a place" });
    expect(box).toHaveAttribute("name", "q");
    expect(within(form).getByRole("button", { name: "Search" })).toHaveAttribute("type", "submit");
  });

  it("has a filter button beside search that opens the filters over the map", () => {
    expect(screen.getByRole("link", { name: "Filters" })).toHaveAttribute("href", "/map?filters=open");
  });

  it("offers place types on the map and feeds to explore, with no cuisines", () => {
    const menu = screen.getByRole("navigation", { name: "Explore" });
    const links = within(menu)
      .getAllByRole("link")
      .map((a) => [a.textContent, a.getAttribute("href")]);
    expect(links).toEqual([
      ["Restaurants", "/map?type=restaurant"],
      ["Bakeries", "/map?type=bakery"],
      ["Markets", "/map?type=grocery&type=market"],
      ["Recently inspected", "/discover/recently-inspected"],
      ["Recent closures", "/discover/recent-closures"],
      ["Biggest improvements", "/discover/biggest-improvements"],
    ]);
  });

  it("opens the live map in one tap", () => {
    expect(screen.getByRole("link", { name: "Open the map" })).toHaveAttribute("href", "/map");
  });

  it("credits OpenStreetMap for the map behind it", () => {
    expect(screen.getByRole("link", { name: "© OpenStreetMap" })).toHaveAttribute(
      "href",
      "https://www.openstreetmap.org/copyright",
    );
  });

  it("has the pill nav, with home marked as the current page", () => {
    const nav = screen.getByRole("navigation", { name: "Main" });
    const links = within(nav).getAllByRole("link");
    expect(links.map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
      ["Home", "/"],
      ["Map", "/map"],
      ["Discover", "/discover"],
      ["About", "/about"],
    ]);
    expect(links[0]).toHaveAttribute("aria-current", "page");
    expect(links[1]).not.toHaveAttribute("aria-current");
  });
});
