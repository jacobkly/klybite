import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import closure from "@samples/place-recent-closure.json";
import noLocation from "@samples/place-no-location.json";
import tierA from "@samples/place-tier-a.json";
import tierB from "@samples/place-tier-b.json";
import tierC from "@samples/place-tier-c.json";
import tierD from "@samples/place-tier-d.json";
import tierNew from "@samples/place-tier-new.json";
import { ratingFromPlace } from "@/lib/place";
import type { PlaceEnvelope } from "@/lib/types";
import { AgeFlag } from "./AgeFlag";
import { ClosedTag, ClosureBanner } from "./Closure";
import { Rating } from "./Rating";
import { TierBadge } from "./TierBadge";

const NOW = new Date("2026-11-25T12:00:00Z");
const place = (sample: unknown) => (sample as PlaceEnvelope).data;

describe("TierBadge", () => {
  it("shows the letter and reads as a sentence", () => {
    render(<TierBadge tier="B" size="card" />);
    const badge = screen.getByRole("img", { name: "Klybite B" });
    expect(badge).toHaveTextContent("B");
    expect(badge).toHaveClass("card");
  });

  it("never shows a letter for NEW or UNRATED", () => {
    render(
      <>
        <TierBadge tier="NEW" size="row" />
        <TierBadge tier="UNRATED" size="row" />
      </>,
    );
    expect(screen.getByRole("img", { name: "Not enough recent inspections" })).toHaveTextContent("");
    expect(screen.getByRole("img", { name: "Not rated by Klybite" })).toHaveTextContent("");
  });

  it("can carry the Klybite label so it's clear whose rating it is", () => {
    render(<TierBadge tier="A" size="hero" withLabel />);
    expect(screen.getByText("Klybite")).toBeInTheDocument();
  });
});

describe("Rating hero", () => {
  it("shows tier A with the official line, percentile, trend and confidence", () => {
    render(<Rating rating={ratingFromPlace(place(tierA))} variant="hero" now={NOW} />);
    expect(screen.getByRole("img", { name: "Klybite A" })).toBeInTheDocument();
    const official = screen.getByRole("link", { name: /Officially Excellent · King County/ });
    expect(official).toHaveAttribute("href", place(tierA).links.official);
    expect(screen.getByText(/better than 46% of rated places/)).toBeInTheDocument();
    expect(screen.getByText("Steady")).toBeInTheDocument();
    expect(screen.getByText("Based on 2 routine inspections in the last 2 years.")).toBeInTheDocument();
    expect(screen.queryByText("Why different?")).not.toBeInTheDocument();
  });

  it("shows B and C with a slipping trend", () => {
    for (const sample of [tierB, tierC]) {
      const { unmount } = render(<Rating rating={ratingFromPlace(place(sample))} variant="hero" now={NOW} />);
      expect(screen.getByText("Slipping")).toBeInTheDocument();
      expect(screen.getByText("↓")).toHaveAttribute("aria-hidden", "true");
      unmount();
    }
  });

  it("explains why the ratings differ in one tap", async () => {
    render(<Rating rating={ratingFromPlace(place(tierD))} variant="hero" now={NOW} />);
    expect(screen.getByRole("img", { name: "Klybite D" })).toBeInTheDocument();
    expect(screen.getByText(/Officially Okay/)).toBeInTheDocument();
    await userEvent.click(screen.getByText("Why different?"));
    expect(screen.getByText(/King County rates this place Okay\. Klybite gives it a D/)).toBeVisible();
  });

  it("explains a difference for a place with no map location too", () => {
    render(<Rating rating={ratingFromPlace(place(noLocation))} variant="hero" now={NOW} />);
    expect(screen.getByText("Why different?")).toBeInTheDocument();
    expect(screen.getByText("Improving")).toBeInTheDocument();
  });

  it("makes clear NEW is about inspections, not a new place", async () => {
    render(<Rating rating={ratingFromPlace(place(tierNew))} variant="hero" now={NOW} />);
    expect(screen.getByRole("img", { name: "Not enough recent inspections" })).toBeInTheDocument();
    expect(screen.getByText("Not enough recent inspections for a Klybite rating yet.")).toBeInTheDocument();
    expect(screen.getByText("On King County's records since 2006.")).toBeInTheDocument();
    expect(screen.getByText(/Officially Good/)).toBeInTheDocument();
    expect(screen.queryByText(/% of rated places/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Based on/)).not.toBeInTheDocument();
    await userEvent.click(screen.getByText("What does this mean?"));
    expect(screen.getByText(/doesn't mean the place is new/)).toBeVisible();
  });

  it("shows no trend for a recent closure with too little data", () => {
    const rating = { ...ratingFromPlace(place(closure)), trend: "not_enough_data" as const };
    render(<Rating rating={rating} variant="hero" now={NOW} />);
    expect(screen.getByRole("img", { name: "Klybite D" })).toBeInTheDocument();
    expect(screen.queryByText(/Improving|Steady|Slipping/)).not.toBeInTheDocument();
  });

  it("notes repeat follow-ups", () => {
    const rating = { ...ratingFromPlace(place(tierC)), overrideReason: "repeat_followups" };
    render(<Rating rating={rating} variant="hero" now={NOW} />);
    expect(screen.getByText("Needed several follow-up visits recently.")).toBeInTheDocument();
  });
});

describe("Rating card", () => {
  it("keeps it short and adds the closed tag", () => {
    const rating = { ...ratingFromPlace(place(closure)) };
    render(<Rating rating={rating} variant="card" now={NOW} />);
    expect(screen.getByText("Closed")).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("shows the trend and how sure we are when it has the full place", () => {
    render(<Rating rating={ratingFromPlace(place(tierC))} variant="card" now={NOW} />);
    expect(screen.getByText(/Improving|Steady|Slipping/)).toBeInTheDocument();
    expect(screen.getByText(/Based on/)).toBeInTheDocument();
  });

  it("leaves them out for a list row, which doesn't have them", () => {
    const rating = { ...ratingFromPlace(place(tierC)), trend: null, inspectionsUsed: 0 };
    render(<Rating rating={rating} variant="card" now={NOW} />);
    expect(screen.queryByText(/Improving|Steady|Slipping|Based on/)).not.toBeInTheDocument();
  });
});

describe("AgeFlag", () => {
  it("shows only after 12 months", () => {
    const { container } = render(<AgeFlag lastInspection="2026-02-10" now={NOW} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("uses plain time, long or short", () => {
    render(
      <>
        <AgeFlag lastInspection="2025-05-21" now={NOW} />
        <AgeFlag lastInspection="2025-05-21" now={NOW} short />
      </>,
    );
    expect(screen.getByText("Last inspected 1 year 6 months ago")).toBeInTheDocument();
    expect(screen.getByText("1.5 years since last inspection")).toBeInTheDocument();
  });
});

describe("ClosureBanner", () => {
  it("says when and points to the official record", () => {
    render(<ClosureBanner closedOn="2026-11-23" officialUrl="https://kingcounty.gov/x" />);
    const banner = screen.getByRole("alert");
    expect(within(banner).getByText("Closed by the health department on Nov 23, 2026.")).toBeInTheDocument();
    expect(within(banner).getByRole("link", { name: /Check the official record/ })).toHaveAttribute(
      "href",
      "https://kingcounty.gov/x",
    );
  });

  it("has a tag for lists", () => {
    render(<ClosedTag />);
    expect(screen.getByText("Closed")).toBeInTheDocument();
  });
});
