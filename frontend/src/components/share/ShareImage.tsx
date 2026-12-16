// The link preview picture for a place, drawn by next/og. Inline styles and flexbox only,
// since that's all the renderer supports. Colors match tokens.css.
import type { ReactNode } from "react";
import { DEFAULT_COLORS } from "@/components/map/layers";
import { SHARE, attributionLine, closureLine, isLetter, unlistedTitle } from "@/lib/copy";
import type { ShareCard } from "@/lib/share";

const INK = "#111418";
const INK_2 = "#4b5260";
const INK_3 = "#6b7280";
const HAIRLINE = "#e6e8eb";
const BADGE = 248;
const SIDE = 72;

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
    borderRadius: BADGE * 0.28,
  } as const;
  if (isLetter(tier)) {
    return (
      <div style={{ ...box, background: DEFAULT_COLORS[tier], color: DEFAULT_COLORS.onTier, fontSize: 180 }}>
        {tier}
      </div>
    );
  }
  // NEW and UNRATED: the hollow mark, never a letter
  return (
    <div style={{ ...box, background: DEFAULT_COLORS.neutralSoft, border: `8px solid ${DEFAULT_COLORS.neutral}` }}>
      <div style={{ width: BADGE * 0.38, height: 12, borderRadius: 6, background: DEFAULT_COLORS.neutral }} />
    </div>
  );
}

type Banner = { text: string; background: string; color: string };

/** One line across the top. A closure always wins. */
function bannerFor(card: ShareCard): Banner | null {
  if (card.closed) return { text: closureLine(null), background: DEFAULT_COLORS.closure, color: "#ffffff" };
  if (card.unlisted) return { text: unlistedTitle(card.county), background: DEFAULT_COLORS.neutralSoft, color: INK };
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
    <div style={{ display: "flex", flexDirection: "column", width: "100%", height: "100%", background: "#ffffff" }}>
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
          borderTop: `2px solid ${HAIRLINE}`,
          color: INK_3,
          fontSize: 26,
        }}
      >
        <div style={{ color: INK, fontSize: 34, letterSpacing: -0.5 }}>Klybite</div>
        <div>{attributionLine(null, counties)}</div>
      </div>
    </div>
  );
}

export function ShareImage({ card }: { card: ShareCard }) {
  const name = fitName(card.name);
  const tierColor = isLetter(card.tier) ? DEFAULT_COLORS[card.tier] : INK_2;
  return (
    <Frame counties={[card.county]} banner={bannerFor(card)}>
      <Badge tier={card.tier} />
      <div style={{ display: "flex", flexDirection: "column", flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: name.size, lineHeight: 1.1, color: INK, letterSpacing: -1 }}>{name.text}</div>
        {card.where && <div style={{ marginTop: 12, fontSize: 30, color: INK_2 }}>{card.where}</div>}
        <div style={{ marginTop: 36, fontSize: 38, color: tierColor }}>{card.tierLine}</div>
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
        <div style={{ fontSize: 96, color: INK, letterSpacing: -2 }}>Klybite</div>
        <div style={{ fontSize: 36, color: INK_2 }}>{SHARE.image}</div>
      </div>
    </Frame>
  );
}
