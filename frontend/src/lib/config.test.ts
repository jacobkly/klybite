import { DEFAULT_API, clientBase, serverBase } from "./config";

describe("api base", () => {
  it("defaults to the local api", () => {
    expect(serverBase(undefined)).toBe(DEFAULT_API);
    expect(clientBase(undefined)).toBe(DEFAULT_API);
  });

  it("drops a trailing slash", () => {
    expect(serverBase("https://api.klybite.com/v1/")).toBe("https://api.klybite.com/v1");
  });

  it("uses the samples on the server and the mock route in the browser", () => {
    expect(serverBase("samples")).toBe("samples");
    expect(clientBase("samples")).toBe("/mock/v1");
  });
});
