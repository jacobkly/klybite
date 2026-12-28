"use client";

import { useId } from "react";
import { Popover } from "@base-ui/react/popover";
import { CLOSED_TAG, MAP, tierWords } from "@/lib/copy";
import type { Tier } from "@/lib/types";
import { ChevronIcon, CloseIcon, InfoIcon } from "../icons";
import { TierBadge } from "../rating/TierBadge";
import styles from "./MapSummary.module.css";
import { ringArcs } from "./rings";

const TIERS: Tier[] = ["A", "B", "C", "D", "NEW"];

/** What everything on the map means, on the map itself. A desktop has room to leave it open. */
export function MapKeyCard({ open, onToggle }: { open: boolean; onToggle: (open: boolean) => void }) {
  const list = useId();
  return (
    <section className={styles.keyPanel} aria-label={MAP.key} data-open={open || undefined}>
      <button
        type="button"
        className={styles.keyHead}
        aria-expanded={open}
        aria-controls={open ? list : undefined}
        onClick={() => onToggle(!open)}
      >
        {MAP.key}
        <ChevronIcon size={18} />
      </button>
      {open && (
        <div id={list} className={styles.keyBody}>
          <KeyList />
        </div>
      )}
    </section>
  );
}

/** The same on phones and tablets, behind a button that floats over the map. */
export function MapKey() {
  return (
    <Popover.Root>
      <Popover.Trigger className={styles.keyButton}>
        <InfoIcon size={18} />
        {MAP.key}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner
          side="top"
          align="start"
          sideOffset={12}
          collisionPadding={12}
          className={styles.keyLayer}
        >
          <Popover.Popup className={styles.keyCard}>
            <Popover.Title className={styles.keyTitle}>{MAP.keyTitle}</Popover.Title>
            <Popover.Close className={styles.keyClose} aria-label={MAP.close}>
              <CloseIcon size={18} />
            </Popover.Close>
            <KeyList />
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

function KeyList() {
  return (
    <ul className={styles.keyList}>
      {TIERS.map((t) => (
        <li key={t}>
          <span className={styles.keySign}>
            <TierBadge tier={t} size="row" />
          </span>
          {tierWords(t)}
        </li>
      ))}
      <li>
        <span className={styles.keySign}>
          <RingSign />
        </span>
        {MAP.keyRing}
      </li>
      <li>
        <span className={styles.keySign}>
          <span className={styles.keyClosed}>{CLOSED_TAG}</span>
        </span>
        {MAP.keyClosed}
      </li>
    </ul>
  );
}

/** A small ring like the ones on the map. */
function RingSign() {
  return (
    <svg viewBox="0 0 36 36" width={36} height={36} aria-hidden="true" className={styles.ring}>
      {ringArcs({ A: 6, B: 2, C: 1, D: 1, NEW: 0 }).map(({ key, from, to }) => (
        <circle
          key={key}
          data-tier={key}
          cx={18}
          cy={18}
          r={14}
          pathLength={100}
          strokeDasharray={`${(to - from) * 100 - 2.5} 100`}
          strokeDashoffset={-from * 100}
          transform="rotate(-90 18 18)"
        />
      ))}
    </svg>
  );
}
