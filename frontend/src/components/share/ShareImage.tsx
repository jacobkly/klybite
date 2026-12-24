// The link preview picture for a place, drawn by next/og. Inline styles and flexbox only,
// since that's all the renderer supports. Colors match tokens.css.
import type { ReactNode } from "react";
import { DEFAULT_COLORS } from "@/components/map/layers";
import { SHARE, attributionLine, closureLine, isLetter, unlistedTitle } from "@/lib/copy";
import type { ShareCard } from "@/lib/share";

const INK = "#14171b";
const INK_2 = "#4a5159";
const PANEL = "#f0f2f3";
const BADGE = 248;
const SIDE = 72;
/** Overpass sits high in its line. This share of the letter's size puts it in the middle of its tile. */
const NUDGE = 0.13;

/** Long names get smaller, then cut, so they never run off the card. */
export function fitName(name: string): { text: string; size: number } {
  const text = name.length > 56 ? `${name.slice(0, 55).trimEnd()}…` : name;
  return { text, size: text.length > 40 ? 52 : text.length > 24 ? 60 : 72 };
}

function Badge({ tier }: { tier: ShareCard["tier"] }) {
  const box = {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    flex: "none",
    width: BADGE,
    height: BADGE,
    borderRadius: BADGE * 0.29,
  } as const;
  if (isLetter(tier)) {
    return (
      <div style={{ ...box, background: DEFAULT_COLORS[tier], color: DEFAULT_COLORS[`on${tier}`], paddingTop: 180 * NUDGE, fontSize: 180, fontWeight: 800, lineHeight: 1 }}>
        {tier}
      </div>
    );
  }
  // NEW and UNRATED: a dash, never a letter
  return (
    <div style={{ ...box, background: DEFAULT_COLORS.NEW }}>
      <div style={{ width: BADGE * 0.38, height: 24, borderRadius: 12, background: DEFAULT_COLORS.onNEW }} />
    </div>
  );
}

type Banner = { text: string; background: string; color: string };

/** One line across the top. A closure always wins. */
function bannerFor(card: ShareCard): Banner | null {
  if (card.closed) return { text: closureLine(null), background: DEFAULT_COLORS.closure, color: "#ffffff" };
  if (card.unlisted) return { text: unlistedTitle(card.county), background: PANEL, color: INK };
  return null;
}

function Frame({
  children,
  counties,
  banner = null,
}: {
  children: ReactNode;
  counties: string[];
  banner?: Banner | null;
}) {
  return (
    <div style={{ display: "flex", flexDirection: "column", width: "100%", height: "100%", background: "#ffffff", fontFamily: "Overpass", fontWeight: 500 }}>
      {banner && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            height: 76,
            padding: `0 ${SIDE}px`,
            background: banner.background,
            color: banner.color,
            fontSize: 32,
            fontWeight: 800,
          }}
        >
          {banner.text}
        </div>
      )}
      <div style={{ display: "flex", flex: 1, alignItems: "center", gap: 64, padding: `0 ${SIDE}px` }}>{children}</div>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          height: 92,
          padding: `0 ${SIDE}px`,
          background: PANEL,
          color: INK_2,
          fontSize: 26,
        }}
      >
        <div style={{ color: INK, fontSize: 36, fontWeight: 800, letterSpacing: -0.5 }}>Klybite</div>
        <div>{attributionLine(null, counties)}</div>
      </div>
    </div>
  );
}

export function ShareImage({ card }: { card: ShareCard }) {
  const name = fitName(card.name);
  return (
    <Frame counties={[card.county]} banner={bannerFor(card)}>
      <Badge tier={card.tier} />
      <div style={{ display: "flex", flexDirection: "column", flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: name.size, fontWeight: 800, lineHeight: 1.05, color: INK, letterSpacing: -1.5 }}>{name.text}</div>
        {card.where && <div style={{ marginTop: 12, fontSize: 30, color: INK_2 }}>{card.where}</div>}
        <div style={{ marginTop: 36, fontSize: 40, fontWeight: 800, color: INK }}>{card.tierLine}</div>
        {card.official && <div style={{ marginTop: 8, fontSize: 32, color: INK }}>{card.official}</div>}
        {card.last && <div style={{ marginTop: 8, fontSize: 28, color: INK_2 }}>{card.last}</div>}
      </div>
    </Frame>
  );
}

/** When the place can't be loaded: just the name of the site. */
export function BrandImage() {
  return (
    <Frame counties={[]}>
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div style={{ fontSize: 120, fontWeight: 800, color: INK, letterSpacing: -3 }}>Klybite</div>
        <div style={{ fontSize: 36, color: INK_2 }}>{SHARE.image}</div>
      </div>
    </Frame>
  );
}
