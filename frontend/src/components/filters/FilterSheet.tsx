"use client";

import { Dialog } from "@base-ui/react/dialog";
import { type ReactNode, useId, useMemo, useState } from "react";
import { CLEAR_FILTERS, FILTERS, isLetter, showPlaces, tierName } from "@/lib/copy";
import {
  type Dim,
  type PlaceFacts,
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
import type { OfficialGroup } from "@/lib/jurisdiction";
import type { Tier } from "@/lib/types";
import { CloseIcon } from "../icons";
import { TierBadge } from "../rating/TierBadge";
import styles from "./FilterSheet.module.css";

type Props = {
  /** What's on now. The sheet works on a copy until "Show places" is pressed. */
  value: Filters;
  /** The places being filtered, so every option can show a count. */
  items: readonly PlaceFacts[];
  /** The filters this screen can use. */
  dims: readonly Dim[];
  /** The labels each county publishes, word for word. */
  official: readonly OfficialGroup[];
  /** County names by slug. */
  countyNames?: Record<string, string>;
  onApply: (next: Filters) => void;
  onClose: () => void;
  now?: Date;
};

/**
 * Filters (S4). A bottom sheet on phones and a panel in the middle of bigger screens, with a
 * count on every option. Mount it to open it. Base UI keeps focus inside, locks the page behind,
 * closes on Escape or a tap outside, and hands focus back.
 */
export function FilterSheet({ value, items, dims, official, countyNames = {}, onApply, onClose, now }: Props) {
  const [draft, setDraft] = useState(value);
  const present = useMemo(() => optionsIn(items), [items]);
  const counts = useMemo(() => countOptions(items, draft, now), [items, draft, now]);
  const has = (d: Dim) => dims.includes(d);

  const tierText = (t: Tier) => (isLetter(t) ? tierName(t) : t === "NEW" ? FILTERS.tierNew : FILTERS.tierUnrated);
  const officialShown = official
    .map((g) => ({ ...g, options: g.options.filter((o) => present.official.includes(o.key)) }))
    .filter((g) => g.options.length > 0);
  const officialChip = (key: string, label: string) => (
    <Chip
      key={key}
      checked={draft.official.includes(key)}
      count={counts.official[key] ?? 0}
      onChange={() => setDraft((d) => toggle(d, "official", key))}
    >
      {label}
    </Chip>
  );
  const noOfficial = present.official.includes(NONE) && officialChip(NONE, FILTERS.noOfficial);

  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Backdrop className={styles.backdrop} />
        <Dialog.Viewport className={styles.viewport}>
          <Dialog.Popup className={styles.popup}>
            <header className={styles.head}>
              <Dialog.Title className={styles.title}>{FILTERS.title}</Dialog.Title>
              <Dialog.Close className={styles.close} aria-label={FILTERS.close}>
                <CloseIcon size={20} />
              </Dialog.Close>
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
                  {/* Each county has its own words, so they're only grouped once there are two sets */}
                  {officialShown.length > 1
                    ? officialShown.map((g) => (
                        <div key={g.county} role="group" aria-label={g.county} className={styles.sub}>
                          <p aria-hidden="true" className={styles.subName}>
                            {g.county}
                          </p>
                          {g.options.map((o) => officialChip(o.key, o.label))}
                        </div>
                      ))
                    : officialShown.flatMap((g) => g.options.map((o) => officialChip(o.key, o.label)))}
                  {noOfficial}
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

              {/* With one county there's nothing to pick between */}
              {has("county") && (present.county.length > 1 || draft.county.length > 0) && (
                <Group legend={FILTERS.county}>
                  {present.county.map((slug) => {
                    const name = countyNames[slug];
                    if (!name) return null;
                    return (
                      <Chip
                        key={slug}
                        checked={draft.county.includes(slug)}
                        count={counts.county[slug] ?? 0}
                        onChange={() => setDraft((d) => toggle(d, "county", slug))}
                      >
                        {name}
                      </Chip>
                    );
                  })}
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
          </Dialog.Popup>
        </Dialog.Viewport>
      </Dialog.Portal>
    </Dialog.Root>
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
