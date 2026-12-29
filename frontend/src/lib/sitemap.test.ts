import { createApi } from "./api";
import { SITEMAP_MAX, sitemapPaths } from "./sitemap";

const KING = "us-wa-king";
const SNOHOMISH = "us-wa-snohomish";

type Options = { chains?: Record<string, string[]>; rows?: unknown[][]; down?: string };

/** Two counties, with only what the sitemap reads. */
function fakeApi({ chains = {}, rows = [], down }: Options = {}) {
  return createApi(async (path) => {
    const url = new URL(path, "http://api");
    const county = url.searchParams.get("jurisdiction") ?? "";
    if (url.pathname === down) return { status: 503, body: { title: "Service Unavailable", status: 503 } };
    if (url.pathname === "/jurisdictions") {
      const data = [
        { slug: KING, places: 2 },
        { slug: SNOHOMISH, places: 1 },
        { slug: "us-wa-empty", places: 0 },
      ];
      return { status: 200, body: { data } };
    }
    if (url.pathname === "/boundaries") {
      const area = { [KING]: "renton", [SNOHOMISH]: "everett" }[county];
      const features =
        url.searchParams.get("kind") === "city"
          ? [{ properties: { key: area, places: 3 } }, { properties: { key: "nowhere", places: 0 } }]
          : [];
      return { status: 200, body: { features } };
    }
    if (url.pathname === "/chains") {
      const offset = Number(url.searchParams.get("offset"));
      const data = (chains[county] ?? []).slice(offset, offset + 100).map((id) => ({ id }));
      return { status: 200, body: { data } };
    }
    return { status: 200, body: { fields: ["id", "lat", "lng", "tier", "native_rank", "flags", "type"], rows } };
  });
}

const row = (id: string, flags = 0) => [id, 47, -122, "A", 1, flags, "restaurant"];

describe("sitemapPaths", () => {
  it("has the fixed pages, the areas with places and every open place", async () => {
    const paths = await sitemapPaths(fakeApi({ rows: [row("kaaaaaaa"), row("kbbbbbbb", 2)] }));
    expect(paths).toEqual(
      expect.arrayContaining(["/", "/map", "/discover/recent-closures", "/about", "/areas/city/renton", "/areas/city/everett", "/p/kaaaaaaa"]),
    );
    expect(paths).not.toContain("/areas/city/nowhere");
    expect(paths).not.toContain("/p/kbbbbbbb"); // closed for good
    expect(new Set(paths).size).toBe(paths.length);
  });

  it("gives a chain in two counties a page for each, and reads past the first 100", async () => {
    const many = Array.from({ length: 120 }, (_, i) => `chain-${i}`);
    const paths = await sitemapPaths(fakeApi({ chains: { [KING]: many, [SNOHOMISH]: ["chain-7"] } }));
    expect(paths).toContain("/chains/chain-119");
    expect(paths).toContain(`/chains/chain-7?county=${KING}`);
    expect(paths).toContain(`/chains/chain-7?county=${SNOHOMISH}`);
    expect(paths).not.toContain("/chains/chain-7");
  });

  it("fails instead of leaving places out when the API is down", async () => {
    await expect(sitemapPaths(fakeApi({ down: "/pins" }))).rejects.toThrow();
  });

  it("stays under the limit for one file", async () => {
    const rows = Array.from({ length: SITEMAP_MAX + 5 }, (_, i) => row(`k${i}`));
    const paths = await sitemapPaths(fakeApi({ rows }));
    expect(paths).toHaveLength(SITEMAP_MAX);
    expect(paths).toContain("/terms");
  });
});
