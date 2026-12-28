import Link from "next/link";
import { REPO_URL } from "@/lib/config";
import { FOOTER } from "@/lib/legal";
import styles from "./SiteFooter.module.css";

const LINKS = [
  { key: "about", href: "/about" },
  { key: "contact", href: "/contact" },
  { key: "privacy", href: "/privacy" },
  { key: "terms", href: "/terms" },
] as const;

/** The end of every page but the live map, which fills the window. About is one tap from there. */
export function SiteFooter() {
  return (
    <footer className={styles.footer}>
      <div className={styles.inner}>
        <p>{FOOTER.line}</p>
        <nav aria-label={FOOTER.label} className={styles.links}>
          {LINKS.map(({ key, href }) => (
            <Link key={key} href={href}>
              {FOOTER[key]}
            </Link>
          ))}
          <a href={REPO_URL} target="_blank" rel="noopener noreferrer">
            {FOOTER.github}
          </a>
        </nav>
      </div>
    </footer>
  );
}
