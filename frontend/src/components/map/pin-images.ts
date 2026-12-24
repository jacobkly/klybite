// Draws the pin badges on a canvas so they use the same shape, colors and font as the
// TierBadge everywhere else. Browser only.
import { type PinColors, type PinImage, pinImages } from "./layers";

/** Room around each badge for its outline and shadow. */
const PAD = 4;
/** A selected badge needs room for its white frame and a bigger shadow. */
const SELECTED_PAD = 10;
/** Width of the white frame around a selected badge. */
const FRAME = 3;
/** Same corner as --badge-radius. */
const CORNER = 0.29;
// The closed mark from icons.tsx, on a 24 unit grid.
const CLOSED_OCTAGON = "M8.2 3h7.6L21 8.2v7.6L15.8 21H8.2L3 15.8V8.2z";
const CLOSED_CROSS = "M9 9l6 6M15 9l-6 6";

function roundedSquare(ctx: CanvasRenderingContext2D, x: number, y: number, size: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, size, size, size * CORNER);
}

function draw(img: PinImage, c: PinColors, font: string, ratio: number): ImageData {
  const pad = img.selected ? SELECTED_PAD : PAD;
  const full = img.size + pad * 2;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = Math.ceil(full * ratio);
  const ctx = canvas.getContext("2d")!;
  ctx.scale(ratio, ratio);
  const x = pad;
  const s = img.size;

  ctx.save();
  if (img.selected) {
    // A solid white frame with a real shadow, so the chosen pin lifts off a light map.
    ctx.shadowColor = "rgba(17, 20, 24, 0.38)";
    ctx.shadowBlur = 7;
    ctx.shadowOffsetY = 2;
    roundedSquare(ctx, x - FRAME, x - FRAME, s + FRAME * 2);
    ctx.fillStyle = "#ffffff";
    ctx.fill();
  } else {
    ctx.shadowColor = "rgba(17, 20, 24, 0.18)";
    ctx.shadowBlur = 2;
    ctx.shadowOffsetY = 1;
  }
  roundedSquare(ctx, x, x, s);
  ctx.fillStyle = img.kind === "none" ? c.NEW : img.kind === "closed" ? c.closure : c[img.tier as "A"];
  ctx.fill();
  ctx.restore();

  roundedSquare(ctx, x, x, s);
  if (!img.selected) {
    // A thin white edge keeps neighbouring pins apart.
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = "#ffffff";
    ctx.stroke();
  }

  if (img.kind === "none") {
    // The dash from the TierBadge, so it never looks empty or broken.
    const w = s * 0.42;
    const h = Math.max(1.5, s * 0.1);
    ctx.fillStyle = c.onNEW;
    ctx.beginPath();
    ctx.roundRect(x + (s - w) / 2, x + (s - h) / 2, w, h, h / 2);
    ctx.fill();
  }

  if (img.kind === "letter") {
    ctx.fillStyle = c[`on${img.tier as "A"}`];
    ctx.font = `800 ${Math.round(s * 0.64)}px ${font}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    // Optical center: Overpass sits high in its line.
    ctx.fillText(img.tier, x + s / 2, x + s / 2 + s * 0.06);
  }

  if (img.kind === "closed") {
    const k = (s * 0.72) / 24;
    ctx.save();
    ctx.translate(x + (s - 24 * k) / 2, x + (s - 24 * k) / 2);
    ctx.scale(k, k);
    ctx.strokeStyle = c.onClosure;
    ctx.lineWidth = 2.2;
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.stroke(new Path2D(CLOSED_OCTAGON));
    ctx.stroke(new Path2D(CLOSED_CROSS));
    ctx.restore();
  }

  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

type ImageTarget = {
  hasImage(name: string): boolean;
  addImage(name: string, image: ImageData, options: { pixelRatio: number }): void;
};

/** Adds every pin image to the map once. */
export function addPinImages(map: ImageTarget, colors: PinColors, font: string) {
  const ratio = Math.max(2, Math.ceil(window.devicePixelRatio || 1));
  for (const img of pinImages()) {
    if (map.hasImage(img.name)) continue;
    map.addImage(img.name, draw(img, colors, font, ratio), { pixelRatio: ratio });
  }
}

/** Reads the tier colors from tokens.css, so the map follows the theme. */
export function readPinColors(fallback: PinColors): PinColors {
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
  };
}

/** The heading font's real name, which next/font makes up at build time. */
export function signFont(): string {
  return getComputedStyle(document.documentElement).getPropertyValue("--font-sign").trim() || "sans-serif";
}
