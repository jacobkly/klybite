import storeSample from "@samples/place-store-counter.json";
import { counterLabel, counterOf, countersCount, fullName, isStore, permitsOf } from "./stores";
import type { Counter, Place } from "./types";

const store = (storeSample as unknown as { data: Place }).data;
const alone = { ...store, counters: [], counter: null, permits: 1 };
const counter = (over: Partial<Counter>): Counter => ({ ...store.counters[0]!, ...over });

describe("stores", () => {
  it("is a store only with more than one counter", () => {
    expect(isStore(store)).toBe(true);
    expect(isStore(alone)).toBe(false);
    expect(isStore({ ...alone, counters: undefined })).toBe(false);
  });

  it("turns each counter into a place with its own page and its own ratings", () => {
    const permits = permitsOf(store);
    expect(permits.map((p) => p.id)).toEqual(store.counters.map((c) => c.id));
    for (const [i, c] of store.counters.entries()) {
      expect(permits[i]!.klybite).toEqual(c.klybite);
      expect(permits[i]!.native).toEqual(c.native);
      expect(permits[i]!.last_inspection_date).toBe(c.last_inspection_date);
      expect(permits[i]!.address).toEqual(store.address);
    }
    expect(permitsOf(alone)).toEqual([alone]);
  });

  it("names a counter by the county's words, or by its kind when there are none", () => {
    expect(counterLabel(counter({ name: "Deli" }))).toBe("Deli");
    expect(counterLabel(counter({ name: null, type: "bakery", seating: null }))).toBe("Bakery");
  });

  it("says which counter it is after the store's name", () => {
    const named = { ...store, display_name: "Corner Market", counter: "Deli" };
    expect(fullName(named)).toBe("Corner Market (Deli)");
    expect(counterOf(alone)).toBeNull();
    expect(fullName({ ...alone, display_name: "Corner Market" })).toBe("Corner Market");
  });

  it("counts them as counters, kitchens or food trucks", () => {
    const of = (...types: string[]) => countersCount(types.map((type) => counter({ type })));
    expect(of("grocery", "restaurant")).toBe("2 counters");
    expect(of("restaurant", "restaurant", "restaurant")).toBe("3 kitchens");
    expect(of("food_truck", "food_truck")).toBe("2 food trucks");
  });
});
