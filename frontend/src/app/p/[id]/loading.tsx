import { LoadingPage } from "@/components/LoadingPage";

/**
 * The real page arrives in the same response, hidden until a script swaps it in for these shapes.
 * With no scripts nothing would swap it, so show it and drop the shapes with plain CSS.
 */
const NO_SCRIPT = `#place-loading { display: none } body > div[hidden][id^="S:"] { display: block !important }`;

export default function Loading() {
  return (
    <>
      <noscript>
        <style>{NO_SCRIPT}</style>
      </noscript>
      <div id="place-loading">
        <LoadingPage variant="place" />
      </div>
    </>
  );
}
