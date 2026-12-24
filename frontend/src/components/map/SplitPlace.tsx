"use client";

import Link from "next/link";
import { type Ref, useEffect, useState } from "react";
import { clientApi } from "@/lib/api-client";
import { MAP, NOT_FOUND_BODY, NOT_FOUND_TITLE, SPLIT, VIEWS, errorLine } from "@/lib/copy";
import { type PlaceBundle, loadPlace } from "@/lib/place-data";
import { BackIcon, PageIcon } from "../icons";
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
  ref?: Ref<HTMLElement>;
  /** Back to the map alone. */
  onMap: () => void;
  /** Set when it lies over the map's own panel instead of beside the map. Says what's under it. */
  back?: string;
  now?: Date;
};

/**
 * A place without leaving the map (S5): the full page, condensed to one column. A wide screen has it
 * beside the map. A smaller desktop has it over the panel on the left, with a way back.
 */
export function SplitPlace({ id, ref, onMap, back, now }: Props) {
  const { loaded, retry } = usePlaceBundle(id);

  return (
    <aside
      ref={ref}
      tabIndex={-1}
      className={styles.split}
      data-over={back !== undefined || undefined}
      aria-label={SPLIT.label}
      aria-busy={loaded === null}
    >
      <div className={styles.splitBar}>
        {back === undefined ? (
          <ViewSwitch id={id} current="split" onMap={onMap} />
        ) : (
          <>
            <button type="button" className={styles.splitLink} onClick={onMap}>
              <BackIcon size={18} />
              {back}
            </button>
            <Link href={`/p/${id}`} className={styles.splitLink} data-full-page>
              <PageIcon size={16} />
              {VIEWS.page}
            </Link>
          </>
        )}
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
