import { render, screen } from "@testing-library/react";
import type { ShareCard } from "@/lib/share";
import { BrandImage, ShareImage, fitName } from "./ShareImage";

const CARD: ShareCard = {
  name: "Tan Dinh Deli",
  where: "Restaurant · Seattle",
  tier: "A",
  tierLine: "Klybite A",
  official: "Officially Excellent · King County",
  last: "Last inspected Nov 18, 2026",
  closed: false,
  unlisted: false,
  county: "King County",
};

describe("ShareImage", () => {
  it("draws the letter, the official line and the date, with the source", () => {
    render(<ShareImage card={CARD} />);
    for (const text of ["A", "Tan Dinh Deli", "Klybite A", "Officially Excellent · King County", "Data from King County"]) {
      expect(screen.getByText(text)).toBeInTheDocument();
    }
    expect(screen.queryByText(/Closed by the health department/)).not.toBeInTheDocument();
  });

  it("leads with a closure", () => {
    render(<ShareImage card={{ ...CARD, tier: "D", tierLine: "Klybite D", closed: true }} />);
    expect(screen.getByText("Closed by the health department recently.")).toBeInTheDocument();
  });

  it("says when the county dropped the place, unless a closure comes first", () => {
    const { unmount } = render(<ShareImage card={{ ...CARD, unlisted: true }} />);
    expect(screen.getByText("King County no longer lists this place.")).toBeInTheDocument();
    unmount();
    render(<ShareImage card={{ ...CARD, unlisted: true, closed: true }} />);
    expect(screen.getByText("Closed by the health department recently.")).toBeInTheDocument();
    expect(screen.queryByText("King County no longer lists this place.")).not.toBeInTheDocument();
  });

  it("never draws a letter for NEW", () => {
    const { container } = render(
      <ShareImage card={{ ...CARD, tier: "NEW", tierLine: "Not enough recent inspections" }} />,
    );
    expect(screen.getByText("Not enough recent inspections")).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/Klybite [A-D]/);
  });

  it("has a plain card for when the place can't load", () => {
    render(<BrandImage />);
    expect(screen.getByText("Health inspection ratings from public records")).toBeInTheDocument();
  });
});

describe("fitName", () => {
  it("shrinks long names, then cuts them", () => {
    expect(fitName("Tan Dinh Deli")).toEqual({ text: "Tan Dinh Deli", size: 72 });
    expect(fitName("The Pink Door Italian Restaurant").size).toBe(60);
    expect(fitName("A".repeat(45)).size).toBe(52);
    const cut = fitName("Word ".repeat(20));
    expect(cut.text.length).toBeLessThanOrEqual(56);
    expect(cut.text.endsWith("…")).toBe(true);
  });
});
