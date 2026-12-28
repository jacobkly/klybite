import type { ReactNode } from "react";
import { Awning } from "./Awning";
import type { ShopTone } from "./tones";
import styles from "./shop.module.css";

/** The black band a shop has its name on, over its awning. Without a tone it's a plain street sign. */
export function ShopBand({ tone, children }: { tone?: ShopTone; children: ReactNode }) {
  return (
    <div className={styles.top} data-awning={tone && "yes"}>
      <div className={styles.name}>{children}</div>
      {tone && <Awning tone={tone} />}
    </div>
  );
}
