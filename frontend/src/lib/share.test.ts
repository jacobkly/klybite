import { createApi, type Transport } from "./api";
import { SITE_URL } from "./config";
import { sampleTransport } from "./samples-fs";
import { loadShare, placeMetadata, shareCard, shareImagePath, shareUrl } from "./share";
import type { Place } from "./types";

const api = createApi(sampleTransport);

async function place(id: string): Promise<Place> {
  return (await api.place(id)).data;
}

describe("share links", () => {
  it("points at this site's share page", () => {
    expect(shareUrl("k7gvt5uz")).toBe(`${SITE_URL}/r/k7gvt5uz`);
  });

  it("puts the social image next to the share page", () => {
    expect(shareImagePath("k7gvt5uz")).toBe("/r/k7gvt5uz/og.png");
  });
});

describe("loadShare", () => {
  it("loads only the place and its attribution", async () => {
    const calls: string[] = [];
    const spy: Transport = async (path) => {
      calls.push(path);
      return sampleTransport(path);
    };
    const s = await loadShare(createApi(spy), "k7gvt5uz");
    expect(s?.place.display_name).toBe("Tan Dinh Deli");
    expect(s?.attribution).toMatch(/King County/);
    expect(calls).toEqual(["/places/k7gvt5uz"]);
  });

  it("returns null for a place that doesn't exist", async () => {
    expect(await loadShare(api, "notaplace")).toBeNull();
  });

  it("still throws when the API is down", async () => {
    const down: Transport = async () => ({
      status: 503,
      body: { type: "about:blank", title: "Service Unavailable", status: 503 },
    });
    await expect(loadShare(createApi(down), "k7gvt5uz")).rejects.toThrow("Service Unavailable");
  });
});

describe("placeMetadata", () => {
  it("gives the share page a link preview with the rating in words", async () => {
    const m = placeMetadata(await place("k7gvt5uz"), "share");
    const description = "Klybite A. Officially Excellent. Last inspected Nov 18, 2026.";
    expect(m.title).toBe("Tan Dinh Deli");
    expect(m.description).toBe(description);
    expect(m.openGraph).toMatchObject({
      type: "website",
      siteName: "Klybite",
      locale: "en_US",
      url: "/r/k7gvt5uz",
      title: "Tan Dinh Deli",
      description,
      images: [
        {
          url: "/r/k7gvt5uz/og.png",
          width: 1200,
          height: 630,
          alt: `Tan Dinh Deli. ${description}`,
        },
      ],
    });
    expect(m.twitter).toMatchObject({
      card: "summary_large_image",
      title: "Tan Dinh Deli",
      description,
      images: [{ url: "/r/k7gvt5uz/og.png" }],
    });
  });

  it("keeps the share page out of search, pointing at the place page instead", async () => {
    const m = placeMetadata(await place("k7gvt5uz"), "share");
    expect(m.alternates?.canonical).toBe("/p/k7gvt5uz");
    expect(m.robots).toEqual({ index: false, follow: true });
  });

  it("gives the place page the same preview, and leaves it indexable", async () => {
    const m = placeMetadata(await place("k7gvt5uz"), "place");
    expect(m.alternates?.canonical).toBe("/p/k7gvt5uz");
    expect(m.robots).toBeUndefined();
    expect(m.title).toBe("Tan Dinh Deli health inspections, Seattle");
    expect(m.description).toBe(
      "Health inspection results for Tan Dinh Deli in Seattle, Washington. Klybite A. Officially Excellent. Last inspected Nov 18, 2026.",
    );
    expect(m.openGraph).toMatchObject({ url: "/p/k7gvt5uz", images: [{ url: "/r/k7gvt5uz/og.png" }] });
  });

  it("leads with the closure", async () => {
    const m = placeMetadata(await place("k53a464x"), "share");
    expect(m.description).toMatch(/^Closed by the health department recently\. Klybite D\./);
  });

  it("never makes up a letter for a place without enough inspections", async () => {
    const m = placeMetadata(await place("ken2x35y"), "share");
    expect(m.description).toMatch(/^Not enough recent inspections/);
    expect(m.description).not.toMatch(/Klybite [A-D]/);
  });
});

describe("shareCard", () => {
  it("has what the social image shows", async () => {
    expect(shareCard(await place("k7gvt5uz"))).toEqual({
      name: "Tan Dinh Deli",
      where: "Restaurant · Seattle",
      tier: "A",
      tierLine: "Klybite A",
      official: "Officially Excellent · King County",
      last: "Last inspected Nov 18, 2026",
      closed: false,
      unlisted: false,
      county: "King County",
    });
  });

  it("has no official line for a county that doesn't rate places", async () => {
    const card = shareCard(await place("k7wzsphq"));
    expect(card.official).toBeNull();
    expect(card.county).toBe("Snohomish County");
  });

  it("flags a recent closure", async () => {
    const card = shareCard(await place("k53a464x"));
    expect(card.closed).toBe(true);
    expect(card.tier).toBe("D");
    expect(card.official).toBe("Officially Needs To Improve · King County");
  });

  it("says what NEW means instead of showing a letter", async () => {
    const card = shareCard(await place("ken2x35y"));
    expect(card.tier).toBe("NEW");
    expect(card.tierLine).toBe("Not enough recent inspections");
  });
});
