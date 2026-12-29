import { render, screen, within } from "@testing-library/react";
import { createApi } from "@/lib/api";
import { loadChain, type ChainBundle, type ChainQuery } from "@/lib/lists";
import { sampleTransport } from "@/lib/samples-fs";
import { ChainView } from "./ChainView";

const api = createApi(sampleTransport);
const NOW = new Date("2026-11-25T12:00:00Z");
const FIRST: ChainQuery = { sort: "best", page: 1, county: null };

let safeway: ChainBundle;
beforeAll(async () => {
  safeway = (await loadChain(api, "safeway", FIRST))!;
});

function show(bundle: ChainBundle, query: ChainQuery = FIRST) {
  return render(<ChainView bundle={bundle} query={query} now={NOW} />);
}

describe("ChainView", () => {
  it("leads with the chain and how many places it has", () => {
    show(safeway);
    expect(screen.getByRole("heading", { level: 1, name: "Safeway" })).toBeInTheDocument();
    expect(
      screen.getByText(/^58 locations in King County.* Together they have 291 health permits, one for each counter\.$/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Grouped by name/)).not.toBeInTheDocument();
  });

  it("takes the awning's color from the letter most locations have", () => {
    const { container, unmount } = show(safeway);
    expect(container.querySelector("header [data-on]")).toHaveAttribute("data-tone", "A");
    unmount();

    const mostlyC = { ...safeway.chain, tier_counts: { ...safeway.chain.tier_counts, A: 1, B: 2, C: 9 } };
    const { container: other } = show({ ...safeway, chain: mostlyC });
    expect(other.querySelector("header [data-on]")).toHaveAttribute("data-tone", "C");
  });

  it("says when a chain is only grouped by name", () => {
    show({ ...safeway, chain: { ...safeway.chain, match: "name" } });
    expect(screen.getByText(/Grouped by name/)).toBeInTheDocument();
  });

  it("sums up the counters with the tier mix, the average and the percentile", () => {
    show(safeway);
    const summary = screen.getByRole("region", { name: "How their counters rate" });
    expect(within(summary).getByText("Klybite A: 254")).toBeInTheDocument();
    expect(within(summary).getByText("2.4 red points")).toBeInTheDocument();
    expect(within(summary).getByText(/better than 53% of chains in King County/)).toBeInTheDocument();
  });

  it("lists the best and lowest rated locations", () => {
    show(safeway);
    const best = screen.getByRole("region", { name: "Best rated locations" });
    const worst = screen.getByRole("region", { name: "Lowest rated locations" });
    const stores = (el: HTMLElement) => [...el.querySelectorAll("summary")].map((s) => s.textContent);
    expect(stores(best)).toHaveLength(safeway.chain.best.length);
    expect(stores(worst)[0]).toMatch(/^.*Safeway INC #1551.*5 counters/);
  });

  it("lists one page of locations with the city, and links to the next page", () => {
    show({ ...safeway, total: 158 });
    const all = screen.getByRole("region", { name: "All locations" });
    expect(within(all).getByText("Showing 1 to 100 of 158")).toBeInTheDocument();
    const rows = all.querySelectorAll<HTMLElement>("li:not(details li)");
    expect(rows).toHaveLength(safeway.places!.length);
    expect(within(rows[0]!).getByText(/Seattle/)).toBeInTheDocument();
    expect(within(all).getByRole("link", { name: "Next" })).toHaveAttribute("href", "/chains/safeway?page=2");
    expect(within(all).queryByRole("link", { name: "Previous" })).not.toBeInTheDocument();
  });

  it("keeps the sort when paging and marks the current sort", () => {
    show({ ...safeway, total: 291 }, { ...FIRST, sort: "worst", page: 2 });
    const all = screen.getByRole("region", { name: "All locations" });
    expect(within(all).getByRole("link", { name: "Lowest first" })).toHaveAttribute("aria-current", "true");
    expect(within(all).getByRole("link", { name: "Best first" })).toHaveAttribute("href", "/chains/safeway");
    expect(within(all).getByRole("link", { name: "Next" })).toHaveAttribute(
      "href",
      "/chains/safeway?sort=worst&page=3",
    );
    expect(within(all).getByRole("link", { name: "Previous" })).toHaveAttribute(
      "href",
      "/chains/safeway?sort=worst",
    );
  });

  it("links to the same chain in another county, and stays in this one when paging", () => {
    const chain = {
      ...safeway.chain,
      other_jurisdictions: [
        { slug: "us-wa-snohomish", name: "Snohomish County, Washington", short_name: "Snohomish County" },
      ],
    };
    show({ ...safeway, total: 158, chain }, { ...FIRST, sort: "worst", county: "us-wa-king" });
    expect(screen.getByText(/^Also in/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Snohomish County" })).toHaveAttribute(
      "href",
      "/chains/safeway?county=us-wa-snohomish&sort=worst",
    );
    expect(screen.getByRole("link", { name: "Next" })).toHaveAttribute(
      "href",
      "/chains/safeway?county=us-wa-king&sort=worst&page=2",
    );
  });

  it("says nothing about other counties when the chain is only in one", () => {
    show({ ...safeway, chain: { ...safeway.chain, other_jurisdictions: [] } });
    expect(screen.queryByText(/^Also in/)).not.toBeInTheDocument();
  });

  it("still shows the summary when the list fails", () => {
    show({ ...safeway, places: null });
    expect(screen.getByText("Couldn't load the locations. Try again in a moment.")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "How their counters rate" })).toBeInTheDocument();
  });

  it("credits the source", () => {
    show(safeway);
    expect(screen.getByText(safeway.attribution)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "How Klybite rates places" })).toHaveAttribute("href", "/about");
  });
});
