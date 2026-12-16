import { PageSkeleton, type ListMapKind, type SkeletonVariant } from "./PageSkeleton";
import { SiteHeader, type SitePage } from "./SiteHeader";

/** What a route's loading.tsx shows: the real header, then shapes where the page will be. */
export function LoadingPage({
  variant,
  current,
  map,
}: {
  variant: SkeletonVariant;
  current?: SitePage;
  map?: ListMapKind;
}) {
  return (
    <>
      <SiteHeader current={current} />
      <main id="main">
        <PageSkeleton variant={variant} map={map} />
      </main>
    </>
  );
}
