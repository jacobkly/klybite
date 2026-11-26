"use client";

import { type ReactNode, useEffect, useId, useMemo, useRef, useState } from "react";
import { CLEAR_FILTERS, FILTERS, isLetter, showPlaces, tierName } from "@/lib/copy";
import {
  type Dim,
  type Facts,
  type Filters,
  NONE,
  NO_FILTERS,
  WITHIN,
  type Within,
  activeCount,
  countOptions,
  optionsIn,
  setClosed,
  setWithin,
  toggle,
} from "@/lib/filters";
import { typeLabel } from "@/lib/format";
import type { Tier } from "@/lib/types";
import { CloseIcon } from "../icons";
import { TierBadge } from "../rating/TierBadge";
import styles from "./FilterSheet.module.css";

type Props = {
  /** What's on now. The sheet works on a copy until "Show places" is pressed. */
  value: Filters;
  /** The places being filtered, so every option can show a count. */
  items: readonly Facts[];
  /** The filters this screen can use. */
  dims: readonly Dim[];
  /** Official labels by rank, exactly as the health department publishes them. */
  officialLabels: Record<string, string>;
  onApply: (next: Filters) => void;
  onClose: () => void;
  now?: Date;
};

/**
 * Filters (S4). A bottom sheet on phones and a panel on bigger screens, with a count on every
 * option. Mount it to open it. It's a modal dialog, so focus stays inside and Escape closes it.
 */
export function FilterSheet({ value, items, dims, officialLabels, onApply, onClose, now }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [draft, setDraft] = useState(value);
  const present = useMemo(() => optionsIn(items), [items]);
  const counts = useMemo(() => countOptions(items, draft, now), [items, draft, now]);
  const has = (d: Dim) => dims.includes(d);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog || dialog.open) return;
    if (typeof dialog.showModal === "function") dialog.showModal();
    else dialog.setAttribute("open", "");
  }, []);

  const tierText = (t: Tier) => (isLetter(t) ? tierName(t) : t === "NEW" ? FILTERS.tierNew : FILTERS.tierUnrated);
  const officialText = (v: string) => (v === NONE ? FILTERS.noOfficial : (officialLabels[v] ?? null));

  return (
    <dialog
      ref={ref}
      className={styles.sheet}
      aria-labelledby={titleId}
      // Escape, or the browser closing it some other way
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      // A tap on the dimmed backdrop lands on the dialog itself
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={styles.inner}>
        <header className={styles.head}>
          <h2 id={titleId} className={styles.title}>
            {FILTERS.title}
          </h2>
          <button type="button" className={styles.close} aria-label={FILTERS.close} onClick={onClose}>
            <CloseIcon size={18} />
          </button>
        </header>

        <div className={styles.body}>
          {has("tier") && present.tier.length > 0 && (
            <Group legend={FILTERS.tier}>
              {present.tier.map((t) => (
                <Chip
                  key={t}
                  checked={draft.tier.includes(t)}
                  count={counts.tier[t] ?? 0}
                  onChange={() => setDraft((d) => toggle(d, "tier", t))}
                  icon={<TierBadge tier={t} size="row" />}
                  hideLabel={isLetter(t)}
                >
                  {tierText(t)}
                </Chip>
              ))}
            </Group>
          )}

          {has("official") && present.official.length > 0 && (
            <Group legend={FILTERS.official}>
              {present.official.map((v) => {
                const text = officialText(v);
                if (!text) return null;
                return (
                  <Chip
                    key={v}
                    checked={draft.official.includes(v)}
                    count={counts.official[v] ?? 0}
                    onChange={() => setDraft((d) => toggle(d, "official", v))}
                  >
                    {text}
                  </Chip>
                );
              })}
            </Group>
          )}

          {has("type") && present.type.length > 0 && (
            <Group legend={FILTERS.type}>
              {present.type.map((t) => (
                <Chip
                  key={t}
                  checked={draft.type.includes(t)}
                  count={counts.type[t] ?? 0}
                  onChange={() => setDraft((d) => toggle(d, "type", t))}
                >
                  {typeLabel(t)}
                </Chip>
              ))}
            </Group>
          )}

          {has("within") && present.within && (
            <WithinGroup value={draft.within} counts={counts.within} onChange={(w) => setDraft((d) => setWithin(d, w))} />
          )}

          {has("closed") && present.closed && (
            <Group legend={FILTERS.closed}>
              <Chip checked={draft.closed} count={counts.closed} onChange={() => setDraft((d) => setClosed(d, !d.closed))}>
                {FILTERS.closedOption}
              </Chip>
            </Group>
          )}
        </div>

        <footer className={styles.foot}>
          <button
            type="button"
            className={styles.clear}
            disabled={activeCount(draft) === 0}
            onClick={() => setDraft(NO_FILTERS)}
          >
            {CLEAR_FILTERS}
          </button>
          <button type="button" className={styles.apply} onClick={() => onApply(draft)}>
            {showPlaces(counts.total)}
          </button>
        </footer>
      </div>
    </dialog>
  );
}

function Group({ legend, children }: { legend: string; children: ReactNode }) {
  return (
    <fieldset className={styles.group}>
      <legend className={styles.legend}>{legend}</legend>
      <div className={styles.chips}>{children}</div>
    </fieldset>
  );
}

function Chip({
  checked,
  count,
  onChange,
  icon,
  hideLabel = false,
  children,
}: {
  checked: boolean;
  count: number;
  onChange: () => void;
  icon?: ReactNode;
  /** The icon says it all, so the words are for screen readers only. */
  hideLabel?: boolean;
  children: ReactNode;
}) {
  // An option that would show nothing can't be picked, but one that's on can always be turned off.
  const disabled = count === 0 && !checked;
  return (
    <label className={styles.chip} data-on={checked || undefined} data-disabled={disabled || undefined}>
      <input type="checkbox" className={styles.box} checked={checked} disabled={disabled} onChange={onChange} />
      {icon && (
        <span aria-hidden="true" className={styles.icon}>
          {icon}
        </span>
      )}
      <span className={hideLabel ? "visually-hidden" : undefined}>{children}</span>{" "}
      <span className={`${styles.count} num`}>{count.toLocaleString("en-US")}</span>
    </label>
  );
}

function WithinGroup({
  value,
  counts,
  onChange,
}: {
  value: Within | null;
  counts: Partial<Record<Within, number>>;
  onChange: (w: Within | null) => void;
}) {
  const name = useId();
  const legendId = useId();
  const options: [Within | null, string, number | null][] = [
    [null, FILTERS.any, null],
    ...WITHIN.map((w): [Within, string, number] => [w, FILTERS[w], counts[w] ?? 0]),
  ];
  return (
    <div role="radiogroup" aria-labelledby={legendId} className={styles.group}>
      <p id={legendId} className={styles.legend}>
        {FILTERS.within}
      </p>
      <div className={styles.chips}>
        {options.map(([w, text, count]) => {
          const checked = value === w;
          const disabled = count === 0 && !checked;
          return (
            <label key={w ?? "any"} className={styles.chip} data-on={checked || undefined} data-disabled={disabled || undefined}>
              <input
                type="radio"
                name={name}
                className={styles.box}
                checked={checked}
                disabled={disabled}
                onChange={() => onChange(w)}
              />
              <span>{text}</span>
              {count !== null && (
                <>
                  {" "}
                  <span className={`${styles.count} num`}>{count.toLocaleString("en-US")}</span>
                </>
              )}
            </label>
          );
        })}
      </div>
    </div>
  );
}
