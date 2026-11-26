import { PageSkeleton, type SkeletonVariant } from "./PageSkeleton";
import { SiteHeader } from "./SiteHeader";

/** What a route's loading.tsx shows: the real header, then shapes where the page will be. */
export function LoadingPage({ variant }: { variant: SkeletonVariant }) {
  return (
    <>
      <SiteHeader />
      <main id="main">
        <PageSkeleton variant={variant} />
      </main>
    </>
  );
}
