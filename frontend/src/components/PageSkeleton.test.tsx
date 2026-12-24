import { render } from "@testing-library/react";
import { PageSkeleton } from "./PageSkeleton";

const shapes = (variant: Parameters<typeof PageSkeleton>[0]["variant"]) =>
  render(<PageSkeleton variant={variant} />).container.querySelector('[aria-hidden="true"]')!;

describe("PageSkeleton", () => {
  it("draws a place page: name, sign and actions, then what inspectors found", () => {
    const el = shapes("place");
    expect(el.querySelector("[data-shape=sign]")).not.toBeNull();
    expect(el.querySelectorAll("[data-shape=pill]")).toHaveLength(3);
    expect(el.querySelectorAll("[data-shape=row]")).toHaveLength(4);
  });

  it("draws a list with its summary beside it", () => {
    const el = shapes("list");
    expect(el.querySelectorAll("[data-shape=row]")).toHaveLength(6);
    expect(el.querySelectorAll("[data-shape=block]")).toHaveLength(1);
  });

  it("draws three feeds side by side", () => {
    expect(shapes("feeds").querySelectorAll("[data-shape=column]")).toHaveLength(3);
  });

  it("holds the map's spot on pages that have one", () => {
    const { container } = render(<PageSkeleton variant="list" map="chain" />);
    expect(container.querySelector("[data-map=chain] [data-shape=map]")).not.toBeNull();
    expect(shapes("list").querySelector("[data-shape=map]")).toBeNull();
  });

  it("draws the title and the search bar above the rows", () => {
    const el = shapes("search");
    const order = [...el.querySelectorAll("[data-shape]")].map((s) => s.getAttribute("data-shape"));
    expect(order.slice(0, 3)).toEqual(["title", "search", "row"]);
    expect(el.querySelectorAll("[data-shape=row]")).toHaveLength(6);
  });
});
