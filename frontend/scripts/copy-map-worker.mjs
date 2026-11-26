// Copies MapLibre's web worker into public/vendor before dev and build.
//
// MapLibre finds its worker next to its own module, which bundlers like Turbopack move.
// Serving a copy from a fixed path and calling setWorkerUrl works everywhere.
import { copyFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const from = join(root, "node_modules", "maplibre-gl", "dist", "maplibre-gl-worker.mjs");
const to = join(root, "public", "vendor", "maplibre-gl-worker.mjs");

mkdirSync(dirname(to), { recursive: true });
copyFileSync(from, to);
