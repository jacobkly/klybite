import { REPO_URL } from "@/lib/config";
import { REPORT, contactCounty, issueTitle, listedAs, searchCounty } from "@/lib/copy";
import { displayName } from "@/lib/format";
import type { Place } from "@/lib/types";
import { ExternalIcon } from "../icons";
import { ListHeader, Section } from "../lists/ListParts";
import lists from "../lists/lists.module.css";
import styles from "./report.module.css";

const NEW_TAB = { target: "_blank", rel: "noopener noreferrer" } as const;

/**
 * Report a problem (S11). There's no corrections endpoint yet, so this sends people to the
 * right place: the county for the inspection itself, GitHub for something Klybite got wrong.
 */
export function ReportView({ place: p }: { place: Place }) {
  const name = displayName(p);
  const county = p.jurisdiction.short_name;
  const issue = `${REPO_URL}/issues/new?title=${encodeURIComponent(issueTitle(name, p.id))}`;

  return (
    <article className={lists.page}>
      <ListHeader eyebrow={name} eyebrowHref={`/p/${p.id}`} title={REPORT.title} lead={REPORT.lead} />

      <div className={styles.ways}>
        <Section title={contactCounty(county)} look="panel">
          <p>{REPORT.county.body}</p>
          <p className={styles.quiet}>{listedAs(p.name, county)}</p>
          {p.links.official && (
            <p>
              <a href={p.links.official} {...NEW_TAB} className={styles.button}>
                {searchCounty(county)}
                <ExternalIcon size={16} />
              </a>
            </p>
          )}
        </Section>

        <Section title={REPORT.klybite.title} look="panel">
          <p>{REPORT.klybite.body}</p>
          <p className={styles.quiet}>{REPORT.klybite.privacy}</p>
          <p>
            <a href={issue} {...NEW_TAB} className={styles.button}>
              {REPORT.klybite.link}
              <ExternalIcon size={16} />
            </a>
          </p>
        </Section>
      </div>
    </article>
  );
}
