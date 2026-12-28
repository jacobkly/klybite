import { LOADING } from "@/lib/copy";
import discover from "./lists/discover.module.css";
import lists from "./lists/lists.module.css";
import place from "./place/place.module.css";
import styles from "./PageSkeleton.module.css";
import shop from "./shop/shop.module.css";

export type SkeletonVariant = "place" | "list" | "narrow" | "text" | "discover";

/** Which list page a map sits on. Chains get one on tablets too. */
export type ListMapKind = "chain" | "area" | "feed";

type ShapeProps = { shape: "line" | "title" | "sign" | "pill" | "row" | "block" | "shop" | "panel" | "band" | "story"; width?: string };

/** One gray shape. The width is a percentage so lines read as text of different lengths. */
function Shape({ shape, width }: ShapeProps) {
  return <span data-shape={shape} className={`${styles.shape} ${styles[shape]}`} style={width ? { width } : undefined} />;
}

function Rows({ count = 6 }: { count?: number }) {
  return (
    <div className={lists.list}>
      {Array.from({ length: count }, (_, i) => (
        <Shape key={i} shape="row" />
      ))}
    </div>
  );
}

/** A page's title and what's around it. List pages have theirs on a shop's black band. */
function Header({ title = "title" }: { title?: "title" | "band" }) {
  return (
    <div className={lists.header}>
      <Shape shape="line" width="30%" />
      <Shape shape={title} width={title === "title" ? "60%" : undefined} />
      <Shape shape="line" width="80%" />
    </div>
  );
}

function Body({ variant, map }: { variant: SkeletonVariant; map?: ListMapKind }) {
  switch (variant) {
    case "list":
      return (
        <>
          {/* A chain's best and lowest rated places come before the long list */}
          <div className={map === "chain" ? lists.side : lists.main}>
            <Rows />
          </div>
          <div className={map === "chain" ? lists.main : lists.side}>
            <Shape shape="block" />
          </div>
        </>
      );
    case "text":
      return (
        <div className={lists.main}>
          <Shape shape="block" />
          <Shape shape="block" />
        </div>
      );
    default:
      return (
        <div className={lists.main}>
          <Rows />
        </div>
      );
  }
}

/** The place page: the panel with its name, buttons and sign, then what inspectors found. */
function PlaceShapes() {
  return (
    <>
      <div className={place.stand}>
        <div className={`${place.header} ${styles.lines}`}>
          <Shape shape="title" width="85%" />
          <Shape shape="line" width="60%" />
          <Shape shape="line" width="40%" />
        </div>
        <div className={place.sign}>
          <Shape shape="sign" />
        </div>
        <div className={`${place.actions} ${styles.pills}`}>
          <Shape shape="pill" />
          <Shape shape="pill" />
          <Shape shape="pill" />
        </div>
      </div>
      <div className={place.part}>
        <div className={styles.lines}>
          <Shape shape="title" width="70%" />
          <Shape shape="line" width="90%" />
        </div>
        <Rows count={4} />
      </div>
    </>
  );
}

/** Discover: its street of shops, the story, the closures beside the map, then two feeds. */
function DiscoverShapes() {
  return (
    <>
      <Header />
      <div className={shop.street}>
        {[0, 1, 2, 3].map((i) => (
          <Shape key={i} shape="shop" />
        ))}
      </div>
      <Shape shape="story" />
      <div className={discover.lead} data-map>
        <Shape shape="panel" />
        <div data-shape="map" className={discover.map} />
      </div>
      <div className={discover.pair}>
        {[0, 1].map((i) => (
          <div key={i} data-shape="column" className={lists.list}>
            <Shape shape="line" width="50%" />
            <Rows count={5} />
          </div>
        ))}
      </div>
    </>
  );
}

/**
 * Gray shapes in the real page's layout while it loads, so nothing jumps when it arrives.
 * Screen readers hear "Loading" once and skip the shapes. `map` holds the spot of the map
 * beside a list, the same way the page does.
 */
export function PageSkeleton({ variant, map }: { variant: SkeletonVariant; map?: ListMapKind }) {
  const outer = variant === "place" ? place.page : lists.page;
  const single = variant === "narrow" || variant === "text";

  return (
    <div className={outer} aria-busy="true" data-variant={variant} data-map={map}>
      <p role="status" className="visually-hidden">
        {LOADING}
      </p>
      <div aria-hidden="true" className={`${styles.shapes} ${variant === "place" ? styles.placeShapes : ""}`}>
        {variant === "place" ? (
          <PlaceShapes />
        ) : variant === "discover" ? (
          <DiscoverShapes />
        ) : (
          <div className={`${lists.layout} ${single ? lists.single : ""}`}>
            <Header title={variant === "text" ? "title" : "band"} />
            <Body variant={variant} map={map} />
            {map && <div data-shape="map" className={lists.map} />}
          </div>
        )}
      </div>
    </div>
  );
}
