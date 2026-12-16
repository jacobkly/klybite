import type { ReactNode } from "react";
import { staleBanner } from "@/lib/copy";
import { SiteHeader } from "../SiteHeader";
import { InfoIcon } from "../icons";
import styles from "./MapShell.module.css";

/**
 * The page around the live map: the site header, a heading for screen readers, and the
 * stale data banner, which names the counties in `stale`. Used by `/map` and by the desktop home.
 */
export function MapShell({ title, stale, children }: { title: string; stale: string[]; children: ReactNode }) {
  return (
    <div className={styles.shell}>
      <SiteHeader current="map" map />
      <main id="main" className={styles.main}>
        <h1 className="visually-hidden">{title}</h1>
        {stale.length > 0 && (
          <p role="status" className={styles.stale}>
            <InfoIcon size={16} />
            {staleBanner(stale)}
          </p>
        )}
        {children}
      </main>
    </div>
  );
}

/** The map's spot on the page while its code loads. */
export function MapPlaceholder() {
  return <div className={styles.placeholder} />;
}
