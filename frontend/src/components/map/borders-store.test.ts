import { act, renderHook } from "@testing-library/react";
import { BORDERS_KEY, setBordersShown, useBordersShown } from "./borders-store";

beforeEach(() => window.localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe("borders store", () => {
  it("shows borders until this device turns them off, and only saves that", () => {
    const { result } = renderHook(() => useBordersShown());
    expect(result.current).toBe(true);
    act(() => setBordersShown(false));
    expect(result.current).toBe(false);
    expect(window.localStorage.getItem(BORDERS_KEY)).toBe("off");
    act(() => setBordersShown(true));
    expect(result.current).toBe(true);
    expect(window.localStorage.getItem(BORDERS_KEY)).toBeNull();
  });

  it("still works for this visit when storage is blocked", () => {
    const blocked = () => {
      throw new Error("blocked");
    };
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(blocked);
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(blocked);
    const { result } = renderHook(() => useBordersShown());
    expect(result.current).toBe(true);
    act(() => setBordersShown(false));
    expect(result.current).toBe(false);
    vi.restoreAllMocks();
    act(() => setBordersShown(true));
    expect(result.current).toBe(true);
  });
});
