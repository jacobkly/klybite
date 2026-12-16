import { REPO_URL } from "@/lib/config";
import { REPORT, contactCounty, issueTitle, listedAs, searchCounty } from "@/lib/copy";
import { displayName } from "@/lib/format";
import type { Place } from "@/lib/types";
import { ExternalIcon } from "../icons";
import { ListHeader } from "../lists/ListParts";
import lists from "../lists/lists.module.css";
import { Block } from "../place/Block";
import place from "../place/place.module.css";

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
    <article className={`${lists.page} ${lists.narrow}`}>
      <ListHeader eyebrow={name} eyebrowHref={`/p/${p.id}`} title={REPORT.title} lead={REPORT.lead} />

      <Block title={contactCounty(county)}>
        <p>{REPORT.county.body}</p>
        <p className={place.muted}>{listedAs(p.name, county)}</p>
        {p.links.official && (
          <p>
            <a href={p.links.official} {...NEW_TAB} className={lists.external}>
              {searchCounty(county)}
              <ExternalIcon size={14} />
            </a>
          </p>
        )}
      </Block>

      <Block title={REPORT.klybite.title}>
        <p>{REPORT.klybite.body}</p>
        <p className={place.muted}>{REPORT.klybite.privacy}</p>
        <p>
          <a href={issue} {...NEW_TAB} className={lists.external}>
            {REPORT.klybite.link}
            <ExternalIcon size={14} />
          </a>
        </p>
      </Block>
    </article>
  );
}
