import { render, screen, within } from "@testing-library/react";
import { createApi } from "@/lib/api";
import { sampleTransport } from "@/lib/samples-fs";
import { loadShare } from "@/lib/share";
import { ShareView } from "./ShareView";

const api = createApi(sampleTransport);
const NOW = new Date("2026-11-25T12:00:00Z");

async function show(id: string) {
  const s = await loadShare(api, id);
  if (!s) throw new Error(`no sample for ${id}`);
  return render(<ShareView place={s.place} attribution={s.attribution} now={NOW} />);
}

describe("ShareView", () => {
  it("shows the sign, the official result and when it was last inspected", async () => {
    await show("k7gvt5uz");
    expect(screen.getByRole("heading", { level: 1, name: "Tan Dinh Deli" })).toBeInTheDocument();
    expect(screen.getByText("Restaurant · Seattle")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Klybite A, on a scale from A to D" })).toBeInTheDocument();
    expect(screen.getByText("Officially Excellent")).toBeInTheDocument();
    expect(screen.getByText("King County's own result")).toBeInTheDocument();
    expect(screen.getByText("Last inspected Nov 18, 2026")).toBeInTheDocument();
  });

  it("opens the full place page, gives directions and links the official record", async () => {
    await show("k7gvt5uz");
    expect(screen.getByRole("link", { name: "See inspection history" })).toHaveAttribute("href", "/p/k7gvt5uz");
    expect(screen.getByRole("link", { name: /Directions/ }).getAttribute("href")).toMatch(/google\.com\/maps/);
    const official = screen.getByRole("link", { name: /Official record/ });
    expect(official.getAttribute("href")).toMatch(/kingcounty\.gov/);
    expect(official).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("credits the source", async () => {
    await show("k7gvt5uz");
    expect(screen.getByText(/^Data from King County/)).toBeInTheDocument();
  });

  it("puts a recent closure above everything", async () => {
    await show("kl6wogrg");
    const alert = screen.getByRole("alert");
    expect(within(alert).getByText("Closed by the health department recently.")).toBeInTheDocument();
    expect(alert.compareDocumentPosition(screen.getByRole("heading", { level: 1 }))).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });

  it("has no Directions button for a place without a location", async () => {
    await show("klxpruaw");
    expect(screen.queryByRole("link", { name: /Directions/ })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "See inspection history" })).toBeInTheDocument();
  });

  it("says when the county dropped the place and doesn't send anyone there", async () => {
    const s = (await loadShare(api, "k7gvt5uz"))!;
    render(<ShareView place={{ ...s.place, status: "unknown" }} attribution={s.attribution} now={NOW} />);
    expect(screen.getByRole("status")).toHaveTextContent("King County no longer lists this place.");
    expect(screen.queryByRole("link", { name: /Directions/ })).not.toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Klybite A, on a scale from A to D" })).toBeInTheDocument();
  });

  it("says what NEW means and never shows a letter for it", async () => {
    await show("ken2x35y");
    expect(screen.getByRole("img", { name: "Not enough recent inspections" })).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: /^Klybite [A-D]/ })).not.toBeInTheDocument();
  });
});
