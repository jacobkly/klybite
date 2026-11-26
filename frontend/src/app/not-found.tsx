import { NotFoundView } from "@/components/NotFoundView";
import { SiteHeader } from "@/components/SiteHeader";

export default function NotFound() {
  return (
    <>
      <SiteHeader />
      <main id="main">
        <NotFoundView
          title="We couldn't find that page."
          body="The link may be old or mistyped. Try a search or open the map."
        />
      </main>
    </>
  );
}
