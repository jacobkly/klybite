/** A click as far as links care. A real MouseEvent fits, and so does a React one. */
type Click = Pick<MouseEvent, "button" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey"> & {
  target: EventTarget | null;
};

const PLACE_PATH = /^\/p\/([^/?#]+)$/;

/**
 * The place a click on a link to `/p/{id}` would open, or null when the browser should handle
 * it as usual: another kind of link, a new tab or window, or a link marked `data-full-page`.
 * The wide map uses this to open places beside itself instead of leaving the page.
 */
export function placeLinkId(e: Click): string | null {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return null;
  const link = linkAt(e.target);
  if (!link || link.hasAttribute("data-full-page") || link.getAttribute("target")) return null;
  return linkedPlace(link);
}

/** The place a row is about, from whatever part of it is under the mouse or has focus. */
export function placeAt(target: EventTarget | null): string | null {
  const link = linkAt(target);
  return link && linkedPlace(link);
}

function linkAt(target: EventTarget | null): Element | null {
  return target instanceof Element ? target.closest("a[href]") : null;
}

function linkedPlace(link: Element): string | null {
  const match = PLACE_PATH.exec(link.getAttribute("href") ?? "");
  return match ? decodeURIComponent(match[1]!) : null;
}
