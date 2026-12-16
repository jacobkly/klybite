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
      ["Search", "/search"],
      ["Map", "/map"],
      ["Discover", "/discover"],
      ["About", "/about"],
    ]);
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

  it("marks search, which isn't in the pill", () => {
    render(<SiteHeader current="search" />);
    expect(screen.getByRole("link", { name: "Search" })).toHaveAttribute("aria-current", "page");
    const [, pill] = screen.getAllByRole("navigation", { name: "Main" });
    expect(pill!.querySelector("[aria-current]")).toBeNull();
  });

  it("marks nothing on a page that isn't in the nav", () => {
    const { container } = render(<SiteHeader />);
    expect(container.querySelector("[aria-current]")).toBeNull();
  });

  it("only blurs the pill away from the live map", () => {
    const { unmount } = render(<SiteHeader current="map" map />);
    expect(screen.getAllByRole("navigation", { name: "Main" })[1]).toHaveAttribute("data-solid");
    unmount();
    render(<SiteHeader current="about" />);
    expect(screen.getAllByRole("navigation", { name: "Main" })[1]).not.toHaveAttribute("data-solid");
  });
});
