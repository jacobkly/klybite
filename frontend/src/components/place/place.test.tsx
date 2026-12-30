import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { renderToStaticMarkup } from "react-dom/server";
import page2 from "@samples/place-inspections-page-2.json";
import nearbySample from "@samples/place-tier-a-nearby.json";
import Loading from "@/app/p/[id]/loading";
import { ApiError, createApi } from "@/lib/api";
import { loadPlace, type PlaceBundle } from "@/lib/place-data";
import { sampleTransport } from "@/lib/samples-fs";
import type { InspectionPage, Place, SummaryListEnvelope } from "@/lib/types";
import { History } from "./History";
import { PlaceRow } from "./PlaceRow";
import { PlaceView } from "./PlaceView";
import { ShareButton } from "../actions/ShareButton";

const NOW = new Date("2026-11-25T12:00:00Z");
const api = createApi(sampleTransport);

async function bundle(id: string): Promise<PlaceBundle> {
  const b = await loadPlace(api, id);
  if (!b) throw new Error(`no sample for ${id}`);
  return b;
}

const IDS = {
  a: "k7gvt5uz",
  b: "kkrip2ze",
  c: "kpg2peon",
  d: "k6vmhuwk",
  new: "ken2x35y",
  noLocation: "klxpruaw",
  truck: "kz5ryqnp",
  chain: "kqbj32vq",
  closure: "k53a464x",
  snohomish: "k7wzsphq",
};

describe("PlaceView", () => {
  it.each(Object.entries(IDS))("renders the %s sample", async (_, id) => {
    const b = await bundle(id);
    render(<PlaceView bundle={b} now={NOW} />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(b.place.display_name ?? b.place.name);
    expect(screen.getAllByRole("img", { name: /^Klybite|Not enough|Not rated/ }).length).toBeGreaterThan(0);
    expect(screen.getByRole("heading", { name: "What inspectors found" })).toBeInTheDocument();
    expect(screen.getByText(new RegExp(`^Data from ${b.place.jurisdiction.short_name}`))).toBeInTheDocument();
  });

  it("puts the closure banner above everything else", async () => {
    const { container } = render(<PlaceView bundle={await bundle(IDS.closure)} now={NOW} />);
    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("Closed by the health department on Dec 22, 2026.");
    expect(container.querySelector("article")?.firstElementChild?.firstElementChild).toBe(alert);
  });

  it("shows no closure banner for an open place", async () => {
    render(<PlaceView bundle={await bundle(IDS.a)} now={NOW} />);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("offers the map views on the full page, and drops them when condensed", async () => {
    const b = await bundle(IDS.a);
    const { unmount } = render(<PlaceView bundle={b} now={NOW} />);
    expect(screen.getByRole("navigation", { name: "Place view" })).toBeInTheDocument();
    unmount();

    const { container } = render(<PlaceView bundle={b} now={NOW} condensed />);
    expect(screen.queryByRole("navigation", { name: "Place view" })).not.toBeInTheDocument();
    expect(container.querySelector("article")).toHaveAttribute("data-condensed");
  });

  it("shows the address and type in the header", async () => {
    render(<PlaceView bundle={await bundle(IDS.chain)} now={NOW} />);
    const header = screen.getByRole("heading", { level: 1 }).closest("header")!;
    expect(header).toHaveTextContent("4130 Roosevelt Way NE");
    expect(header).toHaveTextContent("Seattle, WA 98105");
    expect(header).toHaveTextContent("Restaurant");
    expect(header).toHaveTextContent("13 to 50 seats");
  });

  it("says when there's no map location", async () => {
    render(<PlaceView bundle={await bundle(IDS.noLocation)} now={NOW} />);
    expect(screen.getByText("No map location")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Nearby" })).not.toBeInTheDocument();
    // Nothing is near a place with no spot on the map, but its ZIP and city still help
    const more = screen.getByRole("region", { name: "More places" });
    expect(within(more).getAllByRole("link").length).toBeGreaterThan(0);
  });

  it("calls a food truck a mobile food truck", async () => {
    render(<PlaceView bundle={await bundle(IDS.truck)} now={NOW} />);
    expect(screen.getByText("Mobile food truck")).toBeInTheDocument();
  });

  it("has three actions, directions first, and the report link in the footer", async () => {
    const b = await bundle(IDS.a);
    render(<PlaceView bundle={b} now={NOW} />);
    const actions = screen.getByRole("group", { name: "Actions" });
    expect(actions.firstElementChild).toHaveAccessibleName("Directions");
    expect(within(actions).getByRole("link", { name: "Directions" })).toHaveAttribute(
      "href",
      b.place.links.google_maps,
    );
    expect(within(actions).getByRole("button", { name: "Share" })).toBeInTheDocument();
    expect(within(actions).getByRole("link", { name: /Official record/ })).toHaveAttribute(
      "href",
      b.place.links.official,
    );
    expect(actions.children).toHaveLength(3);
    expect(within(actions).queryByText(/Report a problem/)).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Report a problem/ })).toHaveAttribute("href", `/p/${IDS.a}/report`);
  });

  it("has no directions for a place without a location", async () => {
    for (const id of [IDS.noLocation, IDS.truck]) {
      const b = await bundle(id);
      const { unmount } = render(<PlaceView bundle={b} now={NOW} />);
      const actions = screen.getByRole("group", { name: "Actions" });
      expect(within(actions).queryByText("Directions")).not.toBeInTheDocument();
      unmount();
    }
  });

  it("keeps to three parts and a source footer", async () => {
    render(<PlaceView bundle={await bundle(IDS.chain)} now={NOW} />);
    expect(screen.getByRole("region", { name: "Rating" })).toBeInTheDocument();
    const parts = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(parts).toEqual(["What inspectors found", "Nearby", "Where this comes from"]);
  });

  it("sums up the letters nearby, with numbers", async () => {
    render(<PlaceView bundle={await bundle(IDS.chain)} now={NOW} />);
    const nearby = screen.getByRole("region", { name: "Nearby" });
    expect(nearby).toHaveTextContent("45 of the 75 rated places within 0.3 mi have an A.");
    expect(within(nearby).getByText("45")).toBeInTheDocument();
  });

  it("doesn't sum up a spot with too few rated places", async () => {
    const b = await bundle(IDS.chain);
    const place = { ...b.place, local_context: { ...b.place.local_context!, enough_data: false } };
    render(<PlaceView bundle={{ ...b, place }} now={NOW} />);
    const nearby = screen.getByRole("region", { name: "Nearby" });
    expect(nearby).toHaveTextContent("Not enough rated places nearby to compare.");
    expect(nearby).not.toHaveTextContent("have an A");
  });

  it("says how many inspections are on record", async () => {
    const b = await bundle(IDS.a);
    b.place.counts.inspections = 1234;
    b.place.first_inspection_date = "2006-03-01";
    const { unmount } = render(<PlaceView bundle={b} now={NOW} />);
    expect(screen.getByText(/1,234 inspections on record since 2006\./)).toBeInTheDocument();
    unmount();

    b.place.counts.inspections = 0;
    render(<PlaceView bundle={b} now={NOW} />);
    expect(screen.queryByText(/on record since/)).not.toBeInTheDocument();
  });

  it("says which way the red points are going, and only when it's known", async () => {
    const b = await bundle(IDS.chain);
    b.place.trend!.direction = "improving";
    const { unmount } = render(<PlaceView bundle={b} now={NOW} />);
    const overTime = () => screen.getByRole("region", { name: "Rating over time" });
    expect(overTime()).toHaveTextContent("Fewer red points on average than a year ago.");
    unmount();

    b.place.trend!.direction = "not_enough_data";
    render(<PlaceView bundle={b} now={NOW} />);
    expect(overTime()).not.toHaveTextContent("a year ago");
  });

  it("gives one month for a rating that came and went within it", async () => {
    const b = await bundle(IDS.closure);
    b.place.trend!.history = [
      { as_of: "2025-09-04", tier: "A", metric: 0 },
      { as_of: "2026-11-05", tier: "B", metric: 7.5 },
      { as_of: "2026-11-23", tier: "D", metric: 20 },
    ];
    render(<PlaceView bundle={b} now={NOW} />);
    const block = screen.getByRole("region", { name: "Rating over time" });
    const spans = within(block).getAllByRole("listitem").map((li) => li.lastElementChild?.textContent);
    expect(spans).toEqual(["Since Nov 2026", "Nov 2026", "Sep 2025 to Nov 2026"]);
  });

  it("links to the rest of the chain, with its rank", async () => {
    const b = await bundle(IDS.chain);
    const { unmount } = render(<PlaceView bundle={b} now={NOW} />);
    expect(screen.getByRole("link", { name: "All 3 Portage Bay Cafe locations" })).toHaveAttribute(
      "href",
      "/chains/portage-bay-cafe?county=us-wa-king",
    );
    expect(screen.getByText("This one ranks 1 of 3")).toBeInTheDocument();
    unmount();

    const place = { ...b.place, chain: { ...b.place.chain!, rank: null } };
    render(<PlaceView bundle={{ ...b, place }} now={NOW} />);
    expect(screen.queryByText(/This one ranks/)).not.toBeInTheDocument();
  });

  it("links to the ZIP and city pages", async () => {
    const b = await bundle(IDS.chain);
    const { unmount } = render(<PlaceView bundle={b} now={NOW} />);
    expect(screen.getByRole("link", { name: /places in ZIP 98105$/ })).toHaveAttribute("href", "/areas/zip/98105");
    expect(screen.getByRole("link", { name: "All places in Seattle" })).toHaveAttribute("href", "/areas/city/seattle");
    unmount();

    const area = { ...(await api.area("zip", "98101")).data, places: 1 };
    render(<PlaceView bundle={{ ...b, area }} now={NOW} />);
    expect(screen.getByRole("link", { name: "1 place in ZIP 98105" })).toBeInTheDocument();
  });

  it("has one list of the five closest places", async () => {
    const b = await bundle(IDS.a);
    render(<PlaceView bundle={b} now={NOW} />);
    const nearby = screen.getByRole("region", { name: "Nearby" });
    const hrefs = within(nearby)
      .getAllByRole("link")
      .map((a) => a.getAttribute("href"))
      .filter((href) => href?.startsWith("/p/"));
    expect(hrefs).toEqual(b.nearby.map((p) => `/p/${p.id}`));
    expect(hrefs).toHaveLength(5);
  });

  it("shows the source and how fresh it is", async () => {
    const b = await bundle(IDS.a);
    render(<PlaceView bundle={b} now={NOW} />);
    expect(screen.getByText("Data from King County, updated Dec 28, 2026")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /data\.kingcounty\.gov/ })).toHaveAttribute("href", b.place.source.url);
  });

  it("says when the county dropped the place, and takes away the map and directions", async () => {
    const b = await bundle(IDS.a);
    const { unmount } = render(<PlaceView bundle={b} now={NOW} />);
    expect(screen.getByRole("link", { name: /Directions/ })).toBeInTheDocument();
    expect(screen.queryByText("King County no longer lists this place.")).not.toBeInTheDocument();
    unmount();

    b.place.status = "unknown";
    render(<PlaceView bundle={b} now={NOW} />);
    expect(screen.getByRole("status")).toHaveTextContent("King County no longer lists this place.");
    expect(screen.queryByRole("link", { name: /Directions/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Place view" })).not.toBeInTheDocument();
    // Its record is still the point of the page
    expect(screen.getByRole("heading", { name: "What inspectors found" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Official record/ })).toBeInTheDocument();
  });

  it("says when the county only posts its latest inspections", async () => {
    const b = await bundle(IDS.new);
    const { unmount } = render(<PlaceView bundle={b} now={NOW} />);
    expect(screen.queryByText("King County only posts recent inspections.")).not.toBeInTheDocument();
    expect(screen.getByText(/On King County's records since/)).toBeInTheDocument();
    unmount();

    b.place.source.short_history = true;
    render(<PlaceView bundle={b} now={NOW} />);
    expect(screen.getByRole("note")).toHaveTextContent("King County only posts recent inspections.");
    expect(screen.getByText(/we need two routine ones for a letter/)).toBeInTheDocument();
    // The first one we have isn't the first one they had
    expect(screen.queryByText(/On King County's records since/)).not.toBeInTheDocument();
  });

  it("shows a calm stale banner when the source is behind", async () => {
    const b = await bundle(IDS.a);
    b.place.source.stale = true;
    render(<PlaceView bundle={b} now={NOW} />);
    expect(screen.getByRole("status")).toHaveTextContent("King County hasn't updated lately.");
  });
});

describe("a counter of a store", () => {
  it("says which counter it is, and links the others with itself first", async () => {
    const b = await bundle("kb2cagoj");
    render(<PlaceView bundle={b} now={NOW} />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("H Mart");
    const section = screen.getByRole("region", { name: "6 counters here" });
    const links = within(section).getAllByRole("link");
    expect(links).toHaveLength(6);
    expect(links[0]).toHaveAttribute("href", `/p/${b.place.id}`);
    expect(links[0]).toHaveAttribute("aria-current", "page");
    expect(section.querySelector("details")).toBeNull();
  });

  it("says its type once when the counter has the same name", async () => {
    const b = await bundle("kb2cagoj");
    const place: Place = { ...b.place, counter: "Grocery", type: "grocery", seating: null };
    render(<PlaceView bundle={{ ...b, place }} now={NOW} />);
    const header = screen.getByRole("heading", { level: 1 }).closest("header")!;
    expect(within(header).getAllByText("Grocery")).toHaveLength(1);
  });

  it("tucks the rest away past eight", async () => {
    const b = await bundle("kb2cagoj");
    const extra = Array.from({ length: 5 }, (_, i) => ({ ...b.place.counters[1]!, id: `kextra${i}` }));
    const place = { ...b.place, counters: [...b.place.counters, ...extra], permits: 11 };
    render(<PlaceView bundle={{ ...b, place }} now={NOW} />);
    const section = screen.getByRole("region", { name: "11 counters here" });
    expect(section.querySelectorAll("li")).toHaveLength(11);
    expect(section.querySelectorAll("details li")).toHaveLength(3);
  });

  it("leaves the section out for a place with one permit", async () => {
    render(<PlaceView bundle={await bundle(IDS.a)} now={NOW} />);
    expect(screen.queryByRole("region", { name: /(counters|kitchens) here/ })).not.toBeInTheDocument();
  });
});

describe("the loading shapes", () => {
  it("step aside for the real page when scripts are off", () => {
    const html = renderToStaticMarkup(<Loading />);
    expect(html).toMatch(/<noscript><style>[^<]*\[data-loading-page\] \{ display: none \}/);
    expect(html).toContain('<div data-loading-page="true">');
  });
});

describe("a county with no rating of its own", () => {
  it("names the county throughout and never mentions King County", async () => {
    const b = await bundle(IDS.snohomish);
    const { container } = render(<PlaceView bundle={b} now={NOW} />);
    expect(screen.getByText("Snohomish County doesn't publish its own rating for this place.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Official record/ })).toHaveAttribute("href", b.place.links.official);
    expect(container.textContent).not.toMatch(/King County/);
    expect(container.textContent).not.toMatch(/Officially|Official rating/);
  });

  it("shows points and violations without a result it was never given", async () => {
    const b = await bundle(IDS.snohomish);
    render(<History placeId={IDS.snohomish} county="Snohomish County" initial={b.inspections} />);
    const first = screen.getAllByRole("listitem")[0]!;
    expect(first).toHaveTextContent("23 points");
    expect(first).toHaveTextContent("20 red");
    expect(first).not.toHaveTextContent(/satisfactory|unknown/i);
  });
});

describe("History", () => {
  it("shows a score out of 100 where a higher one is better", async () => {
    const b = await bundle(IDS.closure);
    const scored = b.inspections.data.find((x) => x.score)!;
    const kitsap = { ...scored, score: 93.75, score_direction: "higher_better" as const, red_points: 25, blue_points: 0 };
    const initial = { ...b.inspections, data: [kitsap], next_cursor: null };
    render(<History placeId={IDS.closure} county="Kitsap County" initial={initial} />);
    expect(screen.getByText("93.75 out of 100")).toBeInTheDocument();
    expect(screen.queryByText(/25 red/)).toBeNull();
  });

  it("shows the official result, points and each violation as published", async () => {
    const b = await bundle(IDS.a);
    render(<History placeId={IDS.a} county="King County" initial={b.inspections} />);
    const first = screen.getAllByRole("listitem")[0]!;
    expect(first).toHaveTextContent("Nov 18, 2026");
    expect(first).toHaveTextContent("Routine inspection");
    expect(first).toHaveTextContent("Unsatisfactory");
    expect(first).toHaveTextContent("18 points");
    expect(first).toHaveTextContent("5 red");
    expect(first).toHaveTextContent("13 blue");
    expect(first).toHaveTextContent("Critical · 5 points · Code 2200");
    expect(first).toHaveTextContent("Accurate thermometer provided and used to evaluate temperature of TCS foods");
    // Nothing is promised when there is no approved explanation
    expect(within(first).queryByText(/on the way/)).not.toBeInTheDocument();
  });

  it("opens the newest inspection and keeps older ones folded", async () => {
    const b = await bundle(IDS.a);
    const { container } = render(<History placeId={IDS.a} county="King County" initial={b.inspections} />);
    const details = container.querySelectorAll("details");
    expect(details[0]).toHaveAttribute("open");
    expect(details[1]).not.toHaveAttribute("open");
  });

  it("lists critical violations first and can't open a clean visit", async () => {
    const b = await bundle(IDS.a);
    const [first] = b.inspections.data;
    const [v] = first!.violations;
    const mixed = {
      ...first!,
      violations: [
        { ...v!, code: "1", severity: "minor" as const },
        { ...v!, code: "2", severity: "critical" as const },
      ],
    };
    const clean = { ...first!, id: "clean", violations: [] };
    const initial = { ...b.inspections, data: [mixed, clean], next_cursor: null };
    const { container } = render(<History placeId={IDS.a} county="King County" initial={initial} />);
    const [one, two] = rows();
    expect(one!.textContent!.indexOf("Code 2")).toBeLessThan(one!.textContent!.indexOf("Code 1"));
    expect(two).toHaveTextContent("No violations recorded.");
    expect(container.querySelectorAll("details")).toHaveLength(1);
  });

  const older = () => screen.getByRole("button", { name: "Show older inspections" });
  const rows = () => screen.getAllByRole("listitem", { name: /inspection|visit/i });

  it("starts with five, then shows the rest it has without asking the API", async () => {
    const b = await bundle(IDS.a);
    const load = vi.fn(async () => b.inspections);
    render(<History placeId={IDS.a} county="King County" initial={b.inspections} load={load} />);
    expect(rows()).toHaveLength(5);
    await userEvent.click(older());
    expect(rows()).toHaveLength(20);
    expect(load).not.toHaveBeenCalled();
  });

  it("has no button when everything already shows", async () => {
    const b = await bundle(IDS.a);
    const few = { ...b.inspections, data: b.inspections.data.slice(0, 5), next_cursor: null };
    render(<History placeId={IDS.a} county="King County" initial={few} />);
    expect(rows()).toHaveLength(5);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("loads older inspections and stops when there are no more", async () => {
    const b = await bundle(IDS.a);
    const load = vi.fn(async () => ({ ...(page2 as unknown as InspectionPage), next_cursor: null }));
    render(<History placeId={IDS.a} county="King County" initial={b.inspections} load={load} />);
    await userEvent.click(older());
    await userEvent.click(older());
    expect(load).toHaveBeenCalledWith(b.inspections.next_cursor);
    await waitFor(() => expect(rows()).toHaveLength(40));
    expect(screen.queryByRole("button", { name: "Show older inspections" })).not.toBeInTheDocument();
  });

  it("says what King County called the visit", async () => {
    const b = await bundle(IDS.a);
    render(<History placeId={IDS.a} county="King County" initial={b.inspections} />);
    expect(rows()[0]).toHaveTextContent(`King County lists this as ${b.inspections.data[0]!.native_type}.`);
  });

  it("says why it couldn't load more, and keeps the button", async () => {
    const b = await bundle(IDS.a);
    const load = vi
      .fn<(cursor: string) => Promise<InspectionPage>>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockRejectedValueOnce(new ApiError({ type: "about:blank", title: "Too Many Requests", status: 429 }));
    render(<History placeId={IDS.a} county="King County" initial={b.inspections} load={load} />);
    const more = older();
    await userEvent.click(more);
    await userEvent.click(more);
    expect(await screen.findByText("Couldn't load more. Try again.")).toBeInTheDocument();
    await userEvent.click(more);
    expect(await screen.findByText("Klybite is busy right now. Try again in a minute.")).toBeInTheDocument();
    expect(screen.queryByText("Couldn't load more. Try again.")).not.toBeInTheDocument();
  });

  it("ignores rows it already has", async () => {
    const b = await bundle(IDS.a);
    const load = vi.fn(async () => b.inspections);
    render(<History placeId={IDS.a} county="King County" initial={b.inspections} load={load} />);
    await userEvent.click(older());
    await userEvent.click(older());
    expect(load).toHaveBeenCalledOnce();
    expect(rows()).toHaveLength(20);
    expect(screen.queryByRole("button", { name: "Show older inspections" })).not.toBeInTheDocument();
  });

  it("marks a closure in the history", async () => {
    const b = await bundle(IDS.closure);
    render(<History placeId={IDS.closure} county="King County" initial={b.inspections} />);
    expect(screen.getAllByRole("listitem", { name: /inspection|visit/i })[0]).toHaveTextContent("Closed");
  });

  it("shows an approved plain explanation under the official text", async () => {
    const b = await bundle(IDS.a);
    const [first, ...rest] = b.inspections.data;
    const approved = {
      ...first!,
      violations: first!.violations.map((v) => ({
        ...v,
        plain: { title: "Thermometer", explanation: "Staff need a working thermometer to check food." },
      })),
    };
    render(<History placeId={IDS.a} county="King County" initial={{ ...b.inspections, data: [approved, ...rest] }} />);
    const item = screen.getAllByRole("listitem")[0]!;
    expect(item).toHaveTextContent("Thermometer");
    expect(item).toHaveTextContent("Staff need a working thermometer to check food.");
  });

  it("says so when there are no inspections", () => {
    render(<History placeId="x" county="King County" initial={{ data: [], next_cursor: null } as unknown as InspectionPage} />);
    expect(screen.getByText("No inspections on record.")).toBeInTheDocument();
  });
});

describe("ShareButton", () => {
  it("copies the share link when there's no share sheet", async () => {
    const user = userEvent.setup();
    render(<ShareButton url="http://localhost:3001/r/k7gvt5uz" title="Tan Dinh Deli" />);
    await user.click(screen.getByRole("button", { name: "Share" }));
    expect(await navigator.clipboard.readText()).toBe("http://localhost:3001/r/k7gvt5uz");
    expect(screen.getByText("Link copied")).toBeInTheDocument();
  });

  it("uses the share sheet when the device has one", async () => {
    const share = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "share", { value: share, configurable: true });
    try {
      render(<ShareButton url="http://localhost:3001/r/k7gvt5uz" title="Tan Dinh Deli" />);
      await userEvent.click(screen.getByRole("button", { name: "Share" }));
      expect(share).toHaveBeenCalledWith({ url: "http://localhost:3001/r/k7gvt5uz", title: "Tan Dinh Deli" });
      expect(screen.queryByText("Link copied")).not.toBeInTheDocument();
    } finally {
      Reflect.deleteProperty(navigator, "share");
    }
  });
});

describe("PlaceRow", () => {
  const row = (nearbySample as unknown as SummaryListEnvelope).data[0]!;

  it("links to the place and reads as one sentence", () => {
    render(<PlaceRow place={row} />);
    const link = screen.getByRole("link");
    expect(link).toHaveAttribute("href", `/p/${row.id}`);
    expect(link).toHaveAccessibleName(/^La Eterna Primavera\. Klybite A\. Officially Excellent\./);
    expect(link).toHaveAccessibleName(/160 ft away/);
  });

  it("shows the name, official line and distance", () => {
    render(<PlaceRow place={row} />);
    expect(screen.getByText("La Eterna Primavera")).toBeInTheDocument();
    expect(screen.getByText("Officially Excellent")).toBeInTheDocument();
    expect(screen.getByText("160 ft")).toBeInTheDocument();
  });

  it("tags a recent closure", () => {
    render(<PlaceRow place={{ ...row, closed_on: "2026-11-23" }} />);
    expect(screen.getByText("Closed")).toBeInTheDocument();
  });

  it("notes when a place has no map location", () => {
    render(<PlaceRow place={{ ...row, location: null, distance_m: null }} />);
    expect(screen.getByText("No map location")).toBeInTheDocument();
  });

  it("can add the city, for lists that span the county", () => {
    render(<PlaceRow place={{ ...row, address: { line1: "4130 ROOSEVELT WAY NE", city: "Seattle", zip: "98105" } }} withCity />);
    expect(screen.getByText("4130 Roosevelt Way NE, Seattle")).toBeInTheDocument();
  });
});
