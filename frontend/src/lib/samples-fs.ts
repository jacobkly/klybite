// Server only. Reads a saved sample from documentation/api/samples.
import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Transport } from "./api";
import { resolveSample } from "./samples";

const samplesDir = path.join(process.cwd(), "..", "documentation", "api", "samples");

export async function readSample(url: string): Promise<{ status: number; body: unknown }> {
  const hit = resolveSample(url);
  if (!hit) {
    return {
      status: 404,
      body: { type: "about:blank", title: "Not Found", status: 404, detail: `No sample for ${url}` },
    };
  }
  const text = await readFile(path.join(samplesDir, hit.file), "utf8");
  return { status: hit.status, body: JSON.parse(text) as unknown };
}

/** A transport that answers from the samples instead of the network. */
export const sampleTransport: Transport = (apiPath) => readSample(`/v1${apiPath}`);
