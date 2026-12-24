import { LOADING } from "@/lib/copy";
import lists from "./lists/lists.module.css";
import place from "./place/place.module.css";
import search from "./search/SearchView.module.css";
import styles from "./PageSkeleton.module.css";

export type SkeletonVariant = "place" | "list" | "narrow" | "text" | "feeds" | "search";

/** Which list page a map sits on. Chains get one on tablets too. */
export type ListMapKind = "chain" | "area" | "feed";

type ShapeProps = { shape: "line" | "title" | "sign" | "pill" | "row" | "block" | "search"; width?: string };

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

function Header() {
  return (
    <div className={lists.header}>
      <Shape shape="line" width="30%" />
      <Shape shape="title" width="60%" />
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
    case "feeds":
      return (
        <div className={`${lists.main} ${lists.feeds}`}>
          {[0, 1, 2].map((i) => (
            <div key={i} data-shape="column" className={lists.list}>
              <Shape shape="line" width="50%" />
              <Rows count={4} />
            </div>
          ))}
        </div>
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

/**
 * Gray shapes in the real page's layout while it loads, so nothing jumps when it arrives.
 * Screen readers hear "Loading" once and skip the shapes. `map` holds the spot of the map
 * beside a list, the same way the page does.
 */
export function PageSkeleton({ variant, map }: { variant: SkeletonVariant; map?: ListMapKind }) {
  const outer =
    variant === "place"
      ? place.page
      : variant === "search"
        ? search.page
        : `${lists.page} ${variant === "narrow" ? lists.narrow : ""}`;
  const single = variant === "feeds" || variant === "narrow" || variant === "text";

  return (
    <div className={outer} aria-busy="true" data-variant={variant} data-map={map}>
      <p role="status" className="visually-hidden">
        {LOADING}
      </p>
      <div aria-hidden="true" className={`${styles.shapes} ${variant === "place" ? styles.placeShapes : ""}`}>
        {variant === "place" ? (
          <PlaceShapes />
        ) : variant === "search" ? (
          <div className={`${search.column} ${styles.searchColumn}`}>
            <Shape shape="title" width="60%" />
            <Shape shape="search" />
            <Rows />
          </div>
        ) : (
          <div className={`${lists.layout} ${single ? lists.single : ""}`}>
            <Header />
            <Body variant={variant} map={map} />
            {map && <div data-shape="map" className={lists.map} />}
          </div>
        )}
      </div>
    </div>
  );
}
