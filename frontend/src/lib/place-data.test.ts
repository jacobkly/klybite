import { createApi, type Transport } from "./api";
import { loadPlace, loadReportPlace } from "./place-data";
import { sampleTransport } from "./samples-fs";

const api = createApi(sampleTransport);

describe("loadPlace", () => {
  it("returns null for a place that doesn't exist", async () => {
    expect(await loadPlace(api, "notaplace")).toBeNull();
  });

  it("loads the place with its first page of inspections, nearby, similar and area", async () => {
    const b = await loadPlace(api, "k7gvt5uz");
    expect(b?.place.display_name).toBe("Tan Dinh Deli");
    expect(b?.inspections.data).toHaveLength(20);
    expect(b?.inspections.next_cursor).toBeTruthy();
    expect(b?.nearby).toHaveLength(5);
    expect(b?.similar?.same_type_nearby.length).toBeGreaterThan(0);
    expect(b?.attribution).toMatch(/King County/);
  });

  it("hides a block when its request fails, instead of failing the page", async () => {
    // The samples have no area for this ZIP, so the area block is left out.
    const b = await loadPlace(api, "kqbj32vq");
    expect(b?.place.area.zip).toBe("98105");
    expect(b?.area).toBeNull();
  });

  it("still throws when the place itself can't load", async () => {
    const down: Transport = async () => ({
      status: 503,
      body: { type: "about:blank", title: "Service Unavailable", status: 503 },
    });
    await expect(loadPlace(createApi(down), "k7gvt5uz")).rejects.toThrow("Service Unavailable");
  });

  it("finds the closure date in the inspections", async () => {
    const b = await loadPlace(api, "kl6wogrg");
    expect(b?.closedOn).toBe("2026-12-02");
  });

  it("skips nearby and similar for a place with no location", async () => {
    let calls: string[] = [];
    const spy: Transport = (path) => {
      calls.push(path);
      return sampleTransport(path);
    };
    calls = [];
    const b = await loadPlace(createApi(spy), "kz5ryqnp");
    expect(b?.nearby).toEqual([]);
    expect(b?.similar).toBeNull();
    expect(calls.some((c) => c.includes("/nearby") || c.includes("/similar"))).toBe(false);
  });
});

describe("loadReportPlace", () => {
  it("loads only the place, in one request", async () => {
    const calls: string[] = [];
    const spy: Transport = (path) => {
      calls.push(path);
      return sampleTransport(path);
    };
    const place = await loadReportPlace(createApi(spy), "k7gvt5uz");
    expect(place?.name).toBe("TAN DINH DELI");
    expect(calls).toHaveLength(1);
  });

  it("returns null for a place that doesn't exist", async () => {
    expect(await loadReportPlace(api, "notaplace")).toBeNull();
  });
});
