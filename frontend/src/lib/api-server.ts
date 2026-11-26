// The API for server components and route handlers.
import { createApi, fetchTransport, retryOnBusy } from "./api";
import { isSamples, serverBase } from "./config";
import { sampleTransport } from "./samples-fs";

const base = serverBase(process.env.KLYBITE_API_URL ?? process.env.NEXT_PUBLIC_KLYBITE_API_URL);

/**
 * Cache API reads for five minutes. The data changes once a day at most. Only 200s are cached.
 * A 429 gets one short retry, since the whole page waits on it.
 */
export const api = createApi(
  isSamples(base)
    ? sampleTransport
    : retryOnBusy(fetchTransport(base, { next: { revalidate: 300 } }), { tries: 2, maxWait: 1000 }),
);
