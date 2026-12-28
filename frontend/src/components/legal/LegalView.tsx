import Link from "next/link";
import { formatDate } from "@/lib/format";
import type { LegalDoc, LegalLink } from "@/lib/legal";
import about from "../about/about.module.css";
import { ExternalIcon } from "../icons";
import { ListHeader, Section } from "../lists/ListParts";
import lists from "../lists/lists.module.css";
import styles from "./legal.module.css";

/** The privacy page and the terms: the short version on a gray band, then each part in full. */
export function LegalView({ doc }: { doc: LegalDoc }) {
  return (
    <article className={`${lists.page} ${about.page}`}>
      <ListHeader title={doc.title} lead={doc.lead} />
      <Section title="The short version" look="band">
        <ul className={styles.short}>
          {doc.short.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <p className={lists.muted}>
          In effect since <time dateTime={doc.updated}>{formatDate(doc.updated)}</time>
        </p>
      </Section>
      {doc.sections.map(({ title, body, points, links }) => (
        <Section key={title} title={title}>
          {body.map((p) => (
            <p key={p}>{p}</p>
          ))}
          {points && (
            <dl className={about.labels}>
              {points.map(({ name, body }) => (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd>{body}</dd>
                </div>
              ))}
            </dl>
          )}
          {links && (
            <ul className={styles.links}>
              {links.map((link) => (
                <li key={link.href}>
                  <TextLink {...link} />
                </li>
              ))}
            </ul>
          )}
        </Section>
      ))}
    </article>
  );
}

function TextLink({ label, href }: LegalLink) {
  if (href.startsWith("/")) return <Link href={href}>{label}</Link>;
  if (href.startsWith("mailto:")) return <a href={href}>{label}</a>;
  return (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {label}
      <ExternalIcon size={14} />
    </a>
  );
}
