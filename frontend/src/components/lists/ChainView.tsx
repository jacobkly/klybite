import Link from "next/link";
import { CHAIN, PAGER, chainLead, chainPercentileLine, showingLine } from "@/lib/copy";
import { redPoints } from "@/lib/format";
import { CHAIN_PAGE_SIZE, CHAIN_SORTS, chainHref, pageRange, type ChainBundle, type ChainQuery } from "@/lib/lists";
import type { Tier } from "@/lib/types";
import { TierMix } from "../place/TierMix";
import { commonTone } from "../shop/tones";
import { Facts, ListFooter, ListHeader, Pager, Rows, Section } from "./ListParts";
import { ChainMap } from "./ListMaps";
import styles from "./lists.module.css";

/**
 * A chain's page (S7). The best and lowest rated locations first, then how they all rate, then every
 * location a page at a time. Tablets and up get a map of all of them. Counties inspect
 * differently, so a chain in two counties has a page for each, linked to the other.
 */
export function ChainView({ bundle, query, now }: { bundle: ChainBundle; query: ChainQuery; now?: Date }) {
  const { chain, places, total, attribution } = bundle;
  const range = places ? pageRange(query.page, CHAIN_PAGE_SIZE, total) : null;
  const county = chain.jurisdiction.short_name;
  // Letters count permits, so with more of those than locations the words say counters
  const byCounter = chain.permits > chain.locations;
  const percentile = chainPercentileLine(chain.chain_percentile, county);
  const href = (q: Partial<ChainQuery>) => chainHref(chain.id, { ...query, ...q });

  return (
    <article className={styles.page} data-map="chain">
      <div className={styles.layout}>
        <ListHeader
          eyebrow={CHAIN.eyebrow}
          title={chain.name}
          look="band"
          awning={commonTone(chain.tier_counts)}
          lead={chainLead(chain.locations, chain.rated_locations, county, chain.permits)}
          note={chain.match === "name" ? CHAIN.byName : null}
        />

        <div className={styles.side}>
          {chain.best.length > 0 && (
            <Section title={CHAIN.best}>
              <Rows places={chain.best} now={now} />
            </Section>
          )}
          {chain.worst.length > 0 && (
            <Section title={CHAIN.worst}>
              <Rows places={chain.worst} now={now} />
            </Section>
          )}
          <Section title={byCounter ? CHAIN.summaryCounters : CHAIN.summary} look="panel">
            <TierMix counts={chain.tier_counts as Partial<Record<Tier, number>>} />
            <Facts facts={[{ label: byCounter ? CHAIN.averageCounters : CHAIN.average, value: redPoints(chain.avg_metric) }]} />
            {percentile && <p className={styles.muted}>{percentile}</p>}
            {chain.other_jurisdictions.length > 0 && (
              <p className={styles.elsewhere}>
                {CHAIN.elsewhere}
                {chain.other_jurisdictions.map((j) => (
                  <Link key={j.slug} href={href({ page: 1, county: j.slug })}>
                    {j.short_name}
                  </Link>
                ))}
              </p>
            )}
          </Section>
        </div>

        <div className={styles.main}>
          <Section title={CHAIN.all}>
            <nav aria-label={CHAIN.sortLabel} className={styles.tabs}>
              {CHAIN_SORTS.map((sort) => (
                <Link
                  key={sort}
                  href={href({ sort, page: 1 })}
                  className={styles.tab}
                  aria-current={sort === query.sort ? "true" : undefined}
                >
                  {CHAIN.sorts[sort]}
                </Link>
              ))}
            </nav>

            {places === null ? (
              <p className={styles.muted}>{CHAIN.listFailed}</p>
            ) : range ? (
              <>
                <p className={styles.count}>{showingLine(range.from, range.to, total)}</p>
                <Rows places={places} now={now} />
                <Pager
                  prev={range.prev ? href({ page: range.prev }) : null}
                  next={range.next ? href({ page: range.next }) : null}
                />
              </>
            ) : (
              <p className={styles.muted}>
                {CHAIN.pastEnd} <Link href={href({ page: 1 })}>{PAGER.first}</Link>
              </p>
            )}
          </Section>
        </div>

        <ChainMap id={chain.id} name={chain.name} county={chain.jurisdiction.slug} />
      </div>

      <ListFooter attribution={attribution} counties={[county]} />
    </article>
  );
}
