import { PageSkeleton, type ListMapKind, type SkeletonVariant } from "./PageSkeleton";
import type { NavItem } from "./PillNav";
import { SiteHeader } from "./SiteHeader";

/**
 * The real page arrives in the same response, hidden until a script swaps it in for these shapes.
 * With no scripts nothing would swap it, so show it and drop the shapes with plain CSS.
 */
const NO_SCRIPT = `[data-loading-page] { display: none } body > div[hidden][id^="S:"] { display: block !important }`;

/** What a route's loading.tsx shows: the real header, then shapes where the page will be. */
export function LoadingPage({
  variant,
  current,
  map,
}: {
  variant: SkeletonVariant;
  current?: NavItem;
  map?: ListMapKind;
}) {
  return (
    <>
      <noscript>
        <style>{NO_SCRIPT}</style>
      </noscript>
      <div data-loading-page>
        <SiteHeader current={current} />
        <main id="main">
          <PageSkeleton variant={variant} map={map} />
        </main>
      </div>
    </>
  );
}
