import { act, render, screen } from "@testing-library/react";
import { HomeSwitch } from "./HomeSwitch";

vi.mock("./DesktopMap", () => ({ DesktopMap: () => <p>live map</p> }));

/** A media query the test can flip, like resizing the window across 64rem. */
function fakeMedia(initial: boolean) {
  const listeners = new Set<() => void>();
  const query = {
    matches: initial,
    addEventListener: (_: string, fn: () => void) => listeners.add(fn),
    removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
  };
  const spy = vi.spyOn(window, "matchMedia").mockImplementation((q) => {
    expect(q).toBe("(min-width: 64rem)");
    return query as unknown as MediaQueryList;
  });
  return {
    spy,
    set(matches: boolean) {
      query.matches = matches;
      act(() => listeners.forEach((fn) => fn()));
    },
  };
}

afterEach(() => vi.restoreAllMocks());

describe("HomeSwitch", () => {
  it("shows the phone and tablet home below desktop width", () => {
    fakeMedia(false);
    render(<HomeSwitch>phone home</HomeSwitch>);
    expect(screen.getByText("phone home")).toBeInTheDocument();
    expect(screen.queryByText("live map")).not.toBeInTheDocument();
  });

  it("swaps in the live map on a desktop", () => {
    fakeMedia(true);
    render(<HomeSwitch>phone home</HomeSwitch>);
    expect(screen.getByText("live map")).toBeInTheDocument();
    expect(screen.queryByText("phone home")).not.toBeInTheDocument();
  });

  it("follows the window across the breakpoint", () => {
    const media = fakeMedia(false);
    render(<HomeSwitch>phone home</HomeSwitch>);
    media.set(true);
    expect(screen.getByText("live map")).toBeInTheDocument();
    media.set(false);
    expect(screen.getByText("phone home")).toBeInTheDocument();
  });
});
