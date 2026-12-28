import type { ShopTone } from "./tones";
import styles from "./shop.module.css";

/**
 * A shop's striped awning. Give it every tone it will ever show, so a change is only a fade.
 * It fills the width of whatever it's in, and `--awning` sets its height.
 */
export function Awning({ tone, tones = [tone], className = "" }: { tone: ShopTone; tones?: readonly ShopTone[]; className?: string }) {
  return (
    <div className={`${styles.awning} ${className}`} aria-hidden="true">
      {tones.map((t) => (
        <span key={t} data-tone={t} data-on={t === tone || undefined} />
      ))}
    </div>
  );
}
