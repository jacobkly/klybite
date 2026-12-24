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
import { Sign } from "./Sign";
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

describe("Sign", () => {
  it("shows the whole scale, what the letter means, the reason, then the official result", () => {
    const { container } = render(<Sign rating={ratingFromPlace(place(tierA))} reason now={NOW} />);
    expect(screen.getByRole("img", { name: "Klybite A, on a scale from A to D" })).toHaveTextContent("ABCD");
    expect(screen.getByText("Few problems lately")).toBeInTheDocument();
    expect(screen.getByText(/^Its last 2 routine inspections averaged .* red points?\. 5 or fewer is an A\.$/)).toBeInTheDocument();
    const text = container.textContent!;
    expect(text.indexOf("Few problems lately")).toBeLessThan(text.indexOf("Officially Excellent"));
    expect(screen.getByText("King County's own result")).toBeInTheDocument();
    expect(screen.queryByText("Why different?")).not.toBeInTheDocument();
    expect(screen.queryByText(/% of rated places/)).not.toBeInTheDocument();
  });

  it("explains why the ratings differ in one tap", async () => {
    render(<Sign rating={ratingFromPlace(place(tierD))} reason now={NOW} />);
    expect(screen.getByRole("img", { name: /^Klybite D/ })).toBeInTheDocument();
    expect(screen.getByText("Officially Okay")).toBeInTheDocument();
    await userEvent.click(screen.getByText("Why different?"));
    expect(screen.getByText(/King County rates this place Okay\. Klybite gives it a D/)).toBeVisible();
  });

  it("makes clear NEW is about inspections, not a new place", () => {
    render(<Sign rating={ratingFromPlace(place(tierNew))} reason now={NOW} />);
    expect(screen.getByRole("img", { name: "Not enough recent inspections" })).toBeInTheDocument();
    expect(screen.getByText("Not enough inspections yet")).toBeInTheDocument();
    expect(screen.getByText(/doesn't mean the place is new.*On King County's records since 2006\./)).toBeInTheDocument();
    expect(screen.getByText("Officially Good")).toBeInTheDocument();
  });

  it("says a closure is why it's a D", () => {
    const rating = { ...ratingFromPlace(place(closure)), overrideReason: "recent_closure" };
    render(<Sign rating={rating} reason now={NOW} />);
    expect(screen.getByText(/closed it in the last 90 days/)).toBeInTheDocument();
  });

  it("says when a county has no rating of its own", () => {
    const rating = { ...ratingFromPlace(place(tierC)), county: "Snohomish County", nativeLabel: null, nativeRank: null };
    render(<Sign rating={rating} reason now={NOW} />);
    expect(screen.getByText("Snohomish County doesn't publish its own rating for this place.")).toBeInTheDocument();
    expect(screen.queryByText("Why different?")).not.toBeInTheDocument();
  });

  it("flags an old inspection", () => {
    const rating = { ...ratingFromPlace(place(tierC)), lastInspection: "2025-05-21" };
    render(<Sign rating={rating} now={NOW} />);
    expect(screen.getByText("Last inspected 1 year 6 months ago")).toBeInTheDocument();
  });
});

describe("Rating card", () => {
  it("keeps it short and adds the closed tag", () => {
    render(<Rating rating={ratingFromPlace(place(closure))} now={NOW} />);
    expect(screen.getByText("Closed")).toBeInTheDocument();
    expect(screen.getByText("Serious problems lately")).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("shows the trend and how sure we are when it has the full place", () => {
    render(<Rating rating={ratingFromPlace(place(tierC))} now={NOW} />);
    expect(screen.getByText(/Improving|Steady|Slipping/)).toBeInTheDocument();
    expect(screen.getByText(/Based on/)).toBeInTheDocument();
  });

  it("shows an improving trend for a place with no map location too", () => {
    render(<Rating rating={ratingFromPlace(place(noLocation))} now={NOW} />);
    expect(screen.getByText("Improving")).toBeInTheDocument();
    expect(screen.getByText("↑")).toHaveAttribute("aria-hidden", "true");
  });

  it("shows no trend with too little data", () => {
    const rating = { ...ratingFromPlace(place(tierB)), trend: "not_enough_data" };
    render(<Rating rating={rating} now={NOW} />);
    expect(screen.queryByText(/Improving|Steady|Slipping/)).not.toBeInTheDocument();
  });

  it("leaves them out for a list row, which doesn't have them", () => {
    const rating = { ...ratingFromPlace(place(tierC)), trend: null, inspectionsUsed: 0 };
    render(<Rating rating={rating} now={NOW} />);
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
