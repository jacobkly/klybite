import Link from "next/link";
import { ACTIONS, SHARE, attributionLine } from "@/lib/copy";
import { mapsLinks } from "@/lib/directions";
import { ratingFromPlace } from "@/lib/place";
import { shareCard } from "@/lib/share";
import type { Place } from "@/lib/types";
import { Directions } from "../actions/Directions";
import actions from "../actions/actions.module.css";
import { ChevronIcon, ExternalIcon } from "../icons";
import { ClosureBanner } from "../rating/Closure";
import { ShortHistoryNote } from "../rating/ShortHistoryNote";
import { Sign } from "../rating/Sign";
import { UnlistedNote } from "../rating/UnlistedNote";
import styles from "./share.module.css";

/**
 * The share page (S12). A light page for someone who got a link: the sign with the rating and the
 * official result, when it was last inspected, and one tap to the full place page.
 */
export function ShareView({ place, attribution, now }: { place: Place; attribution: string; now?: Date }) {
  const rating = ratingFromPlace(place);
  const card = shareCard(place);
  // It may not be there any more, so don't send anyone
  const maps = rating.unlisted ? null : mapsLinks(place);

  return (
    <article className={styles.page}>
      {rating.recentlyClosed && <ClosureBanner closedOn={null} officialUrl={rating.officialUrl} />}
      {rating.unlisted && <UnlistedNote county={rating.county} />}
      {rating.shortHistory && !rating.unlisted && <ShortHistoryNote county={rating.county} />}

      <header className={styles.header}>
        <h1 className={styles.name}>{card.name}</h1>
        {card.where && <p className={styles.where}>{card.where}</p>}
        {card.last && <p className={styles.where}>{card.last}</p>}
      </header>

      <div className={styles.sign}>
        <Sign rating={rating} hung now={now} />
      </div>

      <div role="group" aria-label="Actions" className={styles.actions}>
        <Link href={`/p/${place.id}`} className={`${actions.action} ${actions.primary} ${styles.open}`}>
          {SHARE.open}
          <ChevronIcon />
        </Link>
        <div className={actions.actions}>
          {maps && <Directions links={maps} quiet />}
          {rating.officialUrl && (
            <a href={rating.officialUrl} target="_blank" rel="noopener noreferrer" className={actions.action}>
              <ExternalIcon />
              {ACTIONS.official}
            </a>
          )}
        </div>
      </div>

      <footer className={styles.source}>
        <p>{attributionLine(place.source.last_source_data_at, [rating.county])}</p>
        <p>{attribution}</p>
      </footer>
    </article>
  );
}
