import { render, screen } from "@testing-library/react";
import { MapSummary } from "./MapSummary";

describe("MapSummary", () => {
  it("says how many places are on screen and how many of the rated ones have an A", () => {
    render(
      <MapSummary shown={1000} mix={{ A: 73, B: 20, C: 5, D: 2, NEW: 900 }}>
        keys
      </MapSummary>,
    );
    expect(screen.getByRole("heading", { name: "1,000 places in view" })).toBeInTheDocument();
    // Places with no letter don't count against anyone
    expect(screen.getByText("73% of the rated ones have an A.")).toBeInTheDocument();
  });

  it("makes no claim when nothing in view has a rating", () => {
    render(
      <MapSummary shown={2} mix={{ A: 0, B: 0, C: 0, D: 0, NEW: 2 }}>
        keys
      </MapSummary>,
    );
    expect(screen.getByRole("heading", { name: "2 places in view" })).toBeInTheDocument();
    expect(screen.queryByText(/%/)).not.toBeInTheDocument();
  });

  it("says what a picked letter is out of, instead of a share that isn't about it", () => {
    render(
      <MapSummary shown={29} mix={{ A: 1860, B: 447, C: 204, D: 29, NEW: 435 }}>
        keys
      </MapSummary>,
    );
    expect(screen.getByText("Out of 2,975 in this part of the map.")).toBeInTheDocument();
    expect(screen.queryByText(/%/)).not.toBeInTheDocument();
  });

  it("says the places are loading", () => {
    render(
      <MapSummary shown={0} mix={null}>
        keys
      </MapSummary>,
    );
    expect(screen.getByRole("heading", { name: "Loading places" })).toBeInTheDocument();
  });
});
