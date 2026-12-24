"use client";

import { useRef } from "react";
import { Popover } from "@base-ui/react/popover";
import { CLOSED_TAG, MAP, tierWords } from "@/lib/copy";
import type { Tier } from "@/lib/types";
import { CloseIcon, InfoIcon } from "../icons";
import { TierBadge } from "../rating/TierBadge";
import styles from "./MapSummary.module.css";
import { ringArcs } from "./rings";

const TIERS: Tier[] = ["A", "B", "C", "D", "NEW"];

/** What everything on the map means. A round button over the map, or a line in the desktop panel. */
export function MapKey({ inPanel = false }: { inPanel?: boolean }) {
  const trigger = useRef<HTMLButtonElement>(null);
  return (
    <Popover.Root>
      <Popover.Trigger ref={trigger} className={inPanel ? styles.keyLine : styles.keyButton}>
        <InfoIcon size={18} />
        {MAP.key}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner
          // Beside the whole panel, not over it
          anchor={inPanel ? () => trigger.current?.closest("section") ?? trigger.current : undefined}
          side={inPanel ? "right" : "top"}
          align={inPanel ? "end" : "start"}
          sideOffset={inPanel ? 28 : 12}
          collisionPadding={12}
          className={styles.keyLayer}
        >
          <Popover.Popup className={styles.keyCard}>
            <Popover.Title className={styles.keyTitle}>{MAP.keyTitle}</Popover.Title>
            <Popover.Close className={styles.keyClose} aria-label={MAP.close}>
              <CloseIcon size={18} />
            </Popover.Close>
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
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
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
