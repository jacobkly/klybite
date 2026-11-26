"use client";

import { useEffect } from "react";
import { SiteHeader } from "@/components/SiteHeader";
import styles from "@/components/NotFoundView.module.css";
import { isBusy } from "@/lib/api";
import { BUSY_RETRY_MS } from "@/lib/config";
import { ERROR_PAGE } from "@/lib/copy";

type Props = { error: unknown; retry: () => void };

/**
 * Any page that throws lands here. A 429 says Klybite is busy and tries again on its own, since the
 * API asked us to wait. Anything else offers a retry and leaves it to the person.
 */
export default function ErrorPage({ error, retry }: Props) {
  const busy = isBusy(error);

  useEffect(() => {
    if (!busy) return;
    const timer = setTimeout(retry, BUSY_RETRY_MS);
    return () => clearTimeout(timer);
  }, [busy, error, retry]);

  return (
    <>
      <SiteHeader />
      <main id="main">
        <div className={styles.wrap} role={busy ? "status" : "alert"}>
          <h1 className={styles.title}>{busy ? ERROR_PAGE.busyTitle : ERROR_PAGE.title}</h1>
          <p className={styles.body}>{busy ? ERROR_PAGE.busyBody : ERROR_PAGE.body}</p>
          <button type="button" className={styles.retry} onClick={retry}>
            {ERROR_PAGE.retry}
          </button>
        </div>
      </main>
    </>
  );
}
