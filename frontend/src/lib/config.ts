/** The API when nothing is set: the one `docker compose up` runs. */
export const DEFAULT_API = "http://localhost:8000/v1";

const SAMPLES = "samples";

function clean(value: string | undefined): string {
  const v = value?.trim();
  return v ? v.replace(/\/+$/, "") : DEFAULT_API;
}

/** Where server code gets data. "samples" means read the saved files directly. */
export function serverBase(value: string | undefined): string {
  return clean(value);
}

/** Where browser code gets data. With "samples" it calls this app's own mock route. */
export function clientBase(value: string | undefined): string {
  const v = clean(value);
  return v === SAMPLES ? "/mock/v1" : v;
}

export function isSamples(base: string): boolean {
  return base === SAMPLES;
}

/** The public site, for share links and social cards. */
export const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3001").replace(
  /\/+$/,
  "",
);

/** The public repo, for the methodology and the code. */
export const REPO_URL = "https://github.com/jacobkly/klybite";
export const METHODOLOGY_URL = `${REPO_URL}/blob/main/documentation/methodology.md`;

/** Where people can write. The address has to forward to someone before the site goes live. */
export const CONTACT_EMAIL = "hello@klybite.com";

/** After the quiet retries run out, a busy screen tries once more on its own after this long. */
export const BUSY_RETRY_MS = 30_000;
