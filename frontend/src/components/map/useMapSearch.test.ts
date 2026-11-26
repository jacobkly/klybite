import { act, renderHook } from "@testing-library/react";
import searchSample from "@samples/search.json";
import { ApiError } from "@/lib/api";
import { BUSY, SEARCH } from "@/lib/copy";
import type { PlaceSummary } from "@/lib/types";
import { roundHere, useMapSearch } from "./useMapSearch";

const search = vi.fn();
vi.mock("@/lib/api-client", () => ({ clientApi: { search: (p: unknown) => search(p) } }));

const results = searchSample.data as PlaceSummary[];

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

beforeEach(() => search.mockReset());

describe("useMapSearch", () => {
  it("searches without a location and keeps the results", async () => {
    search.mockResolvedValue({ data: results });
    const { result } = renderHook(() => useMapSearch());
    expect(result.current.search).toBeNull();

    await act(() => result.current.run("pho"));
    expect(search).toHaveBeenCalledWith({ q: "pho", limit: 50 });
    expect(result.current.search).toEqual({ q: "pho", status: "ready", places: results, error: null, fit: true });
  });

  it("shows it's loading, and a new search doesn't show the old one's places", async () => {
    search.mockResolvedValueOnce({ data: results });
    const { result } = renderHook(() => useMapSearch());
    await act(() => result.current.run("pho"));

    const next = deferred<{ data: PlaceSummary[] }>();
    search.mockReturnValueOnce(next.promise);
    act(() => void result.current.run("tacos"));
    expect(result.current.search).toMatchObject({ q: "tacos", status: "loading", places: [] });
    await act(async () => next.resolve({ data: [] }));
    expect(result.current.search).toMatchObject({ q: "tacos", status: "ready", places: [] });
  });

  it("searches the area on screen with a rounded center, keeps the list while it loads, and doesn't move the map", async () => {
    search.mockResolvedValueOnce({ data: results });
    const { result } = renderHook(() => useMapSearch());
    await act(() => result.current.run("pho"));

    const next = deferred<{ data: PlaceSummary[] }>();
    search.mockReturnValueOnce(next.promise);
    act(() => void result.current.run("pho", { lat: 47.612345, lng: -122.334567 }));
    expect(search).toHaveBeenLastCalledWith({ q: "pho", limit: 50, lat: 47.612, lng: -122.335 });
    expect(result.current.search).toMatchObject({ status: "loading", places: results });
    await act(async () => next.resolve({ data: results.slice(0, 2) }));
    expect(result.current.search).toMatchObject({ status: "ready", places: results.slice(0, 2), fit: false });
  });

  it("only shows the latest search when answers come back out of order", async () => {
    const slow = deferred<{ data: PlaceSummary[] }>();
    search.mockReturnValueOnce(slow.promise).mockResolvedValueOnce({ data: results.slice(0, 1) });
    const { result } = renderHook(() => useMapSearch());
    act(() => void result.current.run("ph"));
    await act(() => result.current.run("pho"));
    await act(async () => slow.resolve({ data: results }));
    expect(result.current.search).toMatchObject({ q: "pho", places: results.slice(0, 1) });
  });

  it("says when search fails, and when the API is busy", async () => {
    search.mockRejectedValueOnce(new Error("down"));
    const { result } = renderHook(() => useMapSearch());
    await act(() => result.current.run("pho"));
    expect(result.current.search).toMatchObject({ status: "error", error: SEARCH.failed });

    search.mockRejectedValueOnce(new ApiError({ type: "about:blank", title: "Too many requests", status: 429 }));
    await act(() => result.current.run("pho"));
    expect(result.current.search).toMatchObject({ status: "error", error: BUSY });
  });

  it("clears, and ignores a search that was still loading", async () => {
    const slow = deferred<{ data: PlaceSummary[] }>();
    search.mockReturnValueOnce(slow.promise);
    const { result } = renderHook(() => useMapSearch());
    act(() => void result.current.run("pho"));
    act(() => result.current.clear());
    await act(async () => slow.resolve({ data: results }));
    expect(result.current.search).toBeNull();
  });

  it("clears for an empty query instead of searching", async () => {
    const { result } = renderHook(() => useMapSearch());
    await act(() => result.current.run(""));
    expect(search).not.toHaveBeenCalled();
    expect(result.current.search).toBeNull();
  });
});

describe("roundHere", () => {
  it("rounds to three decimals, about a city block", () => {
    expect(roundHere({ lat: 47.60621, lng: -122.33207 })).toEqual({ lat: 47.606, lng: -122.332 });
  });
});
