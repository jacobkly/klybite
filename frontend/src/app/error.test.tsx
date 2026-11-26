import { act, fireEvent, render, screen } from "@testing-library/react";
import { ApiError, BUSY_DIGEST } from "@/lib/api";
import { BUSY_RETRY_MS } from "@/lib/config";
import ErrorPage from "./error";

const fromServer = (digest: string) => Object.assign(new Error("An error occurred in the Server Components render."), { digest });

afterEach(() => vi.useRealTimers());

describe("the error page", () => {
  it("says Klybite is busy and tries again on its own", () => {
    vi.useFakeTimers();
    const retry = vi.fn();
    render(<ErrorPage error={fromServer(BUSY_DIGEST)} retry={retry} />);
    expect(screen.getByRole("heading", { level: 1, name: "Klybite is busy right now." })).toBeInTheDocument();
    expect(screen.getByText(/Try again in a minute/)).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(BUSY_RETRY_MS - 1));
    expect(retry).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(1));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("knows a busy error thrown on the device too", () => {
    render(
      <ErrorPage error={new ApiError({ type: "about:blank", title: "Too Many Requests", status: 429 })} retry={vi.fn()} />,
    );
    expect(screen.getByRole("heading", { level: 1, name: "Klybite is busy right now." })).toBeInTheDocument();
  });

  it("offers a retry for anything else, without retrying on its own", () => {
    vi.useFakeTimers();
    const retry = vi.fn();
    render(<ErrorPage error={fromServer("2938471")} retry={retry} />);
    expect(screen.getByRole("heading", { level: 1, name: "Something went wrong." })).toBeInTheDocument();
    act(() => vi.advanceTimersByTime(BUSY_RETRY_MS * 2));
    expect(retry).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(retry).toHaveBeenCalledTimes(1);
  });

  it("copes with a thrown value that isn't an Error", () => {
    render(<ErrorPage error="nope" retry={vi.fn()} />);
    expect(screen.getByRole("heading", { level: 1, name: "Something went wrong." })).toBeInTheDocument();
    // The site header stays, so there's always a way out.
    expect(screen.getByRole("link", { name: "Klybite" })).toHaveAttribute("href", "/");
  });
});
