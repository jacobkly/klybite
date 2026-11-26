import { NotFoundView } from "@/components/NotFoundView";
import { SiteHeader } from "@/components/SiteHeader";
import { NOT_FOUND_BODY, NOT_FOUND_TITLE } from "@/lib/copy";

export default function PlaceNotFound() {
  return (
    <>
      <SiteHeader />
      <main id="main">
        <NotFoundView title={NOT_FOUND_TITLE} body={NOT_FOUND_BODY} />
      </main>
    </>
  );
}
