// The API for server components and route handlers.
import { createApi, fetchTransport } from "./api";
import { isSamples, serverBase } from "./config";
import { sampleTransport } from "./samples-fs";

const base = serverBase(process.env.KLYBITE_API_URL ?? process.env.NEXT_PUBLIC_KLYBITE_API_URL);

/** Cache API reads for five minutes. The data changes once a day at most. */
export const api = createApi(
  isSamples(base) ? sampleTransport : fetchTransport(base, { next: { revalidate: 300 } }),
);
