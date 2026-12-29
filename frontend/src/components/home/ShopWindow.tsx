"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { HOME, seeWhy } from "@/lib/copy";
import { displayName } from "@/lib/format";
import type { FeedItem } from "@/lib/lists";
import { ratingFromSummary } from "@/lib/place";
import type { Tier } from "@/lib/types";
import { useMedia } from "@/lib/use-media";
import { LogoMark } from "../icons";
import { Sign } from "../rating/Sign";
import { Awning } from "../shop/Awning";
import type { ShopTone } from "../shop/tones";
import styles from "./ShopWindow.module.css";

const FLIP_EVERY = 4500;
const TONES = ["A", "B", "C", "D", "NEW"] as const;

/** Which place is on each side of the sign, and how many times it has turned. Even turns show the first side. */
type Turning = { sides: [number, number]; turn: number };

const showing = (s: Turning) => s.sides[s.turn % 2]!;

/** Puts a place on the hidden side and turns the sign over. */
function turnTo(s: Turning, to: number): Turning {
  if (to === showing(s)) return s;
  const turn = s.turn + 1;
  return { turn, sides: turn % 2 === 0 ? [to, s.sides[1]] : [s.sides[0], to] };
}

/**
 * A drawn shop with a real place's sign in the window. It flips between a few of them, and the
 * awning and the light take each rating's color. Without the script, or with reduced motion, it's
 * one still sign.
 */
export function ShopWindow({ places, now }: { places: FeedItem[]; now: number }) {
  const [sign, setSign] = useState<Turning>({ sides: [0, 1], turn: 0 });
  const [paused, setPaused] = useState(false);
  const [held, setHeld] = useState(false);
  const still = useMedia("(prefers-reduced-motion: reduce)");

  const count = places.length;
  const at = showing(sign);
  const place = places[at];
  const tone = (place?.klybite.tier ?? "NEW") as ShopTone;
  const playing = count > 1 && !paused && !held && !still;

  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => {
      if (!document.hidden) setSign((s) => turnTo(s, (showing(s) + 1) % count));
    }, FLIP_EVERY);
    return () => clearInterval(timer);
  }, [playing, count]);

  // The sign waits while someone points at it
  const hold = { onPointerEnter: () => setHeld(true), onPointerLeave: () => setHeld(false) };

  return (
    <figure className={styles.shop} data-tone={tone}>
      <div className={styles.front} {...hold}>
        <p className={styles.fascia}>
          <span>{place ? displayName(place) : "Klybite"}</span>
        </p>
        <div className={styles.glass} aria-hidden="true">
          <Light />
          <Inside />
        </div>
        <div className={styles.door} aria-hidden="true">
          <div className={styles.pane}>
            <Light />
            <LogoMark width={56} height={56} className={styles.mark} />
          </div>
          <span className={styles.handle} />
        </div>
        <Awning tone={tone} tones={TONES} className={styles.awning} />
        <Pot />
        <Pot />
        <div className={styles.hang}>
          {place ? (
            <div className={styles.flip} style={{ transform: `rotateY(${sign.turn * 180}deg)` }}>
              {sign.sides.map((index, side) => {
                const front = side === sign.turn % 2;
                const p = places[index];
                return p ? (
                  <div key={side} className={styles.side} inert={!front} aria-hidden={!front || undefined}>
                    <Sign rating={ratingFromSummary(p)} hung now={new Date(now)} />
                  </div>
                ) : null;
              })}
            </div>
          ) : (
            <div className={styles.note}>
              <p>{HOME.noSignTitle}</p>
              <p>{HOME.noSign}</p>
            </div>
          )}
        </div>
      </div>
      <div className={styles.pavement} aria-hidden="true" />

      {count > 1 && (
        <div className={styles.controls}>
          <div role="group" aria-label={HOME.pickSign} className={styles.picks}>
            {places.map((p, i) => (
              <button
                key={p.id}
                type="button"
                className={styles.pick}
                data-tone={p.klybite.tier}
                aria-pressed={i === at}
                aria-label={`${p.klybite.tier}, ${displayName(p)}`}
                onClick={() => {
                  setPaused(true);
                  setSign((s) => turnTo(s, i));
                }}
              >
                {p.klybite.tier}
              </button>
            ))}
          </div>
          {!still && (
            <button type="button" className={styles.play} onClick={() => setPaused(!paused)}>
              {paused ? HOME.play : HOME.pause}
            </button>
          )}
        </div>
      )}

      {place && (
        <figcaption className={styles.caption}>
          {/* This follows the sign, so the sign also waits while the link has focus */}
          <Link
            href={`/p/${place.id}`}
            className={styles.why}
            onFocus={() => setHeld(true)}
            onBlur={() => setHeld(false)}
            {...hold}
          >
            {seeWhy(displayName(place), place.klybite.tier as Tier)}
          </Link>
          <p>{HOME.windowNote}</p>
        </figcaption>
      )}
    </figure>
  );
}

/** A layer for each rating's color. The one in use fades in. */
function Light() {
  return TONES.map((t) => <span key={t} className={styles.tone} data-tone={t} />);
}

/** A round bush in a box. */
function Pot() {
  return (
    <svg className={styles.pot} viewBox="0 0 80 96" aria-hidden="true">
      <path className={styles.leaves} d="M18 62a15 15 0 0 1-7-27A17 17 0 0 1 25 12a18 18 0 0 1 31 0A17 17 0 0 1 69 35a15 15 0 0 1-7 27Z" />
      <path className={styles.box} d="M12 58h56l-5 34q-.6 4-5 4H22q-4.4 0-5-4Z" />
    </svg>
  );
}

/** Two tables with something hot on them, under their lamps. */
function Inside() {
  return (
    <svg className={styles.inside} viewBox="0 0 640 400" preserveAspectRatio="xMidYMax slice">
      <path className={styles.glow} d="M92 118 26 400H158ZM548 118 482 400H614Z" />
      <path
        className={styles.lamps}
        d="M91 0h2v82h-2zM547 0h2v82h-2zM56 118a36 36 0 0 1 72 0ZM512 118a36 36 0 0 1 72 0Z"
      />
      <g className={styles.tables}>
        <path d="M0 318H640V400H0Z" />
        <path d="M34 296h74a37 26 0 0 1-74 0ZM52 318h38v-6H52ZM536 296h74a37 26 0 0 1-74 0ZM554 318h38v-6h-38Z" />
        <path d="M140 318v-58q0-8 6-12v-20h14v20q6 4 6 12v58ZM474 318v-46q0-8 5-11v-17h12v17q5 3 5 11v46Z" />
      </g>
      <path
        className={styles.steam}
        d="M56 282q-9-13 0-25t0-25M74 282q-9-13 0-25t0-25M558 282q-9-13 0-25t0-25M576 282q-9-13 0-25t0-25"
      />
      <path className={styles.shine} d="M418 0h70L318 400h-70ZM512 0h22L364 400h-22Z" />
    </svg>
  );
}
