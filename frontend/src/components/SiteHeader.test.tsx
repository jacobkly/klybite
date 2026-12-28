import { render, screen, within } from "@testing-library/react";
import { SiteHeader } from "./SiteHeader";

const links = (el: HTMLElement) =>
  within(el)
    .getAllByRole("link")
    .map((a) => [a.textContent, a.getAttribute("href")]);

describe("SiteHeader", () => {
  it("has the name, search and every section in the desktop bar", () => {
    render(<SiteHeader />);
    const bar = screen.getByRole("banner");
    expect(links(bar)).toEqual([
      ["Klybite", "/"],
      ["Search the map", "/map?view=list"],
      ["Discover", "/discover"],
      ["About", "/about"],
    ]);
  });

  it("shows the mark beside the name without reading it out", () => {
    render(<SiteHeader />);
    const home = screen.getByRole("link", { name: "Klybite" });
    expect(home.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
  });

  it("brings the pill nav along for phones and tablets", () => {
    render(<SiteHeader />);
    const [, pill] = screen.getAllByRole("navigation", { name: "Main" });
    expect(links(pill!)).toEqual([
      ["Home", "/"],
      ["Map", "/map"],
      ["Discover", "/discover"],
      ["About", "/about"],
    ]);
  });

  it("marks the current page in both", () => {
    render(<SiteHeader current="discover" />);
    for (const nav of screen.getAllByRole("navigation", { name: "Main" })) {
      const current = within(nav)
        .getAllByRole("link")
        .filter((a) => a.getAttribute("aria-current") === "page");
      expect(current.map((a) => a.textContent)).toEqual(["Discover"]);
    }
  });

  it("marks search and the map as one page", () => {
    render(<SiteHeader current="map" />);
    expect(screen.getByRole("link", { name: "Search the map" })).toHaveAttribute("aria-current", "page");
    const [, pill] = screen.getAllByRole("navigation", { name: "Main" });
    expect(within(pill!).getByRole("link", { name: "Map" })).toHaveAttribute("aria-current", "page");
  });

  it("marks nothing on a page that isn't in the nav", () => {
    const { container } = render(<SiteHeader />);
    expect(container.querySelector("[aria-current]")).toBeNull();
  });
});
