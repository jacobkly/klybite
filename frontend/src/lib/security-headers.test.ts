import { describe, expect, it } from "vitest";
import { securityHeaders } from "./security-headers";

const live = { apiUrl: "https://api.klybite.com/v1", dev: false };

const header = (key: string, opts = live) => securityHeaders(opts).find((h) => h.key === key)?.value;
const directive = (name: string, opts = live) =>
  header("Content-Security-Policy", opts)
    ?.split("; ")
    .find((d) => d.startsWith(`${name} `));

describe("securityHeaders", () => {
  it("only lets a page talk to itself, the API and the map tiles", () => {
    expect(directive("connect-src")).toBe("connect-src 'self' https://api.klybite.com https://tiles.openfreemap.org");
  });

  it("copes with samples, which have no address of their own", () => {
    expect(directive("connect-src", { apiUrl: "samples", dev: false })).toBe(
      "connect-src 'self' https://tiles.openfreemap.org",
    );
  });

  it("keeps other sites from framing Klybite", () => {
    expect(directive("frame-ancestors")).toBe("frame-ancestors 'none'");
  });

  it("allows location for near me and nothing else", () => {
    expect(header("Permissions-Policy")).toBe("geolocation=(self), camera=(), microphone=(), browsing-topics=()");
  });

  it("allows eval and websockets only in dev", () => {
    const dev = { ...live, dev: true };
    expect(directive("script-src", dev)).toContain("'unsafe-eval'");
    expect(directive("connect-src", dev)).toContain("ws:");
    expect(directive("script-src")).toBe("script-src 'self' 'unsafe-inline'");
    expect(directive("connect-src")).not.toContain("ws:");
  });

  it("asks for https in production only", () => {
    expect(header("Strict-Transport-Security")).toBe("max-age=63072000");
    expect(header("Strict-Transport-Security", { ...live, dev: true })).toBeUndefined();
  });
});
