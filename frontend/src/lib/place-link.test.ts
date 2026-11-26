import { placeLinkId } from "./place-link";

function clickOn(html: string, init: Partial<MouseEvent> = {}) {
  document.body.innerHTML = html;
  const target = document.querySelector("span");
  return { target, button: 0, metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...init };
}

describe("placeLinkId", () => {
  it("finds the place a plain click on a place link opens", () => {
    expect(placeLinkId(clickOn('<a href="/p/kyzbevsj"><span>Pho 7</span></a>'))).toBe("kyzbevsj");
  });

  it("leaves other links alone", () => {
    expect(placeLinkId(clickOn('<a href="/p/kyzbevsj/report"><span>Report</span></a>'))).toBeNull();
    expect(placeLinkId(clickOn('<a href="/chains/k1"><span>Chain</span></a>'))).toBeNull();
    expect(placeLinkId(clickOn('<a href="https://kingcounty.gov/p/x"><span>Official</span></a>'))).toBeNull();
    expect(placeLinkId(clickOn("<button><span>Not a link</span></button>"))).toBeNull();
  });

  it("lets the full page link go to the full page", () => {
    expect(placeLinkId(clickOn('<a href="/p/kyzbevsj" data-full-page><span>Full page</span></a>'))).toBeNull();
  });

  it("lets a new tab or window open as usual", () => {
    const link = '<a href="/p/kyzbevsj"><span>Pho 7</span></a>';
    expect(placeLinkId(clickOn(link, { metaKey: true }))).toBeNull();
    expect(placeLinkId(clickOn(link, { ctrlKey: true }))).toBeNull();
    expect(placeLinkId(clickOn(link, { shiftKey: true }))).toBeNull();
    expect(placeLinkId(clickOn(link, { button: 1 }))).toBeNull();
    expect(placeLinkId(clickOn('<a href="/p/kyzbevsj" target="_blank"><span>Pho 7</span></a>'))).toBeNull();
  });
});
