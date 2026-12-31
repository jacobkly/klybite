import { readFileSync } from "node:fs";
import { DEFAULT_COLORS } from "@/components/map/layers";

const css = readFileSync("src/styles/tokens.css", "utf8");
const light = css.slice(0, css.indexOf('[data-theme="dark"]'));

function token(name: string): string {
  const hex = light.match(new RegExp(`--${name}: (#[0-9a-f]{6});`))?.[1];
  if (!hex) throw new Error(`--${name} isn't a hex color in tokens.css`);
  return hex;
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const TIER_KEYS = ["a", "b", "c", "d", "new"];

/** Every text and background pair the design allows. A new pair goes here first. */
const TEXT_PAIRS: [text: string, background: string][] = [
  ...["bg", "surface-sunken"].flatMap((bg): [string, string][] => [
    ["text", bg],
    ["text-2", bg],
    ["text-3", bg],
    ["accent", bg],
    ["critical", bg],
    ["minor", bg],
    ["in-progress", bg],
  ]),
  ...TIER_KEYS.flatMap((t): [string, string][] => [
    [`on-tier-${t}`, `tier-${t}`],
    ["text", `tier-${t}-soft`],
    ["text-2", `tier-${t}-soft`],
  ]),
  ["accent", "accent-soft"],
  ["on-primary", "primary"],
  ["on-closure", "closure"],
  ["age", "age-soft"],
  ["critical", "critical-soft"],
  ["minor", "minor-soft"],
];

describe("tokens", () => {
  it.each(TEXT_PAIRS)("--%s is readable on --%s", (text, background) => {
    expect(contrast(token(text), token(background))).toBeGreaterThanOrEqual(4.5);
  });

  it.each(["bg", "surface-sunken"])("the focus ring stands out on --%s", (bg) => {
    expect(contrast(token("focus"), token(bg))).toBeGreaterThanOrEqual(3);
  });

  it("matches the colors the map and the preview picture use", () => {
    for (const t of ["A", "B", "C", "D", "NEW"] as const) {
      expect(DEFAULT_COLORS[t]).toBe(token(`tier-${t.toLowerCase()}`));
      expect(DEFAULT_COLORS[`on${t}`]).toBe(token(`on-tier-${t.toLowerCase()}`));
    }
    expect(DEFAULT_COLORS.closure).toBe(token("closure"));
    expect(DEFAULT_COLORS.onClosure).toBe(token("on-closure"));
    expect(DEFAULT_COLORS.inProgress).toBe(token("in-progress"));
  });
});
