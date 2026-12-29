import feedsSample from "@samples/feeds.json";
import jurisdictionsSample from "@samples/jurisdictions.json";
import pinsSample from "@samples/pins.json";
import { render, screen, within } from "@testing-library/react";
import HomePage from "./page";

const api = vi.hoisted(() => ({
  jurisdictions: vi.fn(),
  feeds: vi.fn(),
  pins: vi.fn(),
  placeSummary: vi.fn(),
}));
vi.mock("@/lib/api-server", () => ({ api }));

const links = (el: HTMLElement) =>
  within(el)
    .getAllByRole("link")
    .map((a) => [a.textContent, a.getAttribute("href")]);

/** What has to be there whether or not the API answers. */
function hasTheBasics() {
  expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Check a place before you eat");

  // A plain form, so search works without JavaScript
  const form = screen.getByRole("search");
  expect(form).toHaveAttribute("action", "/map");
  expect(form).toHaveAttribute("method", "get");
  expect(within(form).getByRole("searchbox", { name: "Search for a place" })).toHaveAttribute("name", "q");
  expect(within(form).getByRole("button", { name: "Search" })).toHaveAttribute("type", "submit");

  expect(screen.getByRole("link", { name: "Open the map" })).toHaveAttribute("href", "/map");
  expect(screen.getByRole("link", { name: "© OpenStreetMap" })).toHaveAttribute(
    "href",
    "https://www.openstreetmap.org/copyright",
  );
  expect(links(screen.getByRole("navigation", { name: "Explore" }))).toEqual([
    ["Biggest improvements", "/discover/biggest-improvements"],
    ["Restaurants", "/map?type=restaurant"],
    ["Bakeries", "/map?type=bakery"],
    ["Markets", "/map?type=grocery&type=market"],
  ]);
}

describe("home page", () => {
  beforeEach(async () => {
    api.jurisdictions.mockResolvedValue(jurisdictionsSample);
    api.feeds.mockResolvedValue(feedsSample);
    // Only looked up for a letter the lists have no place for
    api.placeSummary.mockRejectedValue(new Error("not in this test"));
    api.pins.mockResolvedValue((pinsSample as { data?: unknown }).data ?? pinsSample);
    render(await HomePage());
  });

  it("has search, the map and the lists", hasTheBasics);

  it("lists what was just inspected, with a way to the rest", () => {
    const list = screen.getByRole("region", { name: "Just inspected" });
    // A store counts once, with its counters inside
    expect(list.querySelectorAll("li:not(details li)")).toHaveLength(6);
    expect(within(list).getByRole("link", { name: "See all recently inspected" })).toHaveAttribute(
      "href",
      "/discover/recently-inspected",
    );
  });

  it("lists recent closures with the date each one closed", () => {
    const list = screen.getByRole("region", { name: "Closed recently" });
    const rows = within(list).getAllByRole("listitem");
    expect(rows).toHaveLength(5);
    for (const row of rows) expect(row).toHaveTextContent(/Closed .*\d/);
  });

  it("explains every letter with the cutoffs from the methodology", () => {
    const letters = screen.getByRole("region", { name: /letter/i });
    const text = letters.textContent!;
    for (const words of ["Few problems lately", "Some problems lately", "Many problems lately"]) {
      expect(text).toContain(words);
    }
    expect(text).toContain("Fewer than 2 routine inspections in 2 years");
  });

  it("credits the county data", () => {
    expect(screen.getByRole("region", { name: "Where the data comes from" })).toHaveTextContent("King County");
  });

  it("marks home as the current page in the pill nav", () => {
    const [, pill] = screen.getAllByRole("navigation", { name: "Main" });
    expect(within(pill!).getByRole("link", { name: "Home" })).toHaveAttribute("aria-current", "page");
  });
});

describe("home page with the API down", () => {
  beforeEach(async () => {
    for (const call of Object.values(api)) call.mockRejectedValue(new Error("down"));
    render(await HomePage());
  });

  it("still has search, the map and the lists", hasTheBasics);

  it("hides the parts it has nothing for", () => {
    expect(screen.queryByRole("region", { name: "Just inspected" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Closed recently" })).toBeNull();
    expect(screen.getByText("Back soon")).toBeInTheDocument();
  });

  it("still says what the letters mean", () => {
    expect(screen.getByText("Few problems lately")).toBeInTheDocument();
  });
});
