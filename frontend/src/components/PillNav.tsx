import Link from "next/link";
import type { ComponentType } from "react";
import { NAV } from "@/lib/copy";
import { HomeIcon, InfoIcon, MapIcon, SparkIcon } from "./icons";
import styles from "./PillNav.module.css";

export type NavItem = "home" | "map" | "discover" | "about";

const ITEMS: { key: NavItem; href: string; Icon: ComponentType<{ size?: number }> }[] = [
  { key: "home", href: "/", Icon: HomeIcon },
  { key: "map", href: "/map", Icon: MapIcon },
  { key: "discover", href: "/discover", Icon: SparkIcon },
  { key: "about", href: "/about", Icon: InfoIcon },
];

type Props = {
  current?: NavItem;
  /** Over the live map. Blurring a moving map is slow on phones, so it's nearly solid there. */
  solid?: boolean;
  className?: string;
};

/** The floating glass nav on phones and tablets. Each item is a line icon with its label. The current one sits in its own bubble. */
export function PillNav({ current, solid = false, className }: Props) {
  return (
    <nav aria-label={NAV.label} className={`${styles.nav} ${className ?? ""}`} data-solid={solid || undefined}>
      {ITEMS.map(({ key, href, Icon }) => (
        <Link
          key={key}
          href={href}
          className={styles.item}
          aria-current={key === current ? "page" : undefined}
        >
          <Icon size={22} />
          <span className={styles.label}>{NAV[key]}</span>
        </Link>
      ))}
    </nav>
  );
}
