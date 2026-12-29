import feedsSample from "@samples/feeds.json";
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { FeedItem } from "@/lib/lists";
import type { Feeds, Tier } from "@/lib/types";
import { ShopWindow } from "./ShopWindow";

const base = (feedsSample as unknown as { data: Feeds }).data.recently_inspected[0]!;
const place = (id: string, name: string, tier: Tier): FeedItem => ({
  ...base,
  id,
  name,
  display_name: name,
  klybite: { ...base.klybite, tier },
});
const places = [place("k1", "Corner Cafe", "A"), place("k2", "Noodle House", "B"), place("k3", "Fish Shack", "C"), place("k4", "Taco Stand", "D")];
const now = Date.UTC(2026, 11, 24);

const caption = () => screen.getByRole("link", { name: /^See why/ });
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

describe("ShopWindow", () => {
  const matchMedia = window.matchMedia;
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    window.matchMedia = matchMedia;
  });

  it("starts on the first place, links to it and says it's a drawing", () => {
    render(<ShopWindow places={places} now={now} />);
    expect(caption()).toHaveTextContent("See why Corner Cafe has an A");
    expect(caption()).toHaveAttribute("href", "/p/k1");
    expect(screen.getByText(/A drawing with real places and ratings/)).toBeInTheDocument();
  });

  it("flips through the places and back to the first", () => {
    render(<ShopWindow places={places} now={now} />);
    wait(4500);
    expect(caption()).toHaveAttribute("href", "/p/k2");
    wait(4500);
    expect(caption()).toHaveAttribute("href", "/p/k3");
    wait(4500);
    expect(caption()).toHaveTextContent("See why Taco Stand has a D");
    wait(4500);
    expect(caption()).toHaveAttribute("href", "/p/k1");
  });

  it("stops with Pause and starts again with Play", () => {
    render(<ShopWindow places={places} now={now} />);
    fireEvent.click(screen.getByRole("button", { name: "Pause" }));
    wait(20000);
    expect(caption()).toHaveAttribute("href", "/p/k1");
    fireEvent.click(screen.getByRole("button", { name: "Play" }));
    wait(4500);
    expect(caption()).toHaveAttribute("href", "/p/k2");
  });

  it("shows the letter someone picks and stays on it", () => {
    render(<ShopWindow places={places} now={now} />);
    const c = screen.getByRole("button", { name: "C, Fish Shack" });
    fireEvent.click(c);
    expect(c).toHaveAttribute("aria-pressed", "true");
    wait(20000);
    expect(caption()).toHaveAttribute("href", "/p/k3");
  });

  it("waits while the caption link has focus, since its place would change", () => {
    render(<ShopWindow places={places} now={now} />);
    fireEvent.focus(caption());
    wait(20000);
    expect(caption()).toHaveAttribute("href", "/p/k1");
    fireEvent.blur(caption());
    wait(4500);
    expect(caption()).toHaveAttribute("href", "/p/k2");
  });

  it("hides the back of the sign from screen readers and the keyboard", () => {
    const { container } = render(<ShopWindow places={places} now={now} />);
    expect(container.querySelectorAll("[inert]")).toHaveLength(1);
  });

  it("stays still with reduced motion, and the letters still work", () => {
    window.matchMedia = (query: string) =>
      ({ ...matchMedia(query), matches: query.includes("reduced-motion") }) as MediaQueryList;
    render(<ShopWindow places={places} now={now} />);
    wait(20000);
    expect(caption()).toHaveAttribute("href", "/p/k1");
    expect(screen.queryByRole("button", { name: "Pause" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "B, Noodle House" }));
    expect(caption()).toHaveAttribute("href", "/p/k2");
  });

  it("has no controls with one place", () => {
    render(<ShopWindow places={places.slice(0, 1)} now={now} />);
    expect(screen.queryAllByRole("button")).toEqual([]);
    expect(caption()).toBeInTheDocument();
  });

  it("hangs a note instead of a rating when there are no places", () => {
    render(<ShopWindow places={[]} now={now} />);
    expect(screen.getByText("Back soon")).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.queryAllByRole("button")).toEqual([]);
  });
});
