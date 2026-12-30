// The ring that stands for a group of places. It shows how many there are and the mix of ratings
// inside. Pure numbers, so the shape is tested without a canvas.
import { MIX_KEYS, type Mix } from "@/lib/map-data";

const PREFIX = "kly-ring";

/** Ends the name of a ring with a recent closure in it. */
export const CLOSED_MARK = "|x";

/** The image name holds the counts, so the map can ask for exactly the ring it needs. */
export function ringName(mix: Mix, closed = false): string {
  return [PREFIX, ...MIX_KEYS.map((k) => mix[k])].join("|") + (closed ? CLOSED_MARK : "");
}

export const isMarked = (name: string) => name.endsWith(CLOSED_MARK);

/** Reads the counts back out of a ring's image name. Null for any other image. */
export function ringMix(name: string): Mix | null {
  const [prefix, ...counts] = (isMarked(name) ? name.slice(0, -CLOSED_MARK.length) : name).split("|");
  if (prefix !== PREFIX || counts.length !== MIX_KEYS.length) return null;
  const numbers = counts.map(Number);
  if (!numbers.every((n) => Number.isInteger(n) && n >= 0)) return null;
  return Object.fromEntries(MIX_KEYS.map((k, i) => [k, numbers[i]])) as Mix;
}

export function mixTotal(mix: Mix): number {
  return MIX_KEYS.reduce((sum, k) => sum + mix[k], 0);
}

const STEPS: readonly [from: number, size: number][] = [
  [1500, 78],
  [400, 68],
  [100, 58],
  [20, 50],
  [0, 44],
];

/** How wide a ring is, in px. More places make a bigger ring, and the smallest is still easy to tap. */
export function ringSize(total: number): number {
  return STEPS.find(([from]) => total >= from)![1];
}

/** The smallest part of a ring, so one D among hundreds of As still shows. */
const LEAST = 0.035;

export type Arc = { key: keyof Mix; from: number; to: number };

/** Each letter's part of the ring, as turns from 0 to 1, clockwise from the top. */
export function ringArcs(mix: Mix): Arc[] {
  const total = mixTotal(mix);
  const parts = MIX_KEYS.filter((k) => mix[k] > 0).map((key) => ({ key, share: Math.max(mix[key] / total, LEAST) }));
  const sum = parts.reduce((a, p) => a + p.share, 0);
  let at = 0;
  return parts.map(({ key, share }) => {
    const from = at;
    at += share / sum;
    return { key, from, to: at };
  });
}

/** "1234" reads as "1.2k" inside a ring. */
export function shortCount(n: number): string {
  if (n < 1000) return String(n);
  return `${(n / 1000).toFixed(n >= 9950 ? 0 : 1).replace(/\.0$/, "")}k`;
}
