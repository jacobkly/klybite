import { formatDistance, redPoints } from "@/lib/format";
import type { Place, Tier } from "@/lib/types";
import { TierMix } from "./TierMix";
import styles from "./place.module.css";

/** How the places around this one rate, next to this one. On the place page and the phone sheet. */
export function LocalContext({
  context,
  metric,
}: {
  context: NonNullable<Place["local_context"]>;
  metric: number | null;
}) {
  return (
    <>
      <p className={styles.lead}>
        <span className="num">{context.places}</span> {context.places === 1 ? "place" : "places"} within{" "}
        <span className="num">{formatDistance(context.radius_m)}</span>.{" "}
        <span className="num">{context.rated}</span> rated.
      </p>
      <TierMix counts={context.tier_counts as Partial<Record<Tier, number>>} />
      {context.enough_data && context.avg_metric !== null ? (
        <dl className={styles.compare}>
          <div>
            <dt>Average nearby:</dt> <dd>{redPoints(context.avg_metric)}</dd>
          </div>
          {metric !== null && (
            <div>
              <dt>This place:</dt> <dd>{redPoints(metric)}</dd>
            </div>
          )}
        </dl>
      ) : (
        <p className={styles.muted}>Not enough rated places nearby to compare.</p>
      )}
    </>
  );
}
