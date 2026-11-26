import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ApiError } from "@/lib/api";
import { NOT_FOUND_TITLE, SPLIT } from "@/lib/copy";
import { SplitPlace } from "./SplitPlace";

const fail = vi.hoisted(() => ({ next: null as Error | null }));

vi.mock("@/lib/api-client", async () => {
  const { createApi } = await import("@/lib/api");
  const { sampleTransport } = await import("@/lib/samples-fs");
  const api = createApi(sampleTransport);
  const place: typeof api.place = (id) => (fail.next ? Promise.reject(fail.next) : api.place(id));
  return { clientApi: { ...api, place } };
});

const NOW = new Date("2026-11-25T12:00:00Z");

afterEach(() => {
  fail.next = null;
});

describe("SplitPlace", () => {
  it("loads the place into a condensed page beside the map", async () => {
    const onMap = vi.fn();
    render(<SplitPlace id="k7gvt5uz" onMap={onMap} now={NOW} />);
    const pane = screen.getByRole("complementary", { name: "Place" });
    expect(pane).toHaveAttribute("aria-busy", "true");

    const name = await screen.findByRole("heading", { level: 1 });
    expect(name).toBeInTheDocument();
    expect(pane).toHaveAttribute("aria-busy", "false");
    expect(pane.querySelector("article")).toHaveAttribute("data-condensed");
    // One switch, the split's own
    expect(screen.getAllByRole("navigation", { name: "Place view" })).toHaveLength(1);

    await userEvent.click(screen.getByRole("button", { name: "Map" }));
    expect(onMap).toHaveBeenCalledOnce();
  });

  it("says so when the place doesn't exist", async () => {
    render(<SplitPlace id="nope0000" onMap={vi.fn()} now={NOW} />);
    expect(await screen.findByText(NOT_FOUND_TITLE)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Map" })).toBeInTheDocument();
  });

  it("offers to try again when loading fails", async () => {
    fail.next = new ApiError({ type: "about:blank", title: "Server error", status: 500 });
    render(<SplitPlace id="k7gvt5uz" onMap={vi.fn()} now={NOW} />);
    expect(await screen.findByRole("alert")).toHaveTextContent(SPLIT.failed);

    fail.next = null;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("heading", { level: 1 })).toBeInTheDocument();
  });
});
