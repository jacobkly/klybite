import { HALF, PEEK, detentTop, pinOffset, settle } from "./sheet";

const H = 800;

describe("detentTop", () => {
  it("puts the sheet at 70% by default, full at the top and peek near the bottom", () => {
    expect(HALF).toBe(0.7);
    expect(detentTop("half", H)).toBe(240);
    expect(detentTop("full", H)).toBe(0);
    expect(detentTop("peek", H)).toBe(H - PEEK);
    expect(detentTop("closed", H)).toBe(H);
  });

  it("never puts peek above the top on a tiny frame", () => {
    expect(detentTop("peek", 50)).toBe(0);
  });
});

describe("settle", () => {
  it("lands on the nearest detent after a slow drag", () => {
    expect(settle(260, 0, H)).toBe("half");
    expect(settle(60, 0, H)).toBe("full");
    expect(settle(H - PEEK + 20, 0, H)).toBe("peek");
  });

  it("closes when dragged slowly most of the way down", () => {
    expect(settle(H - 20, 0, H)).toBe("closed");
  });

  it("moves one detent in the direction of a flick", () => {
    // From just below half, a flick up goes to half, not past it.
    expect(settle(250, -1, H)).toBe("half");
    // From half, a flick up goes full and a flick down goes to peek.
    expect(settle(240, -1, H)).toBe("full");
    expect(settle(240, 1, H)).toBe("peek");
    // From peek, a flick down closes.
    expect(settle(H - PEEK, 1, H)).toBe("closed");
  });

  it("ignores slow movement when deciding on a flick", () => {
    expect(settle(240, 0.1, H)).toBe("half");
    expect(settle(240, -0.1, H)).toBe("half");
  });

  it("stays in range past either end", () => {
    expect(settle(-40, -2, H)).toBe("full");
    expect(settle(H + 40, 2, H)).toBe("closed");
  });
});

describe("pinOffset", () => {
  it("centers the pin in the map that's left above the sheet", () => {
    // The visible map is the top 240px, so its middle is 280px above the frame's middle.
    expect(pinOffset(H, 240)).toBe(-280);
  });

  it("keeps the pin clear of the search bar and the credit", () => {
    // 100px covered on top leaves 100 to 240, so the middle is 170.
    expect(pinOffset(H, 240, 100)).toBe(-230);
    expect(pinOffset(H, 240, 700)).toBe(-160);
  });

  it("doesn't move anything when no sheet covers the map", () => {
    expect(pinOffset(H, H)).toBe(0);
  });
});
