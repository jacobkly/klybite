import Link from "next/link";
import { NAV } from "@/lib/copy";
import { PillNav, type NavItem } from "./PillNav";
import { LogoMark, SearchIcon } from "./icons";
import styles from "./SiteHeader.module.css";

export type SitePage = NavItem | "search";

const LINKS = [
  { key: "map", href: "/map" },
  { key: "discover", href: "/discover" },
  { key: "about", href: "/about" },
] as const;

/**
 * The site's navigation. Desktops get a bar with every link. Phones and tablets get a bar with
 * the name and search, and the pill nav floating at the bottom.
 *
 * `map` is for pages filled by the live map. The bar runs the full width there, and smaller
 * screens drop it so the map gets the whole screen.
 */
export function SiteHeader({ current, map = false }: { current?: SitePage; map?: boolean }) {
  const page = (key: SitePage) => (key === current ? "page" : undefined);

  return (
    <>
      <header className={styles.bar} data-map={map || undefined}>
        <div className={styles.inner}>
          <Link href="/" className={styles.wordmark}>
            <LogoMark className={styles.mark} />
            Klybite
          </Link>
          <div className={styles.links}>
            <Link href="/search" className={`${styles.link} ${styles.search}`} aria-current={page("search")}>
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
        <PillNav current={current === "search" ? undefined : current} className={styles.pillNav} />
      </div>
    </>
  );
}
