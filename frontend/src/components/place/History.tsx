"use client";

import { useId, useState } from "react";
import { clientApi } from "@/lib/api-client";
import { PLAIN_PENDING, SEVERITY, errorLine } from "@/lib/copy";
import { formatDate, inspectionType } from "@/lib/format";
import type { Inspection, InspectionPage, Violation } from "@/lib/types";
import { ChevronIcon, CriticalIcon, MinorIcon } from "../icons";
import { ClosedTag } from "../rating/Closure";
import styles from "./History.module.css";

type Loader = (cursor: string) => Promise<InspectionPage>;

/** Enough to see a pattern without burying the rest of the page. */
const FIRST = 5;

const MORE_FAILED = "Couldn't load more. Try again.";

/**
 * Inspection history, newest first. Every result is shown as the county published it.
 * The newest one starts open and the rest fold. A few show at first. The button shows the rest
 * of what's here, then loads older pages.
 */
export function History({
  placeId,
  county,
  initial,
  load,
}: {
  placeId: string;
  county: string;
  initial: InspectionPage;
  load?: Loader;
}) {
  const [rows, setRows] = useState<Inspection[]>(initial.data);
  const [cursor, setCursor] = useState<string | null>(initial.next_cursor);
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState(false);
  /** What to say when the last load failed, or null. */
  const [failed, setFailed] = useState<string | null>(null);

  const shown = all ? rows : rows.slice(0, FIRST);

  async function more() {
    if (shown.length < rows.length) {
      setAll(true);
      return;
    }
    if (!cursor) return;
    setBusy(true);
    setFailed(null);
    try {
      const page = await (load ?? ((c: string) => clientApi.placeInspections(placeId, c)))(cursor);
      const seen = new Set(rows.map((r) => r.id));
      const fresh = page.data.filter((r) => !seen.has(r.id));
      setRows((prev) => [...prev, ...fresh]);
      // A page with nothing new means we've reached the end, even if it offers a cursor.
      setCursor(fresh.length > 0 ? page.next_cursor : null);
    } catch (err) {
      setFailed(errorLine(err, MORE_FAILED));
    } finally {
      setBusy(false);
    }
  }

  if (rows.length === 0) return <p className={styles.empty}>No inspections on record.</p>;

  return (
    <>
      <ol className={styles.list}>
        {shown.map((row, i) => (
          <InspectionItem key={row.id} inspection={row} county={county} open={i === 0} />
        ))}
      </ol>
      {failed && <p className={styles.error}>{failed}</p>}
      {(cursor || shown.length < rows.length) && (
        <button type="button" className={styles.more} onClick={more} disabled={busy} aria-busy={busy}>
          {busy ? "Loading…" : "Show older inspections"}
        </button>
      )}
    </>
  );
}

function InspectionItem({ inspection: x, county, open }: { inspection: Inspection; county: string; open: boolean }) {
  const titleId = useId();
  const closed = x.closed_business || x.result === "closed";
  const hasScore = x.score !== null && x.score !== undefined;
  const pending = x.violations.some((v) => !v.plain);

  return (
    <li className={styles.item} aria-labelledby={titleId}>
      <details open={open}>
        <summary className={styles.summary}>
          <span className={styles.when}>
            <span id={titleId} className={styles.title}>
              <span className="num">{formatDate(x.date)}</span>
              <span className="visually-hidden">, </span>
              <span className={styles.kind}>{inspectionType(x.type)}</span>
            </span>
            <span className={styles.result}>
              {x.native_result && <span className={resultClass(x.result)}>{x.native_result}</span>}
              {closed && <ClosedTag />}
            </span>
          </span>
          <span className={`${styles.points} num`}>
            {hasScore && (
              <>
                <span>{x.score} points</span>
                {x.red_points !== null && x.blue_points !== null && (
                  <span className={styles.split}>
                    {x.red_points} red, {x.blue_points} blue
                  </span>
                )}
              </>
            )}
          </span>
          <ChevronIcon size={16} className={styles.chevron} />
        </summary>

        <div className={styles.detail}>
          {x.violations.length === 0 && <p className={styles.official}>No violations recorded.</p>}
          {x.violations.length > 0 && (
            <ul className={styles.violations}>
              {x.violations.map((v, i) => (
                <ViolationItem key={`${v.code}-${i}`} v={v} />
              ))}
            </ul>
          )}
          {pending && <p className={styles.note}>{PLAIN_PENDING}</p>}
          {x.native_type && (
            <p className={styles.note}>
              {county} lists this as {x.native_type}.
            </p>
          )}
        </div>
      </details>
    </li>
  );
}

function ViolationItem({ v }: { v: Violation }) {
  const critical = v.severity === "critical";
  const facts = [
    critical ? SEVERITY.critical : SEVERITY.minor,
    v.points !== null && v.points !== undefined ? `${v.points} ${v.points === 1 ? "point" : "points"}` : null,
    v.code ? `Code ${v.code}` : null,
  ].filter(Boolean);

  return (
    <li className={`${styles.violation} ${critical ? styles.critical : styles.minor}`}>
      {critical ? <CriticalIcon size={16} /> : <MinorIcon size={16} />}
      <div>
        <p className={styles.facts}>{facts.join(" · ")}</p>
        <p>{v.original_text}</p>
        {v.plain && (v.plain.title || v.plain.explanation) && (
          <p className={styles.plain}>
            {v.plain.title && <strong>{v.plain.title}. </strong>}
            {v.plain.explanation}
          </p>
        )}
      </div>
    </li>
  );
}

function resultClass(result: string | null | undefined): string {
  if (result === "pass") return styles.pass;
  if (result === "fail" || result === "closed") return styles.fail;
  return styles.neutral;
}
