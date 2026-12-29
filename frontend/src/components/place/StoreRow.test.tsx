import { render, screen, within } from "@testing-library/react";
import storeSample from "@samples/place-store-counter.json";
import type { Place } from "@/lib/types";
import { CounterList, ListRow } from "./StoreRow";
import { permitsOf } from "@/lib/stores";

const store = (storeSample as unknown as { data: Place }).data;
const NOW = new Date("2026-12-28T12:00:00Z");

describe("ListRow", () => {
  it("shows a store once, closed up, with the mix in words and no letter of its own", () => {
    render(<ListRow place={store} now={NOW} />);
    const row = screen.getByRole("group");
    expect(row).not.toHaveAttribute("open");
    const summary = row.querySelector("summary")!;
    expect(summary).toHaveTextContent("H Mart");
    expect(summary).toHaveTextContent("6 counters, 3 with an A and 3 with a B");
    expect(summary.querySelector("a")).toBeNull();
  });

  it("holds a link to every counter, each with its own name and rating", () => {
    const { container } = render(<ListRow place={store} now={NOW} />);
    const links = [...container.querySelectorAll("li a")];
    expect(links.map((a) => a.getAttribute("href"))).toEqual(store.counters.map((c) => `/p/${c.id}`));
    for (const [i, c] of store.counters.entries()) {
      expect(links[i]).toHaveTextContent(c.name!);
      expect(links[i]!.getAttribute("aria-label")).toContain(c.name!);
    }
  });

  it("says which counter is closed", () => {
    const shut = store.counters[2]!;
    const { container } = render(<ListRow place={{ ...store, closed_counters: [shut.id] }} now={NOW} />);
    const summary = container.querySelector("summary")!;
    expect(summary).toHaveTextContent(/closed/i);
    expect(summary).toHaveTextContent(shut.name!);
    const said = [...container.querySelectorAll("li a")].filter((a) => /closed/i.test(a.textContent ?? ""));
    expect(said.map((a) => a.getAttribute("href"))).toEqual([`/p/${shut.id}`]);
  });

  it("gives its street even without a spot on the map, unless it's all food trucks", () => {
    const where = (type: string) => {
      const counters = store.counters.map((c) => ({ ...c, type }));
      const { container } = render(<ListRow place={{ ...store, type: "food_truck", location: null, counters }} now={NOW} />);
      return container.querySelector("summary")!.textContent;
    };
    expect(where("restaurant")).toContain("31217 Pacific Hwy S");
    expect(where("restaurant")).not.toMatch(/food truck|No map location/);
    expect(where("food_truck")).toContain("6 food trucks");
    expect(where("food_truck")).not.toMatch(/Mobile food truck|Pacific Hwy/);
  });

  it("is a plain row for a place with one permit", () => {
    const { container } = render(<ListRow place={{ ...store, counters: [], counter: null, permits: 1 }} now={NOW} />);
    expect(container.querySelector("details")).toBeNull();
    expect(screen.getByRole("link")).toHaveAttribute("href", `/p/${store.id}`);
  });
});

describe("CounterList", () => {
  it("marks the counter whose page this is", () => {
    render(<CounterList permits={permitsOf(store)} current={store.id} now={NOW} />);
    const list = screen.getByRole("list");
    const here = within(list).getAllByRole("link").filter((a) => a.getAttribute("aria-current") === "page");
    expect(here.map((a) => a.getAttribute("href"))).toEqual([`/p/${store.id}`]);
  });
});
