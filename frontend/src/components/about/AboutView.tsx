import { METHODOLOGY_URL, REPO_URL } from "@/lib/config";
import { ABOUT, TIER_NAMES, coversLine, howCountyRates, ownRating, ownRatingIntro } from "@/lib/copy";
import { formatDayIn } from "@/lib/format";
import { countyNames, type AboutBundle } from "@/lib/jurisdiction";
import type { Jurisdiction, Tier } from "@/lib/types";
import { ExternalIcon } from "../icons";
import { ListHeader } from "../lists/ListParts";
import lists from "../lists/lists.module.css";
import { Block } from "../place/Block";
import place from "../place/place.module.css";
import { TierBadge } from "../rating/TierBadge";
import styles from "./about.module.css";
import { ForgetMapsApp } from "./ForgetMapsApp";

const NEW_TAB = { target: "_blank", rel: "noopener noreferrer" } as const;

/**
 * About (S10). How the rating works, each county's own rating, how strict each county is and
 * where the data comes from. The method part is static, so it still shows when the API is down.
 */
export function AboutView({ bundle }: { bundle: AboutBundle }) {
  const { counties } = bundle;
  const covers = coversLine(countyNames(counties));

  return (
    <article className={`${lists.page} ${lists.narrow}`}>
      <ListHeader title={ABOUT.title} lead={covers ? `${ABOUT.lead} ${covers}` : ABOUT.lead} note={ABOUT.notOfficial} />

      <Block title={ABOUT.how.title}>
        {ABOUT.how.lines.map((line) => (
          <p key={line}>{line}</p>
        ))}
        <table className={styles.cutoffs} aria-label={ABOUT.how.tableLabel}>
          <thead>
            <tr>
              <th scope="col">{ABOUT.how.ratingHead}</th>
              <th scope="col">{ABOUT.how.pointsHead}</th>
            </tr>
          </thead>
          <tbody>
            {ABOUT.how.cutoffs.map(({ tier, points }) => (
              <tr key={tier}>
                <th scope="row">
                  <span className={styles.tier}>
                    <TierBadge tier={tier as Tier} size="row" />
                    {TIER_NAMES[tier as Tier]}
                  </span>
                </th>
                <td className="num">{points}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <h3 className={styles.subTitle}>{ABOUT.how.rulesTitle}</h3>
        <ul className={styles.bullets}>
          {ABOUT.how.rules.map((rule) => (
            <li key={rule}>{rule}</li>
          ))}
        </ul>
        <p className={place.muted}>
          {bundle.methodVersion && (
            <>
              {ABOUT.how.method}: <code>{bundle.methodVersion}</code>.{" "}
            </>
          )}
          <a href={METHODOLOGY_URL} {...NEW_TAB} className={lists.external}>
            {ABOUT.how.more}
            <ExternalIcon size={14} />
          </a>
        </p>
      </Block>

      {counties.length > 0 ? (
        <>
          {counties.map(
            (j) =>
              j.rating_system && <OfficialRating key={j.slug} county={j.short_name} system={j.rating_system} />,
          )}
          <Strictness counties={counties} />
          <Sources counties={counties} />
        </>
      ) : (
        <Block title={ABOUT.sources.title}>
          <p className={place.muted}>{ABOUT.sources.failed}</p>
        </Block>
      )}

      <Block title={ABOUT.device.title}>
        <ForgetMapsApp />
      </Block>

      <Block title={ABOUT.open.title}>
        <p>{ABOUT.open.body}</p>
        <p>
          <a href={REPO_URL} {...NEW_TAB} className={lists.external}>
            {ABOUT.open.code}
            <ExternalIcon size={14} />
          </a>
        </p>
      </Block>
    </article>
  );
}

function OfficialRating({
  county,
  system,
}: {
  county: string;
  system: NonNullable<Jurisdiction["rating_system"]>;
}) {
  return (
    <Block title={ownRating(county)}>
      <p>{ownRatingIntro(county)}</p>
      <dl className={styles.labels}>
        {system.labels.map((l) => (
          <div key={l.value}>
            <dt>{l.label}</dt>
            {l.description && <dd>{l.description}</dd>}
          </div>
        ))}
      </dl>
      {system.source_url && (
        <p>
          <a href={system.source_url} {...NEW_TAB} className={lists.external}>
            {howCountyRates(county)}
            <ExternalIcon size={14} />
          </a>
        </p>
      )}
    </Block>
  );
}

function Strictness({ counties }: { counties: Jurisdiction[] }) {
  return (
    <Block title={ABOUT.strictness.title}>
      <p className={place.muted}>{ABOUT.strictness.intro}</p>
      {counties.map((j) => (
        <section key={j.slug} aria-label={j.short_name}>
          <h3 className={styles.subTitle}>{j.short_name}</h3>
          <StrictnessFacts strictness={j.strictness} />
        </section>
      ))}
    </Block>
  );
}

function StrictnessFacts({ strictness: s }: { strictness: Jurisdiction["strictness"] }) {
  const oneDecimal = (n: number | null) => (n === null ? null : n.toFixed(1));
  const facts: [string, string | null][] = [
    [ABOUT.strictness.inspections, s.routine_inspections.toLocaleString("en-US")],
    [ABOUT.strictness.violations, oneDecimal(s.avg_violations)],
    [ABOUT.strictness.critical, oneDecimal(s.avg_critical_violations)],
    [ABOUT.strictness.red, oneDecimal(s.avg_red_points)],
    [ABOUT.strictness.zeroRed, s.share_zero_red === null ? null : `${Math.round(s.share_zero_red * 100)}%`],
  ];
  return (
    <dl className={styles.facts}>
      {facts
        .filter((f): f is [string, string] => f[1] !== null)
        .map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd className="num">{value}</dd>
          </div>
        ))}
    </dl>
  );
}

function Sources({ counties }: { counties: Jurisdiction[] }) {
  const sources = counties.flatMap((j) => j.sources.map((s) => ({ ...s, timezone: j.timezone })));
  return (
    <Block title={ABOUT.sources.title}>
      <p>{ABOUT.sources.intro}</p>
      <ul className={styles.sources}>
        {sources.map((s) => {
          const newest = formatDayIn(s.last_source_data_at, s.timezone);
          const checked = formatDayIn(s.last_success_at, s.timezone);
          return (
            <li key={s.slug}>
              {s.url ? (
                <a href={s.url} {...NEW_TAB} className={lists.external}>
                  {s.attribution_text}
                  <ExternalIcon size={14} />
                </a>
              ) : (
                <p>{s.attribution_text}</p>
              )}
              <dl className={styles.dates}>
                {newest && (
                  <div>
                    <dt>{ABOUT.sources.newest}</dt>
                    <dd>{newest}</dd>
                  </div>
                )}
                {checked && (
                  <div>
                    <dt>{ABOUT.sources.checked}</dt>
                    <dd>{checked}</dd>
                  </div>
                )}
              </dl>
              {s.stale && <p className={styles.behind}>{ABOUT.sources.behind}</p>}
            </li>
          );
        })}
      </ul>
    </Block>
  );
}
