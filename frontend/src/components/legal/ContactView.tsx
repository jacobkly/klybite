import { CONTACT_EMAIL, REPO_URL } from "@/lib/config";
import { CONTACT, mailto } from "@/lib/legal";
import { ExternalIcon } from "../icons";
import { ListHeader, Section } from "../lists/ListParts";
import lists from "../lists/lists.module.css";
import report from "../report/report.module.css";

/** Contact. Email links and no form, so there's no message for Klybite to store. */
export function ContactView() {
  const { county, wrong, other } = CONTACT;
  return (
    <article className={lists.page}>
      <ListHeader title={CONTACT.title} lead={CONTACT.lead} />
      <div className={report.ways}>
        <Section title={county.title} look="panel">
          <p>{county.body}</p>
          <p>
            <a href={mailto(county.subject, county.message)} className={report.button}>
              {county.link}
            </a>
          </p>
        </Section>
        <Section title={wrong.title} look="panel">
          <p>{wrong.body}</p>
          <p className={report.quiet}>{wrong.official}</p>
          <p>
            <a href={mailto(wrong.subject)} className={report.button}>
              {wrong.link}
            </a>
          </p>
        </Section>
      </div>
      <Section title={other.title}>
        <p className={lists.lead}>{other.body}</p>
        <p>
          <a href={`mailto:${CONTACT_EMAIL}`} className={lists.external}>
            {CONTACT_EMAIL}
          </a>
        </p>
        <p>
          <a href={REPO_URL} target="_blank" rel="noopener noreferrer" className={lists.external}>
            {other.github}
            <ExternalIcon size={14} />
          </a>
        </p>
        <p className={lists.muted}>{CONTACT.privacy}</p>
      </Section>
    </article>
  );
}
