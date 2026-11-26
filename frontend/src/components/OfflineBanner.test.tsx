import { act, render, screen } from "@testing-library/react";
import { OfflineBanner } from "./OfflineBanner";

function goOnline(online: boolean) {
  Object.defineProperty(window.navigator, "onLine", { configurable: true, get: () => online });
  window.dispatchEvent(new Event(online ? "online" : "offline"));
}

afterEach(() => {
  Reflect.deleteProperty(window.navigator, "onLine");
});

describe("OfflineBanner", () => {
  it("shows nothing while online, but keeps its live region ready", () => {
    render(<OfflineBanner />);
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("says so when the connection drops, and clears when it's back", () => {
    render(<OfflineBanner />);
    act(() => goOnline(false));
    expect(screen.getByRole("status")).toHaveTextContent("You're offline. Showing what's already loaded.");
    act(() => goOnline(true));
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("shows right away on a device that's already offline", () => {
    Object.defineProperty(window.navigator, "onLine", { configurable: true, get: () => false });
    render(<OfflineBanner />);
    expect(screen.getByRole("status")).toHaveTextContent("You're offline.");
  });
});
