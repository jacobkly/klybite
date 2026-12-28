import { METHODOLOGY_URL, REPO_URL } from "@/lib/config";
import { ABOUT, coversLine, howCountyRates, ownRating, ownRatingIntro, tierWords } from "@/lib/copy";
import { formatDayIn } from "@/lib/format";
import { countyNames, type AboutBundle } from "@/lib/jurisdiction";
import type { Jurisdiction } from "@/lib/types";
import { ExternalIcon } from "../icons";
import { ListHeader, Section } from "../lists/ListParts";
import lists from "../lists/lists.module.css";
import { TierBadge } from "../rating/TierBadge";
import { ShopBand } from "../shop/ShopBand";
import styles from "./about.module.css";
import { ForgetMapsApp } from "./ForgetMapsApp";
import { ForgetSearches } from "./ForgetSearches";

const NEW_TAB = { target: "_blank", rel: "noopener noreferrer" } as const;

/**
 * About (S10). What the letters mean, hung in a shop window, how they're worked out and what they can't say, then each
 * county's own rating, how strict each county is and where the data comes from. The method part is static, so it still shows when the API is down.
 */
export function AboutView({ bundle }: { bundle: AboutBundle }) {
  const { counties } = bundle;
  const covers = coversLine(countyNames(counties));

  return (
    <article className={`${lists.page} ${styles.page}`}>
      <ListHeader title={ABOUT.title} lead={covers ? `${ABOUT.lead} ${covers}` : ABOUT.lead} note={ABOUT.notOfficial} />

      <section aria-labelledby="letters" className={styles.shop}>
        <ShopBand tone="blue">
          <h2 id="letters" className={styles.shopName}>
            {ABOUT.letters.title}
          </h2>
        </ShopBand>
        <table className={styles.letters} aria-label={ABOUT.letters.tableLabel}>
          <thead className="visually-hidden">
            <tr>
              <th scope="col">{ABOUT.letters.ratingHead}</th>
              <th scope="col">{ABOUT.letters.wordsHead}</th>
              <th scope="col">{ABOUT.letters.pointsHead}</th>
            </tr>
          </thead>
          <tbody>
            {ABOUT.letters.cutoffs.map(({ tier, points }) => (
              <tr key={tier}>
                <th scope="row">
                  <TierBadge tier={tier} size="hero" />
                </th>
                <td className={styles.words}>{tierWords(tier)}</td>
                <td className={styles.points}>
                  <span className="num">{points}</span> <span aria-hidden="true">red points</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <Section title={ABOUT.how.title}>
        <p className={styles.lead}>{ABOUT.how.lead}</p>
        <Parts parts={[...ABOUT.how.parts, ...ABOUT.how.rules]} />
        <p className={lists.muted}>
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
      </Section>

      <Section title={ABOUT.limits.title} look="panel">
        <Parts parts={ABOUT.limits.parts} />
      </Section>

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
        <Section title={ABOUT.sources.title}>
          <p className={lists.muted}>{ABOUT.sources.failed}</p>
        </Section>
      )}

      <Section title={ABOUT.device.title}>
        <p>{ABOUT.device.location}</p>
        <ForgetSearches />
        <ForgetMapsApp />
      </Section>

      <Section title={ABOUT.open.title}>
        <p>{ABOUT.open.body}</p>
        <p>
          <a href={REPO_URL} {...NEW_TAB} className={lists.external}>
            {ABOUT.open.code}
            <ExternalIcon size={14} />
          </a>
        </p>
      </Section>
    </article>
  );
}

/** Short points, each with its own small title, side by side when there's room. */
function Parts({ parts }: { parts: readonly { title: string; body: string }[] }) {
  return (
    <div className={styles.parts}>
      {parts.map(({ title, body }) => (
        <div key={title}>
          <h3 className={styles.partTitle}>{title}</h3>
          <p>{body}</p>
        </div>
      ))}
    </div>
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
    <Section title={ownRating(county)}>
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
    </Section>
  );
}

const oneDecimal = (n: number | null) => (n === null ? null : n.toFixed(1));

const STRICTNESS: [string, (s: Jurisdiction["strictness"]) => string | null][] = [
  [ABOUT.strictness.inspections, (s) => s.routine_inspections.toLocaleString("en-US")],
  [ABOUT.strictness.violations, (s) => oneDecimal(s.avg_violations)],
  [ABOUT.strictness.critical, (s) => oneDecimal(s.avg_critical_violations)],
  [ABOUT.strictness.red, (s) => oneDecimal(s.avg_red_points)],
  [ABOUT.strictness.zeroRed, (s) => (s.share_zero_red === null ? null : `${Math.round(s.share_zero_red * 100)}%`)],
];

/** The counties side by side, so the difference is easy to see. */
function Strictness({ counties }: { counties: Jurisdiction[] }) {
  const rows = STRICTNESS.map(([label, value]) => ({ label, values: counties.map((j) => value(j.strictness)) })).filter(
    (row) => row.values.some((v) => v !== null),
  );
  return (
    <Section title={ABOUT.strictness.title}>
      <p className={lists.muted}>{ABOUT.strictness.intro}</p>
      <table className={styles.compare} aria-label={ABOUT.strictness.title}>
        <thead>
          <tr>
            <th scope="col">
              <span className="visually-hidden">{ABOUT.strictness.factHead}</span>
            </th>
            {counties.map((j) => (
              <th key={j.slug} scope="col">
                {j.short_name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map(({ label, values }) => (
            <tr key={label}>
              <th scope="row">{label}</th>
              {values.map((v, i) => (
                <td key={counties[i]!.slug} className="num">
                  {v ?? ABOUT.strictness.unknown}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </Section>
  );
}

function Sources({ counties }: { counties: Jurisdiction[] }) {
  const sources = counties.flatMap((j) => j.sources.map((s) => ({ ...s, timezone: j.timezone })));
  return (
    <Section title={ABOUT.sources.title}>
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
    </Section>
  );
}
