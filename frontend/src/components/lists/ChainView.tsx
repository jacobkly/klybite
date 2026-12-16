import Link from "next/link";
import { CHAIN, PAGER, chainLead, chainPercentileLine, showingLine } from "@/lib/copy";
import { redPoints } from "@/lib/format";
import { CHAIN_PAGE_SIZE, CHAIN_SORTS, chainHref, pageRange, type ChainBundle, type ChainQuery } from "@/lib/lists";
import type { Tier } from "@/lib/types";
import { Block } from "../place/Block";
import { TierMix } from "../place/TierMix";
import place from "../place/place.module.css";
import { ListFooter, ListHeader, Pager, Rows } from "./ListParts";
import { ChainMap } from "./ListMaps";
import styles from "./lists.module.css";

/**
 * A chain's page (S7). The summary first, then the best and lowest rated locations, then every
 * location a page at a time. Tablets and up get a map of all of them. Counties inspect
 * differently, so a chain in two counties has a page for each, linked to the other.
 */
export function ChainView({ bundle, query, now }: { bundle: ChainBundle; query: ChainQuery; now?: Date }) {
  const { chain, places, total, attribution } = bundle;
  const range = places ? pageRange(query.page, CHAIN_PAGE_SIZE, total) : null;
  const county = chain.jurisdiction.short_name;
  const percentile = chainPercentileLine(chain.chain_percentile, county);
  const href = (q: Partial<ChainQuery>) => chainHref(chain.id, { ...query, ...q });

  return (
    <article className={styles.page} data-map="chain">
      <div className={styles.layout}>
        <ListHeader
          eyebrow={CHAIN.eyebrow}
          title={chain.name}
          lead={chainLead(chain.locations, chain.rated_locations, county)}
          note={chain.match === "name" ? CHAIN.byName : null}
        />

        <div className={styles.side}>
          <Block title={CHAIN.summary}>
            <TierMix counts={chain.tier_counts as Partial<Record<Tier, number>>} />
            {chain.avg_metric !== null && (
              <dl className={place.compare}>
                <div>
                  <dt>Average per location:</dt> <dd>{redPoints(chain.avg_metric)}</dd>
                </div>
              </dl>
            )}
            {percentile && <p className={place.muted}>{percentile}</p>}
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
          </Block>

          {chain.best.length > 0 && (
            <Block title={CHAIN.best}>
              <Rows places={chain.best} now={now} />
            </Block>
          )}
          {chain.worst.length > 0 && (
            <Block title={CHAIN.worst}>
              <Rows places={chain.worst} now={now} />
            </Block>
          )}
        </div>

        <div className={styles.main}>
          <Block title={CHAIN.all}>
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
              <p className={place.muted}>{CHAIN.listFailed}</p>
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
              <p className={place.muted}>
                {CHAIN.pastEnd} <Link href={href({ page: 1 })}>{PAGER.first}</Link>
              </p>
            )}
          </Block>
        </div>

        <ChainMap id={chain.id} name={chain.name} county={chain.jurisdiction.slug} />
      </div>

      <ListFooter attribution={attribution} counties={[county]} />
    </article>
  );
}
