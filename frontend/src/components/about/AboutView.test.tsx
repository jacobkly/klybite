import jurisdictionsSample from "@samples/jurisdictions.json";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MAPS_APP_KEY } from "@/lib/directions";
import { loadedCounties, type AboutBundle } from "@/lib/jurisdiction";
import type { Jurisdiction, JurisdictionList } from "@/lib/types";
import { RECENT_KEY, rememberSearch } from "../search/recent-searches";
import { AboutView } from "./AboutView";

const list = jurisdictionsSample as unknown as JurisdictionList;
const [king, snohomish] = loadedCounties(list) as [Jurisdiction, Jurisdiction];
const BOTH: AboutBundle = { counties: [king, snohomish], methodVersion: "kly-wa-v3" };
const DOWN: AboutBundle = { counties: [], methodVersion: null };

const show = (bundle: AboutBundle = BOTH) => render(<AboutView bundle={bundle} />);

afterEach(() => window.localStorage.clear());

describe("AboutView", () => {
  it("says what Klybite is, what it covers and that it isn't a health department", () => {
    show();
    expect(screen.getByRole("heading", { level: 1, name: "About Klybite" })).toBeInTheDocument();
    expect(screen.getByText(/Klybite covers King County and Snohomish County so far\./)).toBeInTheDocument();
    expect(screen.getByText(/isn't a health department/)).toBeInTheDocument();
  });

  it("leads with what each letter means", () => {
    show();
    const letters = screen.getByRole("region", { name: "What the letters mean" });
    const table = within(letters).getByRole("table", { name: "Klybite rating by average red points" });
    const rows = within(table).getAllByRole("row");
    expect(rows).toHaveLength(5);
    expect(within(rows[1]!).getByRole("img", { name: "Klybite A" })).toBeInTheDocument();
    expect(within(rows[1]!).getByText("0 to 5")).toBeInTheDocument();
    expect(within(rows[1]!).getByText("Few problems lately")).toBeInTheDocument();
    expect(within(rows[4]!).getByText("Over 35")).toBeInTheDocument();
  });

  it("explains how a letter is worked out", () => {
    show();
    const how = screen.getByRole("region", { name: "How the Klybite rating works" });
    expect(within(how).getByText(/newest 4\..*rated on 2\..*we use 3\./)).toBeInTheDocument();
    expect(within(how).getByText(/can't rate above a C/)).toBeInTheDocument();
    expect(within(how).getByText(/fewer than 2 routine inspections/)).toBeInTheDocument();
    expect(within(how).getByText(/closed in the last 90 days gets a D/)).toBeInTheDocument();
    expect(within(how).getByText("kly-wa-v3")).toBeInTheDocument();
  });

  it("says what a letter can't tell you", () => {
    show();
    const limits = screen.getByRole("region", { name: "What a letter can't tell you" });
    expect(within(limits).getByText(/compare places within one county/)).toBeInTheDocument();
    expect(within(limits).getByText(/the official record is the one that counts/)).toBeInTheDocument();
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

  it("has no rating section for a county that doesn't publish one", () => {
    show();
    expect(screen.queryByRole("region", { name: "Snohomish County's own rating" })).not.toBeInTheDocument();
  });

  it("shows how strict each county is", () => {
    show();
    const section = screen.getByRole("region", { name: "How each county inspects" });
    const fact = (county: string, label: string) =>
      within(within(section).getByRole("heading", { name: label }).parentElement!).getByText(county).nextElementSibling!.textContent;
    expect(fact("King County", "Routine inspections")).toBe("31,180");
    expect(fact("King County", "Red points per inspection")).toBe("4.8");
    expect(fact("King County", "Inspections with no red points")).toBe("70%");
    expect(fact("Snohomish County", "Red points per inspection")).toBe("7.4");
  });

  it("says how it treats each county's rules, even when the API is down", () => {
    for (const bundle of [BOTH, DOWN]) {
      const { unmount } = show(bundle);
      const respect = screen.getByRole("region", { name: "Respecting each county's rules" });
      expect(within(respect).getByText(/don't show, process or keep that county's records/)).toBeInTheDocument();
      expect(within(respect).getByText(/asks us to stop, we stop/)).toBeInTheDocument();
      unmount();
    }
  });

  it("lists each source with its dates on the local calendar", () => {
    show();
    const sources = screen.getByRole("region", { name: "Where the data comes from" });
    const items = within(sources).getAllByRole("listitem");
    expect(items).toHaveLength(3);
    expect(within(items[0]!).getByRole("link", { name: /Food Establishment Inspection Data/ })).toHaveAttribute(
      "href",
      "https://data.kingcounty.gov/Health-Wellness/Food-Establishment-Inspection-Data/r878-4sxa/about_data",
    );
    expect(within(items[0]!).getByText("Last checked").nextElementSibling?.textContent).toBe("Dec 28, 2026");
    expect(within(items[1]!).getByText("Last updated").nextElementSibling?.textContent).toBe("Jul 15, 2026");
    expect(within(items[2]!).getByRole("link", { name: /Snohomish County Health Department/ })).toBeInTheDocument();
    expect(within(sources).queryByText(/is behind/)).not.toBeInTheDocument();
  });

  it("uses the county's own calendar day", () => {
    // 02:35 UTC on Nov 26 was the evening of Nov 25 in Seattle.
    const source = { ...king.sources[0]!, last_success_at: "2026-11-26T02:35:00Z" };
    show({ ...BOTH, counties: [{ ...king, sources: [source] }] });
    const sources = screen.getByRole("region", { name: "Where the data comes from" });
    expect(within(sources).getByText("Last checked").nextElementSibling?.textContent).toBe("Nov 25, 2026");
  });

  it("says when a county only posts its latest inspections", () => {
    show();
    expect(screen.queryByText(/only posts its recent inspections/)).not.toBeInTheDocument();
    show({ ...BOTH, counties: [{ ...king, sources: [{ ...king.sources[0]!, short_history: true }] }] });
    expect(screen.getByText(/King County only posts its recent inspections/)).toBeInTheDocument();
  });

  it("flags a source that is behind", () => {
    show({ ...BOTH, counties: [{ ...king, sources: [{ ...king.sources[0]!, stale: true }] }] });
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

  it("clears the searches saved on this device", () => {
    rememberSearch("pho");
    show();
    const device = screen.getByRole("region", { name: "On this device" });
    fireEvent.click(within(device).getByRole("button", { name: "Clear recent searches" }));
    expect(window.localStorage.getItem(RECENT_KEY)).toBeNull();
    expect(within(device).getByText("Klybite hasn't saved any searches on this device.")).toBeInTheDocument();
  });

  it("has nothing to forget when no app is saved", () => {
    show();
    expect(screen.getByText("Klybite hasn't saved a maps app on this device.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Forget my maps app" })).not.toBeInTheDocument();
  });
});
