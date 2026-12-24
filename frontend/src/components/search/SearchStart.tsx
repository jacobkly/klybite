"use client";

import Link from "next/link";
import { useId } from "react";
import { HOME, SEARCH } from "@/lib/copy";
import { WAYS_IN } from "@/lib/ways-in";
import { ChevronIcon, ClockIcon } from "../icons";
import { forgetSearches, useRecentSearches } from "./recent-searches";
import styles from "./SearchView.module.css";

/** What search shows before anything is typed: this device's last searches, then some ways in. */
export function SearchStart({ onPick }: { onPick: (query: string) => void }) {
  const recent = useRecentSearches();
  const recentId = useId();

  return (
    <div className={styles.start}>
      {recent.length > 0 && (
        <section className={styles.recent}>
          <div className={styles.recentHead}>
            <h2 id={recentId} className={styles.heading}>
              {SEARCH.recent}
            </h2>
            <button type="button" className={styles.textButton} aria-label={SEARCH.clearRecent} onClick={forgetSearches}>
              {SEARCH.clearShort}
            </button>
          </div>
          <ul aria-labelledby={recentId}>
            {recent.map((q) => (
              <li key={q}>
                <button type="button" className={styles.recentItem} onClick={() => onPick(q)}>
                  <ClockIcon size={18} />
                  <span>{q}</span>
                </button>
              </li>
            ))}
          </ul>
          <p className={styles.quiet}>{SEARCH.recentPrivate}</p>
        </section>
      )}

      <section className={styles.ways}>
        <h2 className={styles.heading}>
          {SEARCH.waysIn}
        </h2>
        <nav aria-label={HOME.explore}>
          <ul>
            {WAYS_IN.map(({ label, href }) => (
              <li key={href}>
                <Link href={href} className={styles.way}>
                  {label}
                  <ChevronIcon size={20} />
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </section>
    </div>
  );
}
