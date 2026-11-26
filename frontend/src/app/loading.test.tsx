import { render, screen } from "@testing-library/react";
import type { ComponentType } from "react";
import AboutLoading from "./about/loading";
import AreaLoading from "./areas/[kind]/[key]/loading";
import ChainLoading from "./chains/[id]/loading";
import FeedLoading from "./discover/[feed]/loading";
import DiscoverLoading from "./discover/loading";
import PlaceLoading from "./p/[id]/loading";
import ReportLoading from "./p/[id]/report/loading";
import SearchLoading from "./search/loading";

const ROUTES: [string, ComponentType, string][] = [
  ["/p/{id}", PlaceLoading, "place"],
  ["/p/{id}/report", ReportLoading, "narrow"],
  ["/chains/{id}", ChainLoading, "list"],
  ["/areas/{kind}/{key}", AreaLoading, "list"],
  ["/discover", DiscoverLoading, "feeds"],
  ["/discover/{feed}", FeedLoading, "narrow"],
  ["/about", AboutLoading, "narrow"],
  ["/search", SearchLoading, "search"],
];

describe("loading pages", () => {
  it.each(ROUTES)("%s keeps the header and shows the %s shapes", (_, Loading, variant) => {
    const { container } = render(<Loading />);
    expect(screen.getByRole("link", { name: "Klybite" })).toHaveAttribute("href", "/");
    expect(screen.getByRole("status")).toHaveTextContent("Loading");
    const busy = container.querySelector('[aria-busy="true"]');
    expect(busy).toHaveAttribute("data-variant", variant);
    // The gray shapes are decoration, so screen readers skip them.
    expect(busy?.querySelector('[aria-hidden="true"]')).not.toBeNull();
    expect(busy?.querySelectorAll('[aria-hidden="true"] *').length).toBeGreaterThan(3);
  });
});
