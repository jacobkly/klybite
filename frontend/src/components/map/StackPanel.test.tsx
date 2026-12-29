import { render, screen, waitFor, within } from "@testing-library/react";
import storeSample from "@samples/place-store-counter.json";
import type { Pin } from "@/lib/pins";
import type { Place, Tier } from "@/lib/types";
import { StackPanel } from "./MapPanels";
import { resetSummaries } from "./useSummary";

const { client } = vi.hoisted(() => ({ client: { placeSummary: vi.fn() } }));
vi.mock("@/lib/api-client", () => ({ clientApi: client }));

const store = (storeSample as unknown as { data: Place }).data;
const other = { ...store, id: "kother22", display_name: "Corner Cafe", counters: [], counter: null, permits: 1 };
const pin = (id: string, over: Partial<Pin> = {}) =>
  ({ id, lng: -122.3, lat: 47.6, tier: "A" as Tier, type: "restaurant", nativeRank: 1, recentlyClosed: false, ...over }) as Pin;
const counters = store.counters.map((c) => pin(c.id, { tier: c.klybite.tier as Tier }));

beforeEach(() => {
  resetSummaries();
  client.placeSummary.mockReset().mockImplementation(async (id: string) => ({ data: id === other.id ? other : { ...store, id } }));
});

describe("StackPanel", () => {
  it("goes by the store's name when every pin is one of its counters", async () => {
    render(<StackPanel pins={counters} onClose={() => {}} />);
    const panel = await screen.findByRole("region", { name: "H Mart" });
    expect(panel).toHaveTextContent("6 counters");
    const links = within(panel).getAllByRole("link");
    expect(links.map((a) => a.getAttribute("href"))).toEqual(store.counters.map((c) => `/p/${c.id}`));
    // One answer covers them all
    expect(client.placeSummary).toHaveBeenCalledTimes(1);
  });

  it("only lists the counters the filters left on the map", async () => {
    render(<StackPanel pins={counters.slice(0, 2)} onClose={() => {}} />);
    const panel = await screen.findByRole("region", { name: "H Mart" });
    expect(panel).toHaveTextContent("2 counters");
    expect(within(panel).getAllByRole("link")).toHaveLength(2);
  });

  it("gives a store one row when it shares the spot with another place", async () => {
    render(<StackPanel pins={[counters[0]!, pin(other.id), ...counters.slice(1)]} onClose={() => {}} />);
    const panel = await screen.findByRole("region", { name: "7 places at this spot" });
    await waitFor(() => expect(panel.querySelectorAll("li:not(details li)")).toHaveLength(2));
    expect(panel.querySelectorAll("details")).toHaveLength(1);
    expect(panel).toHaveTextContent("Corner Cafe");
  });

  it("still calls them counters when the filters only leave the kitchens", async () => {
    render(<StackPanel pins={[...counters.slice(0, 2), pin(other.id)]} onClose={() => {}} />);
    expect(await screen.findByText(/^2 counters/)).toBeInTheDocument();
  });
});
