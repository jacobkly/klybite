import { render, screen, within } from "@testing-library/react";
import { createApi } from "@/lib/api";
import { loadDiscover, type DiscoverBundle } from "@/lib/discover";
import { FEED_PREVIEW } from "@/lib/lists";
import { sampleTransport } from "@/lib/samples-fs";
import { DiscoverView } from "./DiscoverView";

const api = createApi(sampleTransport);
const NOW = new Date("2026-11-25T12:00:00Z");

let bundle: DiscoverBundle;
beforeAll(async () => {
  bundle = await loadDiscover(api);
});

const show = (b: DiscoverBundle = bundle) => render(<DiscoverView bundle={b} now={NOW} />);

describe("DiscoverView", () => {
  it("leads with what the page is", () => {
    show();
    expect(screen.getByRole("heading", { level: 1, name: "Discover" })).toBeInTheDocument();
    expect(screen.getByText("What changed lately at places in the Puget Sound area.")).toBeInTheDocument();
  });

  it("tells the county's numbers in words beside the pictures", () => {
    const { container } = show({
      ...bundle,
      story: {
        county: "King County",
        key: "king",
        rated: 1000,
        letters: [
          { tier: "A", places: 747, of100: 75 },
          { tier: "B", places: 200, of100: 20 },
          { tier: "C", places: 50, of100: 5 },
          { tier: "D", places: 3, of100: 0 },
        ],
        routine: 31182,
        finds: [
          { code: "1", category: "cleaning", severity: "minor", text: "Wiping cloths", share_of_inspections: 0.09 },
          { code: "2", category: "temperature", severity: "critical", text: "Cold holding", share_of_inspections: 0.06 },
        ],
      },
    });
    const story = screen.getByRole("region", { name: "The big picture" });
    expect(container.querySelectorAll('[class*="signs"] > span')).toHaveLength(100);
    const [letters, finds] = within(story).getAllByRole("list");
    expect(within(letters!).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "A75Few problems lately747 places",
      "B20Some problems lately200 places",
      "C5Many problems lately50 places",
      "D<1Serious problems lately3 places",
    ]);
    expect(within(finds!).getByText("Cold holding")).toBeInTheDocument();
    expect(finds).toHaveTextContent("Critical · 6 in every 100 inspections");
    expect(within(story).getByRole("link", { name: "More about King County" })).toHaveAttribute(
      "href",
      "/areas/county/king",
    );
  });

  it("leaves the story out when there are no numbers for it", () => {
    show({ ...bundle, story: null });
    expect(screen.queryByRole("region", { name: "The big picture" })).toBeNull();
  });

  it("previews each feed and links to the whole list", () => {
    show();
    for (const [title, slug] of [
      ["Recently inspected", "recently-inspected"],
      ["Recent closures", "recent-closures"],
      ["Biggest improvements", "biggest-improvements"],
    ] as const) {
      const section = screen.getByRole("region", { name: title });
      expect(section.querySelectorAll("li:not(details li)")).toHaveLength(FEED_PREVIEW);
      expect(within(section).getByRole("link", { name: `See all ${title.toLowerCase()}` })).toHaveAttribute(
        "href",
        `/discover/${slug}`,
      );
    }
  });

  it("gives each row the fact that put it there", () => {
    show();
    const inspected = screen.getByRole("region", { name: "Recently inspected" });
    expect(within(inspected).getAllByText("Inspected Dec 25, 2026").length).toBeGreaterThan(0);

    const closures = screen.getByRole("region", { name: "Recent closures" });
    const first = within(closures).getAllByRole("link")[0]!;
    expect(first).toHaveAttribute("href", "/p/k53a464x");
    expect(within(first).getByText("Closed Dec 22, 2026")).toBeInTheDocument();

    const improved = screen.getByRole("region", { name: "Biggest improvements" });
    expect(within(improved).getByRole("link", { name: /^Lune Cafe\. .*Up from a D in Dec 2025\.$/ })).toBeInTheDocument();
  });

  it("puts the counts with their feeds", () => {
    show({ ...bundle, feeds: { ...bundle.feeds, counts: { ...bundle.feeds.counts, closures_30d: 6 } } });
    expect(
      within(screen.getByRole("region", { name: "Recent closures" })).getByText("6 closures in King County in the last 30 days."),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole("region", { name: "Biggest improvements" })).getByText(
        "485 places moved up to an A or B in the last 12 months.",
      ),
    ).toBeInTheDocument();
  });

  it("says so when a feed is empty and drops its link", () => {
    show({ ...bundle, feeds: { ...bundle.feeds, recent_closures: [] } });
    const closures = screen.getByRole("region", { name: "Recent closures" });
    expect(within(closures).getByText("Nothing here right now.")).toBeInTheDocument();
    expect(within(closures).queryByRole("link", { name: /See all/ })).not.toBeInTheDocument();
  });

  it("opens with a street of shops that lead to each part", () => {
    show({ ...bundle, inspected: 7828, feeds: { ...bundle.feeds, counts: { ...bundle.feeds.counts, closures_30d: 4 } } });
    const street = within(screen.getByRole("navigation", { name: "On this page" }));
    expect(street.getAllByRole("link").map((a) => a.getAttribute("href"))).toEqual([
      "/discover/recent-closures",
      "/discover/biggest-improvements",
      "/discover/recently-inspected",
      "#cities",
    ]);
    expect(street.getByRole("link", { name: "Closures. 4 in King County in the last 30 days" })).toBeInTheDocument();
    expect(street.getByRole("link", { name: "Inspected. 7,828 places in the last 6 months" })).toBeInTheDocument();
  });

  it("puts words in the window when a number is missing", () => {
    show({ ...bundle, inspected: null, feeds: { ...bundle.feeds, counts: { ...bundle.feeds.counts, closures_30d: null } } });
    const street = within(screen.getByRole("navigation", { name: "On this page" }));
    expect(street.getByRole("link", { name: "Closures. Closed lately" })).toBeInTheDocument();
    expect(street.getByRole("link", { name: "Inspected. The newest inspections" })).toBeInTheDocument();
  });

  it("shows how the big chains rate and links to each", () => {
    show();
    const chains = within(screen.getByRole("region", { name: "Big chains" }));
    const links = chains.getAllByRole("link");
    expect(links.map((a) => a.getAttribute("href"))).toEqual(bundle.chains!.list.map((c) => `/chains/${c.id}`));
    expect(links[0]).toHaveTextContent(/have an A/);
  });

  it("gives the largest cities a bar and links to the rest", () => {
    show();
    const cities = within(screen.getByRole("region", { name: "Around town" }));
    expect(cities.getAllByRole("link")).toHaveLength(bundle.cities.length);
    expect(cities.getAllByRole("link")[0]).toHaveAttribute("href", "/areas/city/seattle");
    expect(cities.getByRole("heading", { name: "More cities" })).toBeInTheDocument();
  });

  it("leaves out chains and cities that didn't load", () => {
    show({ ...bundle, chains: null, cities: [] });
    expect(screen.queryByRole("region", { name: "Big chains" })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Around town" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /^Cities/ })).not.toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Recent closures" })).toBeInTheDocument();
  });

  it("ends with the source", () => {
    show();
    expect(screen.getByText(/Public Health - Seattle & King County/)).toBeInTheDocument();
  });
});
