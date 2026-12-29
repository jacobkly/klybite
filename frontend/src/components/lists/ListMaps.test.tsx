import { render, screen, waitFor } from "@testing-library/react";
import { useEffect, useState } from "react";
import { createApi } from "@/lib/api";
import { loadDiscover } from "@/lib/discover";
import { loadArea, loadChain, loadFeeds } from "@/lib/lists";
import { sampleTransport } from "@/lib/samples-fs";
import { permitsOf } from "@/lib/stores";
import { DESKTOP, TABLET } from "@/lib/use-media";
import type { ListMapData } from "../map/LiveListMap";
import { resetSummaries, useSummary } from "../map/useSummary";
import { AreaView } from "./AreaView";
import { ChainView } from "./ChainView";
import { DiscoverView } from "./DiscoverView";
import { FeedView } from "./FeedView";

const { client } = vi.hoisted(() => ({
  client: { chainPlaces: vi.fn(), areaBoundary: vi.fn(), pins: vi.fn(), placeSummary: vi.fn() },
}));
vi.mock("@/lib/api-client", () => ({ clientApi: client }));

// The real map needs WebGL. This one loads its places and shows what it got.
vi.mock("../map/LiveListMap", () => ({
  LiveListMap: ({ label, load }: { label: string; load: () => Promise<ListMapData> }) => {
    const [data, setData] = useState<ListMapData | null>(null);
    useEffect(() => void load().then(setData), [load]);
    return (
      <div role="region" aria-label={label} data-outline={data?.outline ? "yes" : "no"}>
        {data?.pins.map((p) => <i key={p.id} data-testid="pin" data-id={p.id} data-closed={p.recentlyClosed} />)}
      </div>
    );
  },
}));

const api = createApi(sampleTransport);
const NOW = new Date("2026-11-25T12:00:00Z");

/** Screens that match these media queries. */
function screenIs(...matching: string[]) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: matching.includes(query),
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}
const phone = () => screenIs();
const tablet = () => screenIs(TABLET);
const desktop = () => screenIs(TABLET, DESKTOP);

beforeEach(() => {
  resetSummaries();
  client.chainPlaces.mockReset().mockImplementation(api.chainPlaces);
  client.areaBoundary.mockReset().mockImplementation(api.areaBoundary);
  client.pins.mockReset().mockImplementation(api.pins);
  client.placeSummary.mockReset();
});
afterEach(() => vi.unstubAllGlobals());

const pinIds = async () => (await screen.findAllByTestId("pin", undefined, { timeout: 5000 })).map((el) => el.dataset.id);

describe("the map beside a chain", () => {
  const show = async () => {
    const query = { sort: "best", page: 1, county: null } as const;
    const bundle = (await loadChain(api, "safeway", query))!;
    render(<ChainView bundle={bundle} query={query} now={NOW} />);
    return bundle;
  };

  it("has every location it can place, not one page of the list", async () => {
    desktop();
    const { places } = await show();
    const ids = await pinIds();
    expect(screen.getByRole("region", { name: "Map of Safeway locations" })).toBeInTheDocument();
    expect(client.chainPlaces).toHaveBeenCalledWith("safeway", { jurisdiction: "us-wa-king", limit: 500 });
    // A pin for each counter, so a store is the same ring here as on the big map
    expect(ids).toEqual(places!.filter((p) => p.location).flatMap((p) => permitsOf(p).map((c) => c.id)));
  });

  it("is on tablets too", async () => {
    tablet();
    await show();
    expect(await pinIds()).not.toHaveLength(0);
  });

  it("is never loaded on phones", async () => {
    phone();
    await show();
    expect(screen.queryByRole("region", { name: /^Map of/ })).not.toBeInTheDocument();
    expect(client.chainPlaces).not.toHaveBeenCalled();
  });

  it("opens a location's card without another request", async () => {
    desktop();
    await show();
    const [id] = await pinIds();
    function Card() {
      return <p>{useSummary(id!).state}</p>;
    }
    render(<Card />);
    expect(screen.getByText("ok")).toBeInTheDocument();
    expect(client.placeSummary).not.toHaveBeenCalled();
  });
});

describe("the map beside an area", () => {
  const show = async (change?: object) => {
    const bundle = (await loadArea(api, "zip", "98101"))!;
    render(<AreaView bundle={{ ...bundle, area: { ...bundle.area, ...change } }} now={NOW} />);
  };

  it("draws the outline and only the places inside it", async () => {
    desktop();
    await show();
    const ids = await pinIds();
    expect(screen.getByRole("region", { name: "Map of ZIP 98101" })).toHaveAttribute("data-outline", "yes");
    // Downtown has hundreds of places. Every county together has over 11,000.
    expect(ids.length).toBeGreaterThan(100);
    expect(ids.length).toBeLessThan((await api.pins()).rows.length / 10);
  });

  it("waits for a desktop", async () => {
    tablet();
    await show();
    expect(screen.queryByRole("region", { name: /^Map of/ })).not.toBeInTheDocument();
    expect(client.pins).not.toHaveBeenCalled();
  });

  it("is left out when the area has no outline", async () => {
    desktop();
    await show({ has_boundary: false });
    expect(screen.getByRole("article")).not.toHaveAttribute("data-map");
    expect(client.areaBoundary).not.toHaveBeenCalled();
  });
});

describe("the map beside the feeds", () => {
  it("shows the same places as the rows on Discover", async () => {
    desktop();
    render(<DiscoverView bundle={await loadDiscover(api)} now={NOW} />);
    const ids = await pinIds();
    expect(screen.getByRole("region", { name: "Map of the places in these lists" })).toBeInTheDocument();
    const rows = screen.getAllByRole("link").map((a) => a.getAttribute("href"));
    for (const id of ids) expect(rows).toContain(`/p/${id}`);
  });

  it("marks closures on the closures feed", async () => {
    desktop();
    render(<FeedView bundle={await loadFeeds(api)} slug="recent-closures" now={NOW} />);
    const pins = await screen.findAllByTestId("pin");
    for (const pin of pins) expect(pin.dataset.closed).toBe("true");
  });

  it("is left out when there's nothing to put on it", async () => {
    desktop();
    const bundle = await loadFeeds(api);
    const feeds = { ...bundle.feeds, recent_closures: [] };
    render(<FeedView bundle={{ ...bundle, feeds }} slug="recent-closures" now={NOW} />);
    await waitFor(() => expect(screen.getByText("Nothing here right now.")).toBeInTheDocument());
    expect(screen.getByRole("article")).not.toHaveAttribute("data-map");
  });
});
