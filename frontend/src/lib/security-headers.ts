// Response headers for every page, applied from next.config.ts.
//
// script-src keeps 'unsafe-inline' because Next's own start-up scripts are inline. A script that
// got in could still run, and connect-src is what stops it sending anything to another site.

/** The map's style, tiles, letters and icons. */
const TILES = "https://tiles.openfreemap.org";

/** Just the origin, since a source with a path only matches that path. Null for "samples". */
function origin(url: string): string | null {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

const list = (...values: (string | null | false)[]) => values.filter(Boolean).join(" ");

export function securityHeaders({ apiUrl, dev }: { apiUrl: string; dev: boolean }): { key: string; value: string }[] {
  const csp = [
    "default-src 'self'",
    `script-src ${list("'self'", "'unsafe-inline'", dev && "'unsafe-eval'")}`,
    "style-src 'self' 'unsafe-inline'",
    // The map draws its pins and icons from data and blob images.
    "img-src 'self' data: blob:",
    "font-src 'self'",
    `connect-src ${list("'self'", origin(apiUrl), TILES, dev && "ws:")}`,
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");

  return [
    { key: "Content-Security-Policy", value: csp },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    // Location stays allowed for "near me". The browser still asks the person first.
    { key: "Permissions-Policy", value: "geolocation=(self), camera=(), microphone=(), browsing-topics=()" },
    // Two years of https only. Browsers ignore it over plain http.
    ...(dev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=63072000" }]),
  ];
}
