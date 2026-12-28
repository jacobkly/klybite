import { AREA, AREA_KINDS, SEVERITY, areaLead, areaTitle, violationShare } from "@/lib/copy";
import { countyNames } from "@/lib/jurisdiction";
import { redPoints } from "@/lib/format";
import type { AreaBundle } from "@/lib/lists";
import type { AreaKind, Tier } from "@/lib/types";
import { CriticalIcon, MinorIcon } from "../icons";
import { TierMix } from "../place/TierMix";
import { Facts, ListFooter, ListHeader, Rows, Section } from "./ListParts";
import { AreaMap } from "./ListMaps";
import styles from "./lists.module.css";

/**
 * An area's page (S8): a city, ZIP or neighborhood. The top rated places first, then
 * how they all rate and what inspectors cite most here. Desktops get a map of every place in it.
 */
export function AreaView({ bundle, now }: { bundle: AreaBundle; now?: Date }) {
  const { area, attribution } = bundle;
  const kind = AREA_KINDS[area.kind as keyof typeof AREA_KINDS] ?? null;
  const title = areaTitle(area.kind, area.name);
  // A ZIP code can cross a county line. The average to compare with is from the first county,
  // the one most of these places are in.
  const county = area.jurisdictions[0]!.short_name;

  const facts = [
    { label: AREA.avgHere, value: redPoints(area.avg_metric) },
    { label: `${county}:`, value: redPoints(area.jurisdiction_avg_metric) },
    { label: AREA.routine, value: area.routine_inspections_24m.toLocaleString("en-US") },
    // Null when a county here doesn't publish closures, since a count would miss some
    { label: AREA.closures, value: area.closures_12m?.toLocaleString("en-US") ?? null },
  ];

  return (
    <article className={styles.page} data-map={area.has_boundary ? "area" : undefined}>
      <div className={styles.layout}>
        <ListHeader
          eyebrow={kind ?? ""}
          title={title}
          look="band"
          lead={areaLead(area.places, area.rated)}
        />

        <div className={styles.main}>
          {area.top_rated.length > 0 && (
            <Section title={AREA.top}>
              <Rows places={area.top_rated} now={now} />
            </Section>
          )}

          <Section title={AREA.summary} look="panel">
            <TierMix counts={area.tier_counts as Partial<Record<Tier, number>>} />
            <Facts facts={facts} />
            <p className={styles.muted}>{area.basis === "address" ? AREA.byAddress : AREA.byBoundary}</p>
          </Section>
        </div>

        {area.common_violations.length > 0 && (
          <div className={styles.side}>
            <Section title={AREA.violations}>
              <p className={styles.muted}>{AREA.violationsNote}</p>
              <ol className={styles.violations}>
                {area.common_violations.map((v) => {
                  const critical = v.severity === "critical";
                  return (
                    <li key={v.code} className={critical ? styles.critical : styles.minor}>
                      {critical ? <CriticalIcon size={20} /> : <MinorIcon size={20} />}
                      <div>
                        <p className={styles.cited}>
                          {critical ? SEVERITY.critical : SEVERITY.minor} · {violationShare(v.share_of_inspections)}
                        </p>
                        <p>{v.text}</p>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </Section>
          </div>
        )}

        {area.has_boundary && (
          <AreaMap kind={area.kind as AreaKind} areaKey={area.key} name={title} top={area.top_rated} />
        )}
      </div>

      <ListFooter attribution={attribution} counties={countyNames(area.jurisdictions)} />
    </article>
  );
}
