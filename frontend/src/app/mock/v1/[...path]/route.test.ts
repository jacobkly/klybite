import { GET } from "./route";

function get(url: string) {
  return GET(new Request(`http://localhost:3001${url}`));
}

describe("mock api route", () => {
  it("serves a sample as json", async () => {
    const res = await get("/mock/v1/places/kkrip2ze");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/json");
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    const body = (await res.json()) as { data: { id: string } };
    expect(body.data.id).toBe("kkrip2ze");
  });

  it("keeps the query string", async () => {
    const res = await get("/mock/v1/search?q=pho");
    const body = (await res.json()) as { data: { name: string }[] };
    expect(body.data[0]?.name).toMatch(/PHO/);
  });

  it("serves errors as problem+json with their status", async () => {
    const res = await get("/mock/v1/places/notaplace");
    expect(res.status).toBe(404);
    expect(res.headers.get("content-type")).toBe("application/problem+json");
  });

  it("answers 404 for a url with no sample", async () => {
    const res = await get("/mock/v1/nothing-here");
    expect(res.status).toBe(404);
    const body = (await res.json()) as { detail: string };
    expect(body.detail).toBe("No sample for /v1/nothing-here");
  });
});
