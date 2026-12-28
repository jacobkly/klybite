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

  it("draws Discover: its street of shops, the story, the closures and two feeds", () => {
    const el = shapes("discover");
    expect(el.querySelectorAll("[data-shape=shop]")).toHaveLength(4);
    expect(el.querySelectorAll("[data-shape=story]")).toHaveLength(1);
    expect(el.querySelectorAll("[data-shape=panel]")).toHaveLength(1);
    expect(el.querySelectorAll("[data-shape=column]")).toHaveLength(2);
  });

  it("holds the band over a list page, and a plain title on a text page", () => {
    expect(shapes("list").querySelector("[data-shape=band]")).not.toBeNull();
    expect(shapes("narrow").querySelector("[data-shape=band]")).not.toBeNull();
    expect(shapes("text").querySelector("[data-shape=band]")).toBeNull();
  });

  it("holds the map's spot on pages that have one", () => {
    const { container } = render(<PageSkeleton variant="list" map="chain" />);
    expect(container.querySelector("[data-map=chain] [data-shape=map]")).not.toBeNull();
    expect(shapes("list").querySelector("[data-shape=map]")).toBeNull();
  });
});
