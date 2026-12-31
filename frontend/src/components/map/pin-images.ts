// Draws the pins on a canvas so they use the same shape, colors and font as the TierBadge
// everywhere else. Browser only.
import type { Mix } from "@/lib/map-data";
import { CLOSED_TAG } from "@/lib/copy";
import { type PinColors, type PinImage, pinImages } from "./layers";
import { isMarked, mixTotal, ringArcs, ringMix, ringSize, shortCount } from "./rings";

/** Room around each pin for its shadow. */
const PAD = 9;
/** White edge around a pin, wider when it's the chosen one. */
const EDGE = 2.5;
const SELECTED_EDGE = 4;
/** Same corner as --badge-radius. */
const CORNER = 0.29;
/** Overpass sits high in its line. The same nudge as --tile-nudge, for text drawn from its middle. */
const NUDGE = 0.065;
/** White between two letters of a ring, in px. */
const RING_GAP = 2.4;
/** The mark on a ring with a recent closure in it, in px. */
const MARK_SIZE = 18;

export type PinLook = { colors: PinColors; font: string; ratio: number };
type Draw = (ctx: CanvasRenderingContext2D) => void;

/** A picture with room for the shadow. Drawing starts at the pin's own top left. */
function picture(width: number, height: number, ratio: number, draw: Draw): ImageData {
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil((width + PAD * 2) * ratio);
  canvas.height = Math.ceil((height + PAD * 2) * ratio);
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.scale(ratio, ratio);
  ctx.translate(PAD, PAD);
  draw(ctx);
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

/** The white ✕ of a closure, from its middle. */
function cross(ctx: CanvasRenderingContext2D, colors: PinColors, x: number, y: number, arm: number) {
  ctx.strokeStyle = colors.onClosure;
  ctx.lineWidth = arm * 0.7;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(x - arm, y - arm);
  ctx.lineTo(x + arm, y + arm);
  ctx.moveTo(x + arm, y - arm);
  ctx.lineTo(x - arm, y + arm);
  ctx.stroke();
}

/** The white paper under every pin, with one soft shadow. `shape` draws its outline. */
function paper(ctx: CanvasRenderingContext2D, colors: PinColors, shape: () => void) {
  ctx.save();
  ctx.shadowColor = "rgba(20, 23, 27, 0.26)";
  ctx.shadowBlur = 7;
  ctx.shadowOffsetY = 2;
  ctx.beginPath();
  shape();
  ctx.fillStyle = colors.paper;
  ctx.fill();
  ctx.restore();
}

function words(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, font: string) {
  ctx.font = `800 ${size}px ${font}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, x, y + size * NUDGE);
}

function drawPin(img: PinImage, { colors: c, font, ratio }: PinLook): ImageData {
  const { width: w, height: h } = img;
  const edge = img.selected ? SELECTED_EDGE : EDGE;
  const round = img.kind === "letter" || img.kind === "none" ? h * CORNER : h / 2;

  return picture(w, h, ratio, (ctx) => {
    paper(ctx, c, () => ctx.roundRect(0, 0, w, h, round));
    ctx.beginPath();
    ctx.roundRect(edge, edge, w - edge * 2, h - edge * 2, round - edge * 0.7);
    ctx.fillStyle = img.kind === "none" ? c.NEW : img.kind === "letter" ? c[img.tier as "A"] : c.closure;
    ctx.fill();

    if (img.kind === "letter") {
      ctx.fillStyle = c[`on${img.tier as "A"}`];
      words(ctx, img.tier, w / 2, h / 2, Math.round(h * 0.58), font);
    } else if (img.kind === "none") {
      // The dash from the TierBadge, so it never looks empty or broken.
      const long = w * 0.34;
      const thick = Math.max(2, h * 0.08);
      ctx.fillStyle = c.onNEW;
      ctx.beginPath();
      ctx.roundRect((w - long) / 2, (h - thick) / 2, long, thick, thick / 2);
      ctx.fill();
    } else if (img.kind === "closedWord") {
      ctx.fillStyle = c.onClosure;
      words(ctx, CLOSED_TAG, w / 2, h / 2, img.selected ? 18 : 13, font);
    } else {
      cross(ctx, c, w / 2, h / 2, 3.4);
    }
  });
}

function drawRing(mix: Mix, marked: boolean, { colors: c, font, ratio }: PinLook): ImageData {
  const total = mixTotal(mix);
  const size = ringSize(total);
  const mid = size / 2;
  const band = size >= 58 ? 10 : 8;
  const radius = mid - 3 - band / 2;
  const arcs = ringArcs(mix);
  const gap = arcs.length > 1 ? RING_GAP / radius : 0;
  const angle = (turn: number) => (turn - 0.25) * Math.PI * 2;

  return picture(size, size, ratio, (ctx) => {
    paper(ctx, c, () => ctx.arc(mid, mid, mid, 0, Math.PI * 2));
    ctx.lineWidth = band;
    for (const { key, from, to } of arcs) {
      ctx.beginPath();
      ctx.arc(mid, mid, radius, angle(from) + gap / 2, angle(to) - gap / 2);
      ctx.strokeStyle = c[key];
      ctx.stroke();
    }
    ctx.fillStyle = c.ink;
    words(ctx, shortCount(total), mid, mid, size >= 68 ? 18 : size >= 58 ? 16 : 14, font);
    if (!marked) return;
    // On the ring's own edge at the top right, clear of the number
    const x = mid + (mid - 5) * Math.SQRT1_2;
    const y = mid - (mid - 5) * Math.SQRT1_2;
    for (const [r, color] of [[MARK_SIZE / 2, c.paper], [MARK_SIZE / 2 - 1.75, c.closure]] as const) {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
    }
    cross(ctx, c, x, y, 2.6);
  });
}

type ImageTarget = {
  hasImage(name: string): boolean;
  addImage(name: string, image: ImageData, options: { pixelRatio: number }): void;
};

/** What the pins are drawn with: the live colors, the sign font and a sharp enough scale. */
export function pinLook(fallback: PinColors, font: string): PinLook {
  return { colors: readPinColors(fallback), font, ratio: Math.max(2, Math.ceil(window.devicePixelRatio || 1)) };
}

/** Adds the letters and closures to the map once. */
export function addPinImages(map: ImageTarget, look: PinLook) {
  for (const img of pinImages()) {
    if (!map.hasImage(img.name)) map.addImage(img.name, drawPin(img, look), { pixelRatio: look.ratio });
  }
}

/** Draws a ring the first time the map asks for it. There are too many mixes to draw them all up front. */
export function addRingImage(map: ImageTarget, name: string, look: PinLook) {
  const mix = ringMix(name);
  if (mix && !map.hasImage(name)) map.addImage(name, drawRing(mix, isMarked(name), look), { pixelRatio: look.ratio });
}

/** Reads the tier colors from tokens.css, so the map follows the theme. */
function readPinColors(fallback: PinColors): PinColors {
  const css = getComputedStyle(document.documentElement);
  const v = (name: string, f: string) => css.getPropertyValue(name).trim() || f;
  return {
    ...fallback,
    A: v("--tier-a", fallback.A),
    B: v("--tier-b", fallback.B),
    C: v("--tier-c", fallback.C),
    D: v("--tier-d", fallback.D),
    NEW: v("--tier-new", fallback.NEW),
    onA: v("--on-tier-a", fallback.onA),
    onB: v("--on-tier-b", fallback.onB),
    onC: v("--on-tier-c", fallback.onC),
    onD: v("--on-tier-d", fallback.onD),
    onNEW: v("--on-tier-new", fallback.onNEW),
    closure: v("--closure", fallback.closure),
    onClosure: v("--on-closure", fallback.onClosure),
    inProgress: v("--in-progress", fallback.inProgress),
  };
}

/** The heading font's real name, which next/font makes up at build time. */
export function signFont(): string {
  return getComputedStyle(document.documentElement).getPropertyValue("--font-sign").trim() || "sans-serif";
}
