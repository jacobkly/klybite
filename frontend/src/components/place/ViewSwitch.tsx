import Link from "next/link";
import type { ReactNode } from "react";
import { VIEWS } from "@/lib/copy";
import { MapIcon, PageIcon, SplitIcon } from "../icons";
import styles from "./place.module.css";

type Props = {
  id: string;
  /** Where the switch is showing. */
  current: "split" | "page";
  /** In the split, Map just closes the place, so it needs no trip to another page. */
  onMap?: () => void;
};

/**
 * Map only, split or the full place page (S5). Wide screens only: the full page hides it with CSS
 * below that, and the split never shows on smaller screens.
 */
export function ViewSwitch({ id, current, onMap }: Props) {
  const here = (label: string, icon: ReactNode) => (
    <span className={styles.view} aria-current="page">
      {icon}
      {label}
    </span>
  );

  return (
    <nav aria-label={VIEWS.label} className={styles.views} data-current={current}>
      {onMap ? (
        <button type="button" className={styles.view} onClick={onMap}>
          <MapIcon size={16} />
          {VIEWS.map}
        </button>
      ) : (
        <Link href={`/map?p=${id}&view=map`} className={styles.view}>
          <MapIcon size={16} />
          {VIEWS.map}
        </Link>
      )}
      {current === "split" ? (
        here(VIEWS.split, <SplitIcon size={16} />)
      ) : (
        <Link href={`/map?p=${id}`} className={styles.view}>
          <SplitIcon size={16} />
          {VIEWS.split}
        </Link>
      )}
      {current === "page" ? (
        here(VIEWS.page, <PageIcon size={16} />)
      ) : (
        <Link href={`/p/${id}`} className={styles.view} data-full-page>
          <PageIcon size={16} />
          {VIEWS.page}
        </Link>
      )}
    </nav>
  );
}
