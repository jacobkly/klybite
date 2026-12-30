import Link from "next/link";
import type { ReactNode } from "react";
import { VIEWS } from "@/lib/copy";
import { MapIcon, PageIcon, SplitIcon } from "../icons";
import styles from "./place.module.css";

type Props = {
  id: string;
  /** Where the switch is showing. */
  current: "map" | "split" | "page";
  /** On the map page, Map and Split just change the view, so they need no trip to another page. */
  onMap?: () => void;
  onSplit?: () => void;
};

/**
 * Map only, split or the full place page (S5). Wide screens only: the full page hides it with CSS
 * below that, and the map only draws it when a split fits.
 */
export function ViewSwitch({ id, current, onMap, onSplit }: Props) {
  const view = (key: Props["current"], icon: ReactNode, href: string, onPick?: () => void) => {
    const inside = (
      <>
        {icon}
        {VIEWS[key]}
      </>
    );
    if (key === current)
      return (
        <span className={styles.view} aria-current="page">
          {inside}
        </span>
      );
    if (onPick)
      return (
        <button type="button" className={styles.view} onClick={onPick}>
          {inside}
        </button>
      );
    return (
      <Link href={href} className={styles.view} data-full-page={key === "page" || undefined}>
        {inside}
      </Link>
    );
  };

  return (
    <nav aria-label={VIEWS.label} className={styles.views} data-current={current}>
      {view("map", <MapIcon size={16} />, `/map?p=${id}&view=map`, onMap)}
      {view("split", <SplitIcon size={16} />, `/map?p=${id}`, onSplit)}
      {view("page", <PageIcon size={16} />, `/p/${id}`)}
    </nav>
  );
}
