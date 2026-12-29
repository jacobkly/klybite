import type { Mix } from "@/lib/map-data";
import styles from "./MapSummary.module.css";
import { ringArcs } from "./rings";

/** A small ring like the ones on the map, with how many places it stands for when there's a count. */
export function RingSign({ mix, count, className }: { mix: Mix; count?: number; className?: string }) {
  const arcs = ringArcs(mix);
  // A ring of one letter has nothing to keep apart
  const gap = arcs.length > 1 ? 2.5 : 0;
  return (
    <svg
      viewBox="0 0 36 36"
      width={36}
      height={36}
      aria-hidden="true"
      className={[styles.ring, className].filter(Boolean).join(" ")}
    >
      {arcs.map(({ key, from, to }) => (
        <circle
          key={key}
          data-tier={key}
          cx={18}
          cy={18}
          r={14}
          pathLength={100}
          strokeDasharray={`${(to - from) * 100 - gap} 100`}
          strokeDashoffset={-from * 100}
          transform="rotate(-90 18 18)"
        />
      ))}
      {count !== undefined && (
        <text x={18} y={18} textAnchor="middle" dominantBaseline="central">
          {count}
        </text>
      )}
    </svg>
  );
}
