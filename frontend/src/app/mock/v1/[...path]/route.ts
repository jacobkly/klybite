// Serves the saved API samples at /mock/v1/* so the browser can use them like the real API.
// Used when NEXT_PUBLIC_KLYBITE_API_URL is "samples", for previews with no API server.
import { clientBase } from "@/lib/config";
import { readSample } from "@/lib/samples-fs";

/** A real server has real data, so it never hands out samples that look like it. */
const on = clientBase(process.env.NEXT_PUBLIC_KLYBITE_API_URL).startsWith("/mock");

export async function GET(request: Request): Promise<Response> {
  if (!on) return new Response("Not found", { status: 404 });
  const url = new URL(request.url);
  const apiUrl = url.pathname.replace(/^\/mock/, "") + url.search;
  const { status, body } = await readSample(apiUrl);
  return Response.json(body, {
    status,
    headers: {
      "content-type": status >= 400 ? "application/problem+json" : "application/json",
      "access-control-allow-origin": "*",
      "cache-control": "public, max-age=60",
    },
  });
}
