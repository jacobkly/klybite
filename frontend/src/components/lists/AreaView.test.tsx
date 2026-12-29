import { render, screen, within } from "@testing-library/react";
import { createApi } from "@/lib/api";
import { loadArea, type AreaBundle } from "@/lib/lists";
import { sampleTransport } from "@/lib/samples-fs";
import { AreaView } from "./AreaView";

const api = createApi(sampleTransport);
const NOW = new Date("2026-11-25T12:00:00Z");

let seattle: AreaBundle;
let zip: AreaBundle;
let hood: AreaBundle;
beforeAll(async () => {
  seattle = (await loadArea(api, "city", "seattle"))!;
  zip = (await loadArea(api, "zip", "98101"))!;
  hood = (await loadArea(api, "neighborhood", "central-business-district"))!;
});

const show = (bundle: AreaBundle) => render(<AreaView bundle={bundle} now={NOW} />);

describe("AreaView", () => {
  it("names the area and its kind", () => {
    show(seattle);
    expect(screen.getByRole("heading", { level: 1, name: "Seattle" })).toBeInTheDocument();
    expect(screen.getByText("City")).toBeInTheDocument();
    expect(screen.getByText("4,941 places. 4,292 rated.")).toBeInTheDocument();
  });

  it("puts the name on a plain street sign, without an awning", () => {
    const { container } = show(seattle);
    expect(container.querySelector("header [data-on]")).toBeNull();
  });

  it("calls a ZIP a ZIP", () => {
    show(zip);
    expect(screen.getByRole("heading", { level: 1, name: "ZIP 98101" })).toBeInTheDocument();
    expect(screen.getByText("ZIP code")).toBeInTheDocument();
  });

  it("compares the area with the county and says how places were counted", () => {
    show(hood);
    const summary = screen.getByRole("region", { name: "How places here rate" });
    expect(within(summary).getByText("Klybite A: 212")).toBeInTheDocument();
    expect(within(summary).getByText("4.4 red points")).toBeInTheDocument();
    expect(within(summary).getByText("4.8 red points")).toBeInTheDocument();
    const fact = (label: string) => within(summary).getByText(label).nextElementSibling?.textContent;
    expect(fact("Routine inspections in the last 2 years:")).toBe("805");
    expect(fact("Closures in the last 12 months:")).toBe("1");
    expect(within(summary).getByText("Counts the places inside the area's boundary.")).toBeInTheDocument();
  });

  it("compares an area across a county line with the county most of it is in", () => {
    const [king] = hood.area.jurisdictions;
    const other = { slug: "us-wa-snohomish", name: "Snohomish County, Washington", short_name: "Snohomish County" };
    show({ ...hood, area: { ...hood.area, jurisdictions: [king!, other] } });
    const summary = screen.getByRole("region", { name: "How places here rate" });
    expect(within(summary).getByText("King County:")).toBeInTheDocument();
    expect(summary).not.toHaveTextContent("Snohomish County");
  });

  it("leaves closures out when a county here doesn't publish them", () => {
    show({ ...hood, area: { ...hood.area, closures_12m: null } });
    expect(screen.queryByText("Closures in the last 12 months:")).not.toBeInTheDocument();
  });

  it("says when a ZIP counts by address", () => {
    show(zip);
    expect(screen.getByText("Counts places by the city or ZIP in their address.")).toBeInTheDocument();
  });

  it("lists the top rated places", () => {
    show(seattle);
    const top = screen.getByRole("region", { name: "Top rated here" });
    expect(within(top).getAllByRole("link")).toHaveLength(5);
    expect(within(top).getAllByRole("link")[0]).toHaveAttribute("href", "/p/k23xtdxn");
  });

  it("lists the most common violations in the official words, with how often", () => {
    show(seattle);
    const v = screen.getByRole("region", { name: "Most common violations" });
    expect(within(v).getAllByRole("listitem")).toHaveLength(5);
    expect(within(v).getByText(/^Warewashing facilities properly installed/)).toBeInTheDocument();
    expect(within(v).getAllByText(/Cited in 8% of inspections/)).toHaveLength(2);
    expect(within(v).getAllByText(/Critical/).length).toBeGreaterThan(0);
  });

  it("hides empty lists", () => {
    show({ ...seattle, area: { ...seattle.area, top_rated: [], common_violations: [] } });
    expect(screen.queryByRole("region", { name: "Top rated here" })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Most common violations" })).not.toBeInTheDocument();
  });

  it("credits the source", () => {
    show(seattle);
    expect(screen.getByText(seattle.attribution)).toBeInTheDocument();
  });
});
