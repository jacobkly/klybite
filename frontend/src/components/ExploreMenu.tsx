import Link from "next/link";
import type { ComponentType } from "react";
import { EXPLORE, HOME } from "@/lib/copy";
import { BasketIcon, BreadIcon, ClockIcon, ClosedIcon, SparkIcon, UtensilsIcon } from "./icons";
import styles from "./ExploreMenu.module.css";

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

/** Ways in without a name to type. `glass` is for the home page, where a picture sits behind it. */
export function ExploreMenu({ glass = false }: { glass?: boolean }) {
  return (
    <nav aria-label={HOME.explore} className={styles.menu} data-glass={glass || undefined}>
      {MENU.map(({ label, href, Icon }) => (
        <Link key={href} href={href} className={styles.tile}>
          <span className={styles.tileIcon}>
            <Icon size={22} />
          </span>
          {label}
        </Link>
      ))}
    </nav>
  );
}
