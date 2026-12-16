import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Pin } from "@/lib/pins";
import { PEEK } from "@/lib/sheet";
import { PlaceSheet } from "./PlaceSheet";
import { resetSummaries } from "./useSummary";

const router = { push: vi.fn(), prefetch: vi.fn() };
vi.mock("next/navigation", () => ({ useRouter: () => router }));

// The browser client reads the same sample files the mock route serves.
vi.mock("@/lib/api-client", async () => {
  const { createApi } = await import("@/lib/api");
  const { sampleTransport } = await import("@/lib/samples-fs");
  return { clientApi: createApi(sampleTransport) };
});

const NOW = new Date("2026-11-25T12:00:00Z");
const H = 800;
const clock = { t: 0, step: 400 };

function pin(id: string, over: Partial<Pin> = {}): Pin {
  return {
    id,
    lng: -122.3167,
    lat: 47.6001,
    tier: "A",
    nativeRank: null,
    type: "restaurant",
    recentlyClosed: false,
    ...over,
  };
}

function sheet() {
  return screen.getByRole("region", { name: "Selected place" });
}

// jsdom has no layout. Give the sheet the height of a phone map.
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
    configurable: true,
    get() {
      return H;
    },
  });
});

beforeEach(() => {
  resetSummaries();
  router.push.mockReset();
  router.prefetch.mockReset();
  // The clock only moves when a drag step happens. Slow by default, so a drag
  // never counts as a flick unless a test says so.
  clock.t = 0;
  clock.step = 400;
  vi.spyOn(performance, "now").mockImplementation(() => clock.t);
});

afterEach(() => vi.restoreAllMocks());

/** Drags the sheet by `dy` px, in a few steps. */
function drag(el: HTMLElement, dy: number) {
  const startY = 400;
  fireEvent.pointerDown(el, { pointerId: 1, clientY: startY, button: 0 });
  for (const f of [0.25, 0.5, 0.75, 1]) {
    clock.t += clock.step;
    fireEvent.pointerMove(el, { pointerId: 1, clientY: startY + dy * f });
  }
  clock.t += clock.step;
  fireEvent.pointerUp(el, { pointerId: 1, clientY: startY + dy });
}

describe("PlaceSheet", () => {
  it("opens at 70% with the name, both ratings and Directions", async () => {
    render(<PlaceSheet pin={pin("k7gvt5uz")} onClose={() => {}} now={NOW} />);
    expect(sheet()).toHaveAttribute("data-stop", "half");
    expect(await screen.findByRole("heading", { name: "Tan Dinh Deli" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Directions" })).toHaveAttribute(
      "href",
      expect.stringContaining("google.com/maps"),
    );
    expect(screen.getByRole("link", { name: /See full details/ })).toHaveAttribute("href", "/p/k7gvt5uz");
    // The health department's own result sits next to Klybite's.
    expect(screen.getAllByText(/King County/).length).toBeGreaterThan(0);
    expect(screen.getByText(/Last inspected/)).toBeInTheDocument();
  });

  it("says how the places around it rate, below Directions", async () => {
    render(<PlaceSheet pin={pin("k7gvt5uz")} onClose={() => {}} now={NOW} />);
    const around = await screen.findByRole("region", { name: "Around this place" });
    expect(around).toHaveTextContent(/places within 0\.3 mi/);
    const directions = screen.getByRole("link", { name: "Directions" });
    expect(directions.compareDocumentPosition(around)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it("gets the full page ready while the sheet is open", () => {
    render(<PlaceSheet pin={pin("k7gvt5uz")} onClose={() => {}} now={NOW} />);
    expect(router.prefetch).toHaveBeenCalledWith("/p/k7gvt5uz");
  });

  it("shows no Directions for a place we couldn't map", async () => {
    render(<PlaceSheet pin={pin("klxpruaw")} onClose={() => {}} now={NOW} />);
    await screen.findByRole("heading", { level: 2 });
    expect(screen.queryByRole("link", { name: "Directions" })).not.toBeInTheDocument();
  });

  it("says so when the place can't be loaded, and keeps the link to the place page", async () => {
    render(<PlaceSheet pin={pin("notaplace", { tier: "B" })} onClose={() => {}} now={NOW} />);
    expect(await screen.findByText(/aren't available/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /See full details/ })).toHaveAttribute("href", "/p/notaplace");
  });

  it("opens the full place page when dragged up", async () => {
    render(<PlaceSheet pin={pin("k7gvt5uz")} onClose={() => {}} now={NOW} />);
    drag(sheet(), -230);
    expect(sheet()).toHaveAttribute("data-stop", "full");
    expect(router.push).toHaveBeenCalledWith("/p/k7gvt5uz");
  });

  it("tucks down to a peek, then closes", async () => {
    const onClose = vi.fn();
    render(<PlaceSheet pin={pin("k7gvt5uz")} onClose={onClose} now={NOW} />);
    const top = H * 0.3;
    drag(sheet(), H - PEEK - top);
    expect(sheet()).toHaveAttribute("data-stop", "peek");
    expect(onClose).not.toHaveBeenCalled();
    drag(sheet(), PEEK);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it("moves one stop on a quick flick", () => {
    clock.step = 10;
    render(<PlaceSheet pin={pin("k7gvt5uz")} onClose={() => {}} now={NOW} />);
    // A short flick down from 70% tucks it away instead of snapping back.
    drag(sheet(), 60);
    expect(sheet()).toHaveAttribute("data-stop", "peek");
  });

  it("follows the finger while dragging", () => {
    render(<PlaceSheet pin={pin("k7gvt5uz")} onClose={() => {}} now={NOW} />);
    const el = sheet();
    fireEvent.pointerDown(el, { pointerId: 1, clientY: 400, button: 0 });
    fireEvent.pointerMove(el, { pointerId: 1, clientY: 450 });
    expect(el.style.transform).toBe(`translateY(${H * 0.3 + 50}px)`);
    fireEvent.pointerUp(el, { pointerId: 1, clientY: 450 });
    expect(el.style.transform).toBe("");
  });

  it("keeps following a quick mouse drag that leaves the sheet", () => {
    render(<PlaceSheet pin={pin("k7gvt5uz")} onClose={() => {}} now={NOW} />);
    const outside = document.body;
    fireEvent.pointerDown(sheet(), { pointerId: 1, clientY: 400, button: 0 });
    clock.t += clock.step;
    fireEvent.pointerMove(outside, { pointerId: 1, clientY: 150 });
    clock.t += clock.step;
    fireEvent.pointerUp(outside, { pointerId: 1, clientY: 150 });
    expect(sheet()).toHaveAttribute("data-stop", "full");
    // The click that ends the drag lands on whatever is under the pointer. It mustn't do anything there.
    const tapped = vi.fn();
    outside.addEventListener("click", tapped);
    fireEvent.click(outside);
    outside.removeEventListener("click", tapped);
    expect(tapped).not.toHaveBeenCalled();
  });

  it("doesn't let a link be picked up, so a drag from Directions still moves the sheet", async () => {
    render(<PlaceSheet pin={pin("k7gvt5uz")} onClose={() => {}} now={NOW} />);
    const link = await screen.findByRole("link", { name: "Directions" });
    expect(fireEvent.dragStart(link)).toBe(false);
  });

  it("ignores other fingers", () => {
    render(<PlaceSheet pin={pin("k7gvt5uz")} onClose={() => {}} now={NOW} />);
    fireEvent.pointerDown(sheet(), { pointerId: 1, clientY: 400, button: 0 });
    fireEvent.pointerMove(document.body, { pointerId: 2, clientY: 100 });
    expect(sheet().style.transform).toBe("");
  });

  it("treats a tiny wobble as a tap, not a drag", async () => {
    render(<PlaceSheet pin={pin("k7gvt5uz")} onClose={() => {}} now={NOW} />);
    drag(sheet(), 3);
    expect(sheet()).toHaveAttribute("data-stop", "half");
  });

  it("doesn't follow a link at the end of a drag", async () => {
    render(<PlaceSheet pin={pin("k7gvt5uz")} onClose={() => {}} now={NOW} />);
    const details = await screen.findByRole("link", { name: /See full details/ });
    const followed = vi.fn((e: Event) => e.preventDefault());
    window.addEventListener("click", followed);
    drag(details, 40);
    fireEvent.click(details);
    window.removeEventListener("click", followed);
    expect(followed).not.toHaveBeenCalled();
  });

  it("works from the keyboard: the handle tucks it down and back up, the close button closes", async () => {
    const onClose = vi.fn();
    const user = userEvent.setup();
    render(<PlaceSheet pin={pin("k7gvt5uz")} onClose={onClose} now={NOW} />);
    await user.click(screen.getByRole("button", { name: "Show less" }));
    expect(sheet()).toHaveAttribute("data-stop", "peek");
    await user.click(screen.getByRole("button", { name: "Show more" }));
    expect(sheet()).toHaveAttribute("data-stop", "half");
    await user.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it("closes right away when the sheet finishes sliding out", () => {
    const onClose = vi.fn();
    render(<PlaceSheet pin={pin("k7gvt5uz")} onClose={onClose} now={NOW} />);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    act(() => {
      fireEvent.transitionEnd(sheet(), { propertyName: "transform" });
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
