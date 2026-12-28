import { commonTone } from "./tones";

describe("commonTone", () => {
  it("is the letter most places have", () => {
    expect(commonTone({ A: 3, B: 9, C: 2, NEW: 40 })).toBe("B");
  });

  it("goes to the better letter on a tie", () => {
    expect(commonTone({ A: 4, D: 4 })).toBe("A");
  });

  it("is gray when nothing is rated", () => {
    expect(commonTone({ NEW: 12 })).toBe("NEW");
    expect(commonTone({})).toBe("NEW");
  });
});
