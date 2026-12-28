import Link from "next/link";
import { DISCOVER, SEVERITY, inEvery100, placesCount, tierWords } from "@/lib/copy";
import type { Story } from "@/lib/discover";
import { ChevronIcon, CriticalIcon, MinorIcon } from "../icons";
import { TierBadge } from "../rating/TierBadge";
import { Section } from "./ListParts";
import styles from "./story.module.css";
import lists from "./lists.module.css";

const { story: words } = DISCOVER;

/**
 * The county's numbers as a short story: 100 little signs for how places rate, then bars for
 * what inspectors mark most. Both pictures are said in words beside them.
 */
export function DataStory({ story }: { story: Story }) {
  const { county, letters, finds } = story;
  const longest = Math.max(...finds.map((f) => f.share_of_inspections));

  return (
    <Section title={words.title} look="panel">
      <div className={styles.part}>
        <div className={styles.text}>
          <h3 className={styles.heading}>{words.signs(county)}</h3>
          <p className={lists.muted}>{words.signsAbout(story.rated)}</p>
          <ul className={styles.letters}>
            {letters.map((l) => (
              <li key={l.tier}>
                <TierBadge tier={l.tier} size="row" />
                <span className={styles.many}>{l.of100 === 0 && l.places > 0 ? "<1" : l.of100}</span>
                <span>
                  {tierWords(l.tier)}
                  <span className={styles.real}>{placesCount(l.places)}</span>
                </span>
              </li>
            ))}
          </ul>
          <p className={styles.links}>
            <Link href="/about">{words.letters}</Link>
          </p>
        </div>
        <div className={styles.signs} aria-hidden="true">
          {letters.flatMap((l) =>
            Array.from({ length: l.of100 }, (_, i) => (
              <span key={`${l.tier}${i}`} className={styles[`sign${l.tier}`]}>
                {l.tier}
              </span>
            )),
          )}
        </div>
      </div>

      {longest > 0 && (
        <div className={styles.finds}>
          <h3 className={styles.heading}>{words.finds}</h3>
          <p className={lists.muted}>{words.findsAbout(story.routine)}</p>
          <ol className={styles.bars}>
            {finds.map((f) => {
              const critical = f.severity === "critical";
              return (
                <li key={f.code} className={critical ? styles.critical : styles.minor}>
                  <p className={styles.find}>{f.text}</p>
                  <div className={styles.track} aria-hidden="true">
                    <span style={{ width: `${(f.share_of_inspections / longest) * 100}%` }} />
                  </div>
                  <p className={styles.often}>
                    {critical ? <CriticalIcon size={18} /> : <MinorIcon size={18} />}
                    <span>
                      <span className={styles.severity}>{critical ? SEVERITY.critical : SEVERITY.minor}</span>
                      {" · "}
                      {inEvery100(f.share_of_inspections)}
                    </span>
                  </p>
                </li>
              );
            })}
          </ol>
        </div>
      )}

      <Link href={`/areas/county/${story.key}`} className={lists.seeAll}>
        {words.more(county)}
        <ChevronIcon size={16} />
      </Link>
    </Section>
  );
}
