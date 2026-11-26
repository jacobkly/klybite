// The API for code that runs in the browser. Public endpoints never get cookies.
import { createApi, fetchTransport, retryOnBusy } from "./api";
import { clientBase } from "./config";

// A person is waiting, but a couple of seconds beats an error. Three tries, about 1.5 s of waiting.
export const clientApi = createApi(
  retryOnBusy(fetchTransport(clientBase(process.env.NEXT_PUBLIC_KLYBITE_API_URL)), { tries: 3, maxWait: 4000 }),
);
