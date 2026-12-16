import Link from "next/link";
import type { ComponentType } from "react";
import { PillNav } from "@/components/PillNav";
import { SiteHeader } from "@/components/SiteHeader";
import { HomeSwitch } from "@/components/home/HomeSwitch";
import { MapPlaceholder } from "@/components/map/MapShell";
import {
  BasketIcon,
  BreadIcon,
  ClockIcon,
  ClosedIcon,
  FilterIcon,
  MapIcon,
  SearchIcon,
  SparkIcon,
  UtensilsIcon,
} from "@/components/icons";
import { EXPLORE, HOME } from "@/lib/copy";
import styles from "./home.module.css";

type Entry = { label: string; href: string; Icon: ComponentType<{ size?: number }> };

/** Place types and feeds. There's no cuisine data, so there are no cuisines. */
// Types open the map with that filter on. Food trucks have no map location and there's
// no list by type yet, so they're found through search for now.
const MENU: Entry[] = [
  { label: EXPLORE.restaurants, href: "/map?type=restaurant", Icon: UtensilsIcon },
  { label: EXPLORE.bakeries, href: "/map?type=bakery", Icon: BreadIcon },
  { label: EXPLORE.markets, href: "/map?type=grocery&type=market", Icon: BasketIcon },
  { label: EXPLORE.recentlyInspected, href: "/discover/recently-inspected", Icon: ClockIcon },
  { label: EXPLORE.recentClosures, href: "/discover/recent-closures", Icon: ClosedIcon },
  { label: EXPLORE.biggestImprovements, href: "/discover/biggest-improvements", Icon: SparkIcon },
];

/**
 * Search first, over a picture of the map. The picture is a still image, so the page
 * stays light and fast. Tapping it, or the button, opens the live map.
 * A desktop gets the live map itself instead (see HomeSwitch).
 */
export default function HomePage() {
  return (
    <HomeSwitch>
      <PhoneHome />
      {/* What a desktop sees until the script swaps the map in. The phone home is hidden there. */}
      <div className={styles.desktopWait} inert aria-hidden="true">
        <SiteHeader current="map" map />
        <MapPlaceholder />
      </div>
    </HomeSwitch>
  );
}

function PhoneHome() {
  return (
    <div className={styles.home}>
      {/* The button below is the way in for keyboards and screen readers. This is the tap anywhere. */}
      <Link href="/map" className={styles.backdrop} tabIndex={-1} aria-hidden="true">
        <picture>
          <source media="(min-aspect-ratio: 1/1)" srcSet="/home-map-landscape.webp" />
          {/* A plain image on purpose. It's already sized and compressed, so there's nothing for next/image to do. */}
          <img src="/home-map-portrait.webp" alt="" className={styles.image} decoding="async" />
        </picture>
      </Link>

      <header className={styles.top}>
        <span className={styles.wordmark}>Klybite</span>
      </header>

      <main id="main" className={styles.main}>
        <div>
          <h1 className={styles.title}>{HOME.title}</h1>
          <p className={styles.lede}>{HOME.lede}</p>
        </div>

        <div className={styles.searchRow}>
          {/* A plain GET form, so search works before JavaScript loads */}
          <form role="search" action="/search" method="get" className={`${styles.glass} ${styles.search}`}>
            <label htmlFor="home-q" className="visually-hidden">
              {HOME.searchLabel}
            </label>
            <button type="submit" className={styles.submit} aria-label={HOME.search}>
              <SearchIcon size={20} />
            </button>
            <input
              id="home-q"
              className={styles.input}
              type="search"
              name="q"
              placeholder={HOME.searchPlaceholder}
              enterKeyHint="search"
              autoComplete="off"
            />
          </form>
          <Link href="/map?filters=open" className={`${styles.glass} ${styles.filters}`} aria-label={HOME.filters}>
            <FilterIcon size={20} />
          </Link>
        </div>

        <nav aria-label={HOME.explore} className={styles.menu}>
          {MENU.map(({ label, href, Icon }) => (
            <Link key={href} href={href} className={styles.tile}>
              <span className={styles.tileIcon}>
                <Icon size={22} />
              </span>
              {label}
            </Link>
          ))}
        </nav>
      </main>

      <footer className={styles.foot}>
        <Link href="/map" className={styles.openMap}>
          <MapIcon size={18} />
          {HOME.openMap}
        </Link>
        <p className={styles.credit}>
          <a href="https://openfreemap.org" target="_blank" rel="noopener">
            OpenFreeMap
          </a>{" "}
          <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">
            © OpenMapTiles
          </a>{" "}
          <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">
            © OpenStreetMap
          </a>
        </p>
        <PillNav current="home" className={styles.nav} />
      </footer>
    </div>
  );
}
