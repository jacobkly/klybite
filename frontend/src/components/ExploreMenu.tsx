import Link from "next/link";
import { EXPLORE, HOME } from "@/lib/copy";
import styles from "./ExploreMenu.module.css";

/** Place types and feeds. There's no cuisine data, so there are no cuisines. */
// Types open the map with that filter on. Food trucks have no map location and there's
// no list by type yet, so they're found through search for now.
const MENU = [
  { label: EXPLORE.restaurants, href: "/map?type=restaurant" },
  { label: EXPLORE.bakeries, href: "/map?type=bakery" },
  { label: EXPLORE.markets, href: "/map?type=grocery&type=market" },
  { label: EXPLORE.recentlyInspected, href: "/discover/recently-inspected" },
  { label: EXPLORE.recentClosures, href: "/discover/recent-closures" },
  { label: EXPLORE.biggestImprovements, href: "/discover/biggest-improvements" },
];

/** Ways in without a name to type. `without` drops links the page already has. */
export function ExploreMenu({ without = [] }: { without?: string[] }) {
  return (
    <nav aria-label={HOME.explore} className={styles.menu}>
      {MENU.filter((m) => !without.includes(m.href)).map(({ label, href }) => (
        <Link key={href} href={href} className={styles.link}>
          {label}
        </Link>
      ))}
    </nav>
  );
}
