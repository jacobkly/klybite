import chain from "@samples/place-chain-location.json";
import truck from "@samples/place-food-truck.json";
import {
  MAPS_APP_KEY,
  detectPlatform,
  directionsPlan,
  forgetMapsApp,
  mapsLinks,
  readMapsApp,
  saveMapsApp,
} from "./directions";
import type { PlaceEnvelope } from "./types";

const UA = {
  iphone:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
  ipadDesktopMode:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
  android:
    "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  mac: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  windows:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
};

const links = mapsLinks((chain as PlaceEnvelope).data)!;
const GOOGLE = "https://www.google.com/maps/dir/?api=1&destination=47.657646,-122.317715";
const APPLE = "https://maps.apple.com/directions?destination=47.657646,-122.317715";

describe("detectPlatform", () => {
  it("tells phones, Macs and everything else apart", () => {
    expect(detectPlatform(UA.iphone)).toBe("ios");
    expect(detectPlatform(UA.android)).toBe("android");
    expect(detectPlatform(UA.mac, 0)).toBe("mac");
    expect(detectPlatform(UA.windows)).toBe("desktop");
  });

  it("treats an iPad asking for the desktop site as iOS", () => {
    expect(detectPlatform(UA.ipadDesktopMode, 5)).toBe("ios");
  });
});

describe("mapsLinks", () => {
  it("takes both links from the place", () => {
    expect(links).toEqual({ google: GOOGLE, apple: APPLE });
  });

  it("is null without a location", () => {
    expect(mapsLinks((truck as PlaceEnvelope).data)).toBeNull();
  });

  it("is null when the place has a location but no links", () => {
    const place = (chain as PlaceEnvelope).data;
    expect(mapsLinks({ ...place, links: { ...place.links, google_maps: null, apple_maps: null } })).toBeNull();
  });
});

describe("directionsPlan", () => {
  it("opens Google Maps in a new tab on a desktop or before the platform is known", () => {
    expect(directionsPlan("desktop", links, null)).toEqual({ kind: "link", app: "google", href: GOOGLE, newTab: true });
    expect(directionsPlan(null, links, null)).toEqual({ kind: "link", app: "google", href: GOOGLE, newTab: true });
  });

  it("goes straight to Google Maps on Android so the phone can pick the app", () => {
    expect(directionsPlan("android", links, "apple")).toEqual({
      kind: "link",
      app: "google",
      href: GOOGLE,
      newTab: false,
    });
  });

  it("asks on an iPhone until a choice is remembered", () => {
    expect(directionsPlan("ios", links, null)).toEqual({
      kind: "sheet",
      options: [
        { app: "apple", label: "Apple Maps", href: APPLE },
        { app: "google", label: "Google Maps", href: GOOGLE },
      ],
    });
    expect(directionsPlan("ios", links, "google")).toEqual({
      kind: "link",
      app: "google",
      href: GOOGLE,
      newTab: false,
    });
  });

  it("gives a Mac Google Maps plus a small menu with Apple Maps", () => {
    expect(directionsPlan("mac", links, null)).toEqual({
      kind: "split",
      primary: { app: "google", label: "Google Maps", href: GOOGLE },
      options: [
        { app: "apple", label: "Apple Maps", href: APPLE },
        { app: "google", label: "Google Maps", href: GOOGLE },
      ],
    });
  });

  it("uses the only link there is", () => {
    expect(directionsPlan("ios", { google: GOOGLE, apple: null }, null)).toEqual({
      kind: "link",
      app: "google",
      href: GOOGLE,
      newTab: false,
    });
    expect(directionsPlan("android", { google: null, apple: APPLE }, null)).toMatchObject({ kind: "link", href: APPLE });
    expect(directionsPlan("mac", { google: GOOGLE, apple: null }, null)).toMatchObject({ kind: "link", newTab: true });
  });
});

describe("remembered maps app", () => {
  beforeEach(() => localStorage.clear());

  it("saves, reads back and forgets the choice", () => {
    expect(readMapsApp(localStorage)).toBeNull();
    saveMapsApp(localStorage, "apple");
    expect(localStorage.getItem(MAPS_APP_KEY)).toBe("apple");
    expect(readMapsApp(localStorage)).toBe("apple");
    forgetMapsApp(localStorage);
    expect(readMapsApp(localStorage)).toBeNull();
  });

  it("ignores junk and storage that throws", () => {
    localStorage.setItem(MAPS_APP_KEY, "waze");
    expect(readMapsApp(localStorage)).toBeNull();
    const broken = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
      removeItem: () => {
        throw new Error("blocked");
      },
    } as unknown as Storage;
    expect(readMapsApp(broken)).toBeNull();
    expect(() => saveMapsApp(broken, "google")).not.toThrow();
    expect(() => forgetMapsApp(broken)).not.toThrow();
    expect(readMapsApp(undefined)).toBeNull();
  });
});
