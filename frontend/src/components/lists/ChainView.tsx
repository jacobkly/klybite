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
 * location a page at a time. Tablets and up get a map of all of them.
 */
export function ChainView({ bundle, query, now }: { bundle: ChainBundle; query: ChainQuery; now?: Date }) {
  const { chain, places, total, attribution } = bundle;
  const range = places ? pageRange(query.page, CHAIN_PAGE_SIZE, total) : null;
  const percentile = chainPercentileLine(chain.chain_percentile);

  return (
    <article className={styles.page} data-map="chain">
      <div className={styles.layout}>
        <ListHeader
          eyebrow={CHAIN.eyebrow}
          title={chain.name}
          lead={chainLead(chain.locations, chain.rated_locations)}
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
                  href={chainHref(chain.id, { sort, page: 1 })}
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
                  prev={range.prev ? chainHref(chain.id, { sort: query.sort, page: range.prev }) : null}
                  next={range.next ? chainHref(chain.id, { sort: query.sort, page: range.next }) : null}
                />
              </>
            ) : (
              <p className={place.muted}>
                {CHAIN.pastEnd} <Link href={chainHref(chain.id, { sort: query.sort, page: 1 })}>{PAGER.first}</Link>
              </p>
            )}
          </Block>
        </div>

        <ChainMap id={chain.id} name={chain.name} />
      </div>

      <ListFooter attribution={attribution} />
    </article>
  );
}
