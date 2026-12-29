import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";

// The site doesn't link to its own code or mention it (design brief, decisions log).
describe("the website's own code", () => {
  it("never names the repo", () => {
    const src = resolve(process.cwd(), "src");
    const files = readdirSync(src, { recursive: true, encoding: "utf8" }).filter(
      (file) => /\.(ts|tsx|css)$/.test(file) && !/\.test\.tsx?$/.test(file),
    );
    expect(files.length).toBeGreaterThan(50);
    const naming = files.filter((file) => /github|open source/i.test(readFileSync(join(src, file), "utf8")));
    expect(naming).toEqual([]);
  });
});
