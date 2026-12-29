"use client";

import { useId, useState } from "react";
import { clientApi } from "@/lib/api-client";
import { PLACE, SEVERITY, errorLine } from "@/lib/copy";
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
 * Each visit is its own panel. The newest one starts open and the rest fold. A few show at first.
 * The button shows the rest of what's here, then loads older pages.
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

  if (rows.length === 0) return <p className={styles.empty}>{PLACE.noInspections}</p>;

  return (
    <>
      <ol className={styles.list}>
        {shown.map((row, i) => (
          <InspectionItem key={row.id} inspection={row} county={county} open={i === 0} />
        ))}
      </ol>
      {failed && <p role="alert" className={styles.error}>{failed}</p>}
      {(cursor || shown.length < rows.length) && (
        <button type="button" className={styles.more} onClick={more} disabled={busy} aria-busy={busy}>
          {busy ? "Loading…" : PLACE.older}
        </button>
      )}
    </>
  );
}

function InspectionItem({ inspection: x, county, open }: { inspection: Inspection; county: string; open: boolean }) {
  const titleId = useId();
  const closed = x.closed_business || x.result === "closed";
  const critical = x.violations.filter(isCritical).length;
  const minor = x.violations.length - critical;

  const top = (
    <>
      <span id={titleId} className={styles.title}>
        <span className={`${styles.date} num`}>{formatDate(x.date)}</span>
        <span className="visually-hidden">, </span>
        <span>{inspectionType(x.type)}</span>
      </span>
      <span className={styles.result}>
        {x.native_result && <span className={styles.native}>{x.native_result}</span>}
        <Points inspection={x} />
        {closed && <ClosedTag />}
      </span>
    </>
  );
  const called = x.native_type && (
    <p className={styles.note}>
      {county} lists this as {x.native_type}.
    </p>
  );

  // Nothing to open when nothing was found
  if (x.violations.length === 0) {
    return (
      <li className={styles.item} aria-labelledby={titleId}>
        <div className={styles.summary}>
          {top}
          <span className={styles.clear}>{PLACE.noViolations}</span>
        </div>
        {called && <div className={styles.detail}>{called}</div>}
      </li>
    );
  }

  return (
    <li className={styles.item} aria-labelledby={titleId}>
      <details open={open}>
        <summary className={styles.summary}>
          {top}
          <span className={styles.counts}>
            {critical > 0 && (
              <span className={styles.critical}>
                <CriticalIcon size={18} />
                {critical} {SEVERITY.critical.toLowerCase()}
              </span>
            )}
            {minor > 0 && (
              <span className={styles.minor}>
                <MinorIcon size={18} />
                {minor} {SEVERITY.minor.toLowerCase()}
              </span>
            )}
          </span>
          <ChevronIcon size={20} className={styles.chevron} />
        </summary>

        <div className={styles.detail}>
          <ul className={styles.violations}>
            {/* The ones that matter most come first */}
            {[...x.violations]
              .sort((a, b) => Number(isCritical(b)) - Number(isCritical(a)))
              .map((v, i) => (
                <ViolationItem key={`${v.code}-${i}`} v={v} />
              ))}
          </ul>
          {called}
        </div>
      </details>
    </li>
  );
}

const isCritical = (v: Violation) => v.severity === "critical";

/** "18 points, 5 red and 13 blue", or "93 out of 100", as the county scored it. */
function Points({ inspection: x }: { inspection: Inspection }) {
  if (x.score === null || x.score === undefined) return null;
  if (x.score_direction === "higher_better") return <span className="num">{x.score} out of 100</span>;
  const split = x.score !== 0 && x.red_points !== null && x.blue_points !== null;
  return (
    <span className="num">
      {x.score} {x.score === 1 ? "point" : "points"}
      {split && `, ${x.red_points} red and ${x.blue_points} blue`}
    </span>
  );
}

function ViolationItem({ v }: { v: Violation }) {
  const critical = isCritical(v);
  const facts = [
    critical ? SEVERITY.critical : SEVERITY.minor,
    v.points !== null && v.points !== undefined ? `${v.points} ${v.points === 1 ? "point" : "points"}` : null,
    v.code ? `Code ${v.code}` : null,
  ].filter(Boolean);

  return (
    <li className={`${styles.violation} ${critical ? styles.critical : styles.minor}`}>
      {critical ? <CriticalIcon size={20} /> : <MinorIcon size={20} />}
      <div>
        <p className={styles.facts}>{facts.join(" · ")}</p>
        <p className={styles.words}>{v.original_text}</p>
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
