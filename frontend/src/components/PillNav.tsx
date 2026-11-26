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

/** The phone's floating glass nav. Each item is a line icon with its label. The current one sits in its own bubble. */
export function PillNav({ current, className }: { current: NavItem; className?: string }) {
  return (
    <nav aria-label={NAV.label} className={`${styles.nav} ${className ?? ""}`}>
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
