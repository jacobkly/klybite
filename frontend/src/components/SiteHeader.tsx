import Link from "next/link";
import { NAV } from "@/lib/copy";
import { type NavItem, PillNav } from "./PillNav";
import { LogoMark, SearchIcon } from "./icons";
import styles from "./SiteHeader.module.css";

const LINKS = [
  { key: "discover", href: "/discover" },
  { key: "about", href: "/about" },
] as const;

/**
 * The site's navigation. Desktops get a bar with every link. Phones and tablets get a bar with
 * the name and search, and the pill nav floating at the bottom. Search and the map are one page,
 * so they share one link. On a phone it opens on search, ready to type.
 *
 * `map` is for pages filled by the live map. The bar runs the full width there, and smaller
 * screens drop it so the map gets the whole screen.
 */
export function SiteHeader({ current, map = false }: { current?: NavItem; map?: boolean }) {
  const page = (key: NavItem) => (key === current ? "page" : undefined);

  return (
    <>
      <header className={styles.bar} data-map={map || undefined}>
        <div className={styles.inner}>
          <Link href="/" className={styles.wordmark}>
            <LogoMark className={styles.mark} />
            Klybite
          </Link>
          <div className={styles.links}>
            <Link href="/map?view=list" className={`${styles.link} ${styles.search}`} aria-current={page("map")}>
              <SearchIcon />
              {NAV.search}
            </Link>
            <nav aria-label={NAV.label} className={styles.nav}>
              {LINKS.map(({ key, href }) => (
                <Link key={key} href={href} className={styles.link} aria-current={page(key)}>
                  {NAV[key]}
                </Link>
              ))}
            </nav>
          </div>
        </div>
      </header>
      <div className={styles.pill} data-map={map || undefined}>
        <PillNav current={current} className={styles.pillNav} />
      </div>
    </>
  );
}
