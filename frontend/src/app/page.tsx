import Link from "next/link";
import { ExploreMenu } from "@/components/ExploreMenu";
import { PillNav } from "@/components/PillNav";
import { SiteHeader } from "@/components/SiteHeader";
import { HomeSwitch } from "@/components/home/HomeSwitch";
import { MapPlaceholder } from "@/components/map/MapShell";
import { FilterIcon, MapIcon, SearchIcon } from "@/components/icons";
import { HOME } from "@/lib/copy";
import styles from "./home.module.css";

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

        <ExploreMenu glass />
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
