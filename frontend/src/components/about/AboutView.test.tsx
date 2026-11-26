import jurisdictionsSample from "@samples/jurisdictions.json";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MAPS_APP_KEY } from "@/lib/directions";
import { findJurisdiction, type AboutBundle } from "@/lib/jurisdiction";
import type { JurisdictionList } from "@/lib/types";
import { AboutView } from "./AboutView";

const list = jurisdictionsSample as unknown as JurisdictionList;
const KING: AboutBundle = { jurisdiction: findJurisdiction(list, "us-wa-king"), methodVersion: "kly-wa-v1" };
const DOWN: AboutBundle = { jurisdiction: null, methodVersion: null };

const show = (bundle: AboutBundle = KING) => render(<AboutView bundle={bundle} />);

afterEach(() => window.localStorage.clear());

describe("AboutView", () => {
  it("says what Klybite is and that it isn't the health department", () => {
    show();
    expect(screen.getByRole("heading", { level: 1, name: "About Klybite" })).toBeInTheDocument();
    expect(screen.getByText(/isn't the health department/)).toBeInTheDocument();
  });

  it("explains the rating with its cutoffs and links to the full method", () => {
    show();
    const how = screen.getByRole("region", { name: "How the Klybite rating works" });
    const table = within(how).getByRole("table", { name: "Klybite rating by average red points" });
    const rows = within(table).getAllByRole("row");
    expect(rows).toHaveLength(5);
    expect(within(rows[1]!).getByText("Klybite A")).toBeInTheDocument();
    expect(within(rows[1]!).getByText("0 to 5")).toBeInTheDocument();
    expect(within(rows[4]!).getByText("Over 35")).toBeInTheDocument();
    expect(within(how).getByText(/closed in the last 90 days gets a D/)).toBeInTheDocument();
    expect(within(how).getByText("kly-wa-v1")).toBeInTheDocument();
    expect(within(how).getByRole("link", { name: /Read the full method/ })).toHaveAttribute(
      "href",
      "https://github.com/jacobkly/klybite/blob/main/documentation/methodology.md",
    );
  });

  it("shows King County's own labels exactly as published", () => {
    show();
    const official = screen.getByRole("region", { name: "King County's own rating" });
    expect(within(official).getByText("Needs To Improve")).toBeInTheDocument();
    expect(within(official).getByText(/Closed by Public Health in the last 90 days/)).toBeInTheDocument();
    expect(within(official).getByRole("link", { name: /How King County rates places/ })).toHaveAttribute(
      "href",
      "https://kingcounty.gov/en/dept/dph/health-safety/food-safety/inspection-rating-system/rating-system",
    );
  });

  it("shows how strict the county is", () => {
    show();
    const strict = screen.getByRole("region", { name: "How King County inspects" });
    const fact = (label: string) => within(strict).getByText(label).nextElementSibling?.textContent;
    expect(fact("Routine inspections")).toBe("30,457");
    expect(fact("Red points per inspection")).toBe("4.8");
    expect(fact("Inspections with no red points")).toBe("70%");
  });

  it("lists each source with its dates on the local calendar", () => {
    show();
    const sources = screen.getByRole("region", { name: "Where the data comes from" });
    const items = within(sources).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(within(items[0]!).getByRole("link", { name: /Food Establishment Inspection Data/ })).toHaveAttribute(
      "href",
      "https://data.kingcounty.gov/Health-Wellness/Food-Establishment-Inspection-Data/r878-4sxa/about_data",
    );
    // The run at 02:35 UTC on Nov 26 was the evening of Nov 25 in Seattle.
    expect(within(items[0]!).getByText("Last checked").nextElementSibling?.textContent).toBe("Nov 25, 2026");
    expect(within(items[1]!).getByText("Newest record").nextElementSibling?.textContent).toBe("Jul 15, 2026");
    expect(within(items[0]!).queryByText(/is behind/)).not.toBeInTheDocument();
  });

  it("flags a source that is behind", () => {
    const j = KING.jurisdiction!;
    show({ ...KING, jurisdiction: { ...j, sources: [{ ...j.sources[0]!, stale: true }] } });
    expect(screen.getByText(/This source is behind/)).toBeInTheDocument();
  });

  it("still explains the method when the API is down", () => {
    show(DOWN);
    expect(screen.getByRole("region", { name: "How the Klybite rating works" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "King County's own rating" })).not.toBeInTheDocument();
    expect(screen.getByText("Couldn't load the sources right now. Try again in a moment.")).toBeInTheDocument();
  });

  it("forgets the remembered maps app", () => {
    window.localStorage.setItem(MAPS_APP_KEY, "apple");
    show();
    const device = screen.getByRole("region", { name: "On this device" });
    expect(within(device).getByText("Directions open in Apple Maps on this device.")).toBeInTheDocument();
    fireEvent.click(within(device).getByRole("button", { name: "Forget my maps app" }));
    expect(window.localStorage.getItem(MAPS_APP_KEY)).toBeNull();
    expect(within(device).getByText(/Klybite will ask which maps app to use next time/)).toBeInTheDocument();
    expect(within(device).queryByRole("button")).not.toBeInTheDocument();
  });

  it("has nothing to forget when no app is saved", () => {
    show();
    expect(screen.getByText("Klybite hasn't saved a maps app on this device.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Forget my maps app" })).not.toBeInTheDocument();
  });
});
