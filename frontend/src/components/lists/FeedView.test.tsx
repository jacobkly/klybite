import { render, screen, within } from "@testing-library/react";
import { createApi } from "@/lib/api";
import { loadFeeds, type FeedSlug, type FeedsBundle } from "@/lib/lists";
import { sampleTransport } from "@/lib/samples-fs";
import { FeedView } from "./FeedView";

const api = createApi(sampleTransport);
const NOW = new Date("2026-11-25T12:00:00Z");

let bundle: FeedsBundle;
beforeAll(async () => {
  bundle = await loadFeeds(api, 20);
});

const show = (slug: FeedSlug, b: FeedsBundle = bundle) => render(<FeedView bundle={b} slug={slug} now={NOW} />);

describe("FeedView", () => {
  it("names the feed and says what it holds", () => {
    show("recent-closures", {
      ...bundle,
      feeds: { ...bundle.feeds, counts: { ...bundle.feeds.counts, closures_30d: 6 } },
    });
    expect(screen.getByRole("heading", { level: 1, name: "Recent closures" })).toBeInTheDocument();
    expect(screen.getByText(/The official record says if they have reopened/)).toBeInTheDocument();
    expect(screen.getByText("6 closures in King County in the last 30 days.")).toBeInTheDocument();
  });

  it("hangs each feed's own awning under its name", () => {
    for (const [slug, tone] of [
      ["recent-closures", "ink"],
      ["biggest-improvements", "A"],
      ["recently-inspected", "blue"],
    ] as const) {
      const { container, unmount } = show(slug);
      expect(container.querySelector("header [data-on]")).toHaveAttribute("data-tone", tone);
      unmount();
    }
  });

  it("lists every place with its closure date", () => {
    show("recent-closures");
    const rows = screen.getAllByRole("listitem");
    expect(rows).toHaveLength(bundle.feeds.recent_closures.length);
    expect(within(rows[0]!).getByText("Closed Dec 22, 2026")).toBeInTheDocument();
    expect(within(rows[2]!).getByText("Closed Dec 2, 2026")).toBeInTheDocument();
  });

  it("shows where an improved place started", () => {
    show("biggest-improvements");
    expect(screen.getByText("485 places moved up to an A or B in the last 12 months.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /^Lune Cafe\. .*Up from a D in Dec 2025\.$/ })).toHaveAttribute(
      "href",
      "/p/k5zax62c",
    );
  });

  it("dates the newest inspections", () => {
    show("recently-inspected");
    expect(screen.getAllByText("Inspected Dec 25, 2026").length).toBeGreaterThan(0);
    expect(screen.queryByText(/closures in the last 30 days/)).not.toBeInTheDocument();
  });

  it("links to the other feeds and marks this one", () => {
    show("recently-inspected");
    const nav = screen.getByRole("navigation", { name: "Discover lists" });
    expect(within(nav).getByRole("link", { name: "Inspected" })).toHaveAttribute("aria-current", "page");
    expect(within(nav).getByRole("link", { name: "Closures" })).toHaveAttribute("href", "/discover/recent-closures");
    expect(screen.getByRole("link", { name: "Discover" })).toHaveAttribute("href", "/discover");
  });

  it("says so when the feed is empty", () => {
    show("biggest-improvements", { ...bundle, feeds: { ...bundle.feeds, biggest_improvements: [] } });
    expect(screen.getByText("Nothing here right now.")).toBeInTheDocument();
    expect(screen.queryAllByRole("listitem")).toHaveLength(0);
  });
});
