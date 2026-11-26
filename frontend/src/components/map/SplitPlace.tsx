"use client";

import { useEffect, useState } from "react";
import { clientApi } from "@/lib/api-client";
import { MAP, NOT_FOUND_BODY, NOT_FOUND_TITLE, SPLIT, errorLine } from "@/lib/copy";
import { type PlaceBundle, loadPlace } from "@/lib/place-data";
import { PageSkeleton } from "../PageSkeleton";
import { PlaceView } from "../place/PlaceView";
import { ViewSwitch } from "../place/ViewSwitch";
import styles from "./map.module.css";

type Loaded =
  | { id: string; state: "ok"; bundle: PlaceBundle }
  | { id: string; state: "missing" }
  | { id: string; state: "error"; message: string };

/** The whole place page's data, like the page itself loads it. Starts over when the id changes. */
function usePlaceBundle(id: string) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    loadPlace(clientApi, id).then(
      (bundle) => live && setLoaded(bundle ? { id, state: "ok", bundle } : { id, state: "missing" }),
      (err: unknown) => live && setLoaded({ id, state: "error", message: errorLine(err, SPLIT.failed) }),
    );
    return () => {
      live = false;
    };
  }, [id, attempt]);

  const retry = () => {
    setLoaded(null);
    setAttempt((a) => a + 1);
  };
  return { loaded: loaded?.id === id ? loaded : null, retry };
}

type Props = {
  id: string;
  /** Back to the map alone. */
  onMap: () => void;
  now?: Date;
};

/** The place beside the map on wide screens (S5): the full page, condensed to one column. */
export function SplitPlace({ id, onMap, now }: Props) {
  const { loaded, retry } = usePlaceBundle(id);

  return (
    <aside className={styles.split} aria-label={SPLIT.label} aria-busy={loaded === null}>
      <div className={styles.splitBar}>
        <ViewSwitch id={id} current="split" onMap={onMap} />
      </div>
      {/* A new place starts at its top */}
      <div key={id} className={styles.splitBody}>
        {loaded === null && <PageSkeleton variant="narrow" />}
        {loaded?.state === "ok" && <PlaceView bundle={loaded.bundle} now={now} condensed />}
        {loaded?.state === "missing" && (
          <div className={styles.splitNote}>
            <p className={styles.name}>{NOT_FOUND_TITLE}</p>
            <p className={styles.meta}>{NOT_FOUND_BODY}</p>
          </div>
        )}
        {loaded?.state === "error" && (
          <div role="alert" className={styles.splitNote}>
            <p>{loaded.message}</p>
            <button type="button" className={styles.retry} onClick={retry}>
              {MAP.retry}
            </button>
          </div>
        )}
      </div>
    </aside>
  );
}
