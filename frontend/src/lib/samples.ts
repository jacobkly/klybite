// Finds the saved API sample for a URL. The samples stand in for the API in tests and previews.
import index from "@samples/index.json";

type Entry = { url: string; status: number; file: string };

const entries: Entry[] = index.samples;

export type SampleHit = { file: string; status: number };

function split(url: string): { path: string; params: URLSearchParams } {
  const [path = "", query = ""] = url.split("?");
  return { path, params: new URLSearchParams(query) };
}

function byFile(file: string): SampleHit | null {
  const entry = entries.find((e) => e.file === file);
  return entry ? { file: entry.file, status: entry.status } : null;
}

/**
 * Looks up a sample for an API url like `/v1/places/k7gvt5uz`.
 * Tries an exact match first, then a sample on the same path whose params the request
 * includes. Unknown searches get the empty result and unknown places get the 404.
 */
export function resolveSample(url: string): SampleHit | null {
  const exact = entries.find((e) => e.url === url);
  if (exact) return { file: exact.file, status: exact.status };

  const want = split(url);
  const loose = entries
    .filter((e) => e.status === 200)
    .map((e) => ({ e, s: split(e.url) }))
    .filter(({ s }) => s.path === want.path)
    .filter(({ s }) => [...s.params].every(([k, v]) => want.params.get(k) === v))
    .sort((a, b) => [...b.s.params].length - [...a.s.params].length)[0];
  if (loose) return { file: loose.e.file, status: loose.e.status };

  if (want.path === "/v1/search" && want.params.get("q")) return byFile("search-no-results.json");
  if (want.path.startsWith("/v1/places/")) return byFile("error-not-found.json");
  return null;
}
