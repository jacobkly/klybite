// The API for code that runs in the browser. Public endpoints never get cookies.
import { createApi, fetchTransport } from "./api";
import { clientBase } from "./config";

export const clientApi = createApi(fetchTransport(clientBase(process.env.NEXT_PUBLIC_KLYBITE_API_URL)));
