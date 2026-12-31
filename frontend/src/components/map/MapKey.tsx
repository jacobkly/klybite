"use client";

import { useId } from "react";
import { Popover } from "@base-ui/react/popover";
import { CLOSED_TAG, MAP, tierWords } from "@/lib/copy";
import type { Tier } from "@/lib/types";
import { ChevronIcon, CloseIcon, InfoIcon } from "../icons";
import { TierBadge } from "../rating/TierBadge";
import styles from "./MapSummary.module.css";
import { RingSign } from "./RingSign";

type Borders = {
  borders: boolean;
  onBorders: (on: boolean) => void;
  /** The map shows the border of a county we're working on. */
  inProgress?: boolean;
};

const TIERS: Tier[] = ["A", "B", "C", "D", "NEW"];

/** What everything on the map means, on the map itself. A desktop has room to leave it open. */
export function MapKeyCard({
  open,
  onToggle,
  ...borders
}: { open: boolean; onToggle: (open: boolean) => void } & Borders) {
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
          <KeyList inProgress={borders.borders && borders.inProgress} />
          <BordersSwitch {...borders} />
        </div>
      )}
    </section>
  );
}

/** The same on phones and tablets, behind a button that floats over the map. */
export function MapKey(borders: Borders) {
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
            <KeyList inProgress={borders.borders && borders.inProgress} />
            <BordersSwitch {...borders} />
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

function BordersSwitch({ borders, onBorders }: Borders) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={borders}
      className={styles.keySwitch}
      onClick={() => onBorders(!borders)}
    >
      <span className={styles.keyTrack} aria-hidden="true" />
      {MAP.borders}
    </button>
  );
}

function KeyList({ inProgress }: Pick<Borders, "inProgress">) {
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
          <RingSign mix={{ A: 6, B: 2, C: 1, D: 1, NEW: 0 }} />
        </span>
        {MAP.keyRing}
      </li>
      <li>
        <span className={styles.keySign}>
          <span className={styles.keyClosed}>{CLOSED_TAG}</span>
        </span>
        {MAP.keyClosed}
      </li>
      {inProgress && (
        <li>
          <span className={styles.keySign}>
            <span className={styles.keyInProgress} />
          </span>
          {MAP.keyInProgress}
        </li>
      )}
    </ul>
  );
}
