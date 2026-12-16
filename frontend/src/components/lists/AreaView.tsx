import { AREA, AREA_KINDS, SEVERITY, areaLead, areaTitle, violationShare } from "@/lib/copy";
import { countyNames } from "@/lib/jurisdiction";
import { redPoints } from "@/lib/format";
import type { AreaBundle } from "@/lib/lists";
import type { AreaKind, Tier } from "@/lib/types";
import { CriticalIcon, MinorIcon } from "../icons";
import { Block } from "../place/Block";
import hist from "../place/History.module.css";
import { TierMix } from "../place/TierMix";
import place from "../place/place.module.css";
import { ListFooter, ListHeader, Rows } from "./ListParts";
import { AreaMap } from "./ListMaps";
import styles from "./lists.module.css";

/**
 * An area's page (S8): a city, ZIP or neighborhood. The summary and top rated places first,
 * then what inspectors cite most here. Desktops get a map of every place in it.
 */
export function AreaView({ bundle, now }: { bundle: AreaBundle; now?: Date }) {
  const { area, attribution } = bundle;
  const kind = AREA_KINDS[area.kind as keyof typeof AREA_KINDS] ?? null;
  const title = areaTitle(area.kind, area.name);
  // A ZIP code can cross a county line. The average to compare with is from the first county,
  // the one most of these places are in.
  const county = area.jurisdictions[0]!.short_name;

  return (
    <article className={styles.page} data-map={area.has_boundary ? "area" : undefined}>
      <div className={styles.layout}>
        <ListHeader
          eyebrow={kind ?? ""}
          title={title}
          lead={areaLead(area.places, area.rated)}
        />

        <div className={styles.main}>
          <Block title={AREA.summary}>
            <TierMix counts={area.tier_counts as Partial<Record<Tier, number>>} />
            <dl className={place.compare}>
              {area.avg_metric !== null && (
                <div>
                  <dt>{AREA.avgHere}</dt> <dd>{redPoints(area.avg_metric)}</dd>
                </div>
              )}
              {area.jurisdiction_avg_metric !== null && (
                <div>
                  <dt>{county}:</dt> <dd>{redPoints(area.jurisdiction_avg_metric)}</dd>
                </div>
              )}
              <div>
                <dt>{AREA.routine}</dt> <dd>{area.routine_inspections_24m.toLocaleString("en-US")}</dd>
              </div>
              {/* Null when a county here doesn't publish closures, since a count would miss some */}
              {area.closures_12m !== null && (
                <div>
                  <dt>{AREA.closures}</dt> <dd>{area.closures_12m.toLocaleString("en-US")}</dd>
                </div>
              )}
            </dl>
            <p className={place.muted}>{area.basis === "address" ? AREA.byAddress : AREA.byBoundary}</p>
          </Block>

          {area.top_rated.length > 0 && (
            <Block title={AREA.top}>
              <Rows places={area.top_rated} now={now} />
            </Block>
          )}
        </div>

        {area.common_violations.length > 0 && (
          <div className={styles.side}>
            <Block title={AREA.violations}>
              <p className={place.muted}>{AREA.violationsNote}</p>
              <ol className={hist.violations}>
                {area.common_violations.map((v) => {
                  const critical = v.severity === "critical";
                  return (
                    <li key={v.code} className={`${hist.violation} ${critical ? hist.critical : hist.minor}`}>
                      {critical ? <CriticalIcon size={16} /> : <MinorIcon size={16} />}
                      <div>
                        <p className={hist.facts}>
                          {critical ? SEVERITY.critical : SEVERITY.minor} · {violationShare(v.share_of_inspections)}
                        </p>
                        <p>{v.text}</p>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </Block>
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
