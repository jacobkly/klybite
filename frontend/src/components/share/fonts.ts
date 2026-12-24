// Overpass for the link preview picture. next/og can't read the woff2 files the site uses, so these
// are the same font cut down to Latin, one file per weight. Its license is next to them.
import { readFile } from "node:fs/promises";
import path from "node:path";

const FOLDER = path.join(process.cwd(), "src/components/share/fonts");

export async function shareFonts() {
  const [medium, heavy] = await Promise.all([
    readFile(path.join(FOLDER, "overpass-500.ttf")),
    readFile(path.join(FOLDER, "overpass-800.ttf")),
  ]);
  return [
    { name: "Overpass", data: medium, weight: 500 as const, style: "normal" as const },
    { name: "Overpass", data: heavy, weight: 800 as const, style: "normal" as const },
  ];
}
