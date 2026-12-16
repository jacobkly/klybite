import { render, screen, within } from "@testing-library/react";
import { createApi } from "@/lib/api";
import { FEED_PREVIEW, loadFeeds, type FeedsBundle } from "@/lib/lists";
import { sampleTransport } from "@/lib/samples-fs";
import { DiscoverView } from "./DiscoverView";

const api = createApi(sampleTransport);
const NOW = new Date("2026-11-25T12:00:00Z");

let bundle: FeedsBundle;
beforeAll(async () => {
  bundle = await loadFeeds(api);
});

const show = (b: FeedsBundle = bundle) => render(<DiscoverView bundle={b} now={NOW} />);

describe("DiscoverView", () => {
  it("leads with what the page is", () => {
    show();
    expect(screen.getByRole("heading", { level: 1, name: "Discover" })).toBeInTheDocument();
    expect(screen.getByText("What changed lately at places in the Seattle area.")).toBeInTheDocument();
  });

  it("previews each feed and links to the whole list", () => {
    show();
    for (const [title, slug] of [
      ["Recently inspected", "recently-inspected"],
      ["Recent closures", "recent-closures"],
      ["Biggest improvements", "biggest-improvements"],
    ] as const) {
      const section = screen.getByRole("region", { name: title });
      expect(within(section).getAllByRole("listitem")).toHaveLength(FEED_PREVIEW);
      expect(within(section).getByRole("link", { name: `See all ${title.toLowerCase()}` })).toHaveAttribute(
        "href",
        `/discover/${slug}`,
      );
    }
  });

  it("gives each row the fact that put it there", () => {
    show();
    const inspected = screen.getByRole("region", { name: "Recently inspected" });
    expect(within(inspected).getAllByText("Inspected Dec 15, 2026").length).toBeGreaterThan(0);

    const closures = screen.getByRole("region", { name: "Recent closures" });
    const first = within(closures).getAllByRole("link")[0]!;
    expect(first).toHaveAttribute("href", "/p/kzdugh5b");
    expect(within(first).getByText("Closed Dec 3, 2026")).toBeInTheDocument();

    const improved = screen.getByRole("region", { name: "Biggest improvements" });
    expect(within(improved).getByRole("link", { name: /^Lune Cafe\. .*Up from a D in Nov 2025\.$/ })).toBeInTheDocument();
  });

  it("puts the counts with their feeds", () => {
    show({ ...bundle, feeds: { ...bundle.feeds, counts: { ...bundle.feeds.counts, closures_30d: 6 } } });
    expect(
      within(screen.getByRole("region", { name: "Recent closures" })).getByText("6 closures in the last 30 days."),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole("region", { name: "Biggest improvements" })).getByText(
        "313 places moved up to an A or B in the last 12 months.",
      ),
    ).toBeInTheDocument();
  });

  it("says so when a feed is empty and drops its link", () => {
    show({ ...bundle, feeds: { ...bundle.feeds, recent_closures: [] } });
    const closures = screen.getByRole("region", { name: "Recent closures" });
    expect(within(closures).getByText("Nothing here right now.")).toBeInTheDocument();
    expect(within(closures).queryByRole("link", { name: /See all/ })).not.toBeInTheDocument();
  });

  it("ends with the source", () => {
    show();
    expect(screen.getByText(/Public Health - Seattle & King County/)).toBeInTheDocument();
  });
});
