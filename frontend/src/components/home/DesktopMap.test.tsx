import { render, screen } from "@testing-library/react";
import jurisdictionsSample from "@samples/jurisdictions.json";
import { STALE_BANNER } from "@/lib/copy";
import type { JurisdictionList } from "@/lib/types";
import { DesktopMap } from "./DesktopMap";

const jurisdictions = vi.fn();
vi.mock("@/lib/api-client", () => ({ clientApi: { jurisdictions: () => jurisdictions() } }));

// The real map needs WebGL. This one shows what it was handed.
vi.mock("@/components/map/MapView", () => ({
  MapView: (props: object) => <pre data-testid="map">{JSON.stringify(props)}</pre>,
}));

const sample = jurisdictionsSample as unknown as JurisdictionList;

function staleSample(): JurisdictionList {
  return {
    ...sample,
    data: sample.data.map((j) => ({ ...j, sources: j.sources.map((s) => ({ ...s, stale: true })) })),
  };
}

async function mapProps() {
  return JSON.parse((await screen.findByTestId("map")).textContent ?? "{}") as Record<string, unknown>;
}

beforeEach(() => {
  jurisdictions.mockReset().mockResolvedValue(sample);
  window.history.replaceState(null, "", "/");
});

describe("DesktopMap", () => {
  it("is the home page, with the site header and a heading for screen readers", async () => {
    render(<DesktopMap />);
    expect(screen.getByRole("link", { name: "Klybite" })).toHaveAttribute("href", "/");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Check a place before you eat");
    await screen.findByTestId("map");
  });

  it("opens the map from the URL, so a shared link or a reload lands in the same place", async () => {
    window.history.replaceState(null, "", "/?p=k7gvt5uz&tier=A&filters=open&q=pho");
    render(<DesktopMap />);
    const props = await mapProps();
    expect(props.initialId).toBe("k7gvt5uz");
    expect(props.initialFilters).toMatchObject({ tier: ["A"] });
    expect(props.openFilters).toBe(true);
    expect(props.initialQuery).toBe("pho");
  });

  it("hands the map King County's own rating names once they load", async () => {
    render(<DesktopMap />);
    await screen.findByText(/"1":"Excellent"/);
    expect(jurisdictions).toHaveBeenCalledTimes(1);
    // And when the data last changed, for the credit under search results
    expect((await mapProps()).updated).toEqual(expect.any(String));
  });

  it("says so when the data is out of date", async () => {
    jurisdictions.mockResolvedValue(staleSample());
    render(<DesktopMap />);
    expect(await screen.findByRole("status")).toHaveTextContent(STALE_BANNER);
  });

  it("still shows the map when the jurisdiction can't load", async () => {
    jurisdictions.mockRejectedValue(new Error("down"));
    render(<DesktopMap />);
    const props = await mapProps();
    expect(props.officialLabels).toEqual({});
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });
});
