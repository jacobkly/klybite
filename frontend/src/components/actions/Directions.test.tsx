import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MAPS_APP_KEY } from "@/lib/directions";
import { Directions } from "./Directions";

const links = {
  google: "https://www.google.com/maps/dir/?api=1&destination=47.6,-122.3",
  apple: "https://maps.apple.com/directions?destination=47.6,-122.3",
};

const UA = {
  iphone: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1",
  android: "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36",
  mac: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36",
};

function onDevice(ua?: string) {
  if (ua) vi.spyOn(navigator, "userAgent", "get").mockReturnValue(ua);
}

// Following a link in jsdom logs a "not implemented" error. Stop it after React has seen the click.
function stopNavigation(e: Event) {
  e.preventDefault();
}

beforeEach(() => {
  localStorage.clear();
  window.addEventListener("click", stopNavigation);
});

afterEach(() => {
  vi.restoreAllMocks();
  window.removeEventListener("click", stopNavigation);
});

describe("Directions", () => {
  it("opens Google Maps in a new tab on a desktop", () => {
    onDevice();
    render(<Directions links={links} />);
    const link = screen.getByRole("link", { name: "Directions" });
    expect(link).toHaveAttribute("href", links.google);
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("goes straight to Google Maps on Android", () => {
    onDevice(UA.android);
    render(<Directions links={links} />);
    const link = screen.getByRole("link", { name: "Directions" });
    expect(link).toHaveAttribute("href", links.google);
    expect(link).not.toHaveAttribute("target");
  });

  it("asks which app on an iPhone and remembers the answer", async () => {
    onDevice(UA.iphone);
    render(<Directions links={links} />);
    await userEvent.click(screen.getByRole("button", { name: "Directions" }));

    const sheet = screen.getByRole("dialog", { name: "Open in" });
    expect(within(sheet).getByRole("link", { name: "Apple Maps" })).toHaveAttribute("href", links.apple);
    expect(within(sheet).getByRole("link", { name: "Google Maps" })).toHaveAttribute("href", links.google);

    await userEvent.click(within(sheet).getByRole("link", { name: "Apple Maps" }));
    expect(localStorage.getItem(MAPS_APP_KEY)).toBe("apple");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Directions" })).toHaveAttribute("href", links.apple);
  });

  it("lets you back out of the sheet without choosing", async () => {
    onDevice(UA.iphone);
    render(<Directions links={links} />);
    await userEvent.click(screen.getByRole("button", { name: "Directions" }));
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(localStorage.getItem(MAPS_APP_KEY)).toBeNull();
  });

  it("skips the sheet once an app is remembered", () => {
    onDevice(UA.iphone);
    localStorage.setItem(MAPS_APP_KEY, "google");
    render(<Directions links={links} />);
    const link = screen.getByRole("link", { name: "Directions" });
    expect(link).toHaveAttribute("href", links.google);
    expect(link).not.toHaveAttribute("target");
  });

  it("gives a Mac a small menu with Apple Maps", async () => {
    onDevice(UA.mac);
    render(<Directions links={links} />);
    expect(screen.getByRole("link", { name: "Directions" })).toHaveAttribute("href", links.google);

    const more = screen.getByRole("button", { name: "More map apps" });
    expect(more).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(more);
    expect(more).toHaveAttribute("aria-expanded", "true");
    const apple = screen.getByRole("link", { name: "Apple Maps" });
    expect(apple).toHaveAttribute("href", links.apple);
    expect(apple).toHaveAttribute("target", "_blank");

    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("link", { name: "Apple Maps" })).not.toBeInTheDocument();
    expect(more).toHaveFocus();
  });
});
