import { describe, expect, it } from "vitest";
import type { Mix } from "@/lib/map-data";
import { isMarked, ringArcs, ringMix, ringName, ringSize, shortCount } from "./rings";

const mix = (over: Partial<Mix>): Mix => ({ A: 0, B: 0, C: 0, D: 0, NEW: 0, ...over });

describe("ring names", () => {
  it("carry the counts there and back", () => {
    const m = mix({ A: 12, C: 3, NEW: 4 });
    expect(ringName(m)).toBe("kly-ring|12|0|3|0|4");
    expect(ringMix(ringName(m))).toEqual(m);
    expect(isMarked(ringName(m))).toBe(false);
  });

  it("say when a place inside was closed recently", () => {
    const m = mix({ A: 12, D: 1 });
    expect(ringName(m, true)).toBe("kly-ring|12|0|0|1|0|x");
    expect(ringMix(ringName(m, true))).toEqual(m);
    expect(isMarked(ringName(m, true))).toBe(true);
  });

  it("aren't mistaken for other images", () => {
    for (const name of ["kly-pin-A", "kly-ring|1|2", "kly-ring|a|0|0|0|0", "kly-ring|1|2|x", ""]) expect(ringMix(name)).toBeNull();
  });
});

describe("ringArcs", () => {
  it("goes all the way around, in letter order, by share", () => {
    const arcs = ringArcs(mix({ A: 50, B: 25, D: 25 }));
    expect(arcs.map((a) => a.key)).toEqual(["A", "B", "D"]);
    expect(arcs[0]).toEqual({ key: "A", from: 0, to: 0.5 });
    expect(arcs.at(-1)!.to).toBeCloseTo(1);
  });

  it("keeps a sliver for one D among a thousand", () => {
    const d = ringArcs(mix({ A: 999, D: 1 })).at(-1)!;
    expect(d.to - d.from).toBeGreaterThan(0.03);
  });

  it("is one full circle for a single letter", () => {
    expect(ringArcs(mix({ B: 7 }))).toEqual([{ key: "B", from: 0, to: 1 }]);
  });
});

describe("ringSize", () => {
  it("grows with the count and is never under 44 px", () => {
    const sizes = [2, 20, 100, 400, 1500].map(ringSize);
    expect(sizes[0]).toBe(44);
    expect([...sizes].sort((a, b) => a - b)).toEqual(sizes);
    expect(new Set(sizes).size).toBe(5);
  });
});

describe("shortCount", () => {
  it("shortens thousands", () => {
    expect([7, 999, 1000, 1234, 16204].map(shortCount)).toEqual(["7", "999", "1k", "1.2k", "16k"]);
  });
});
