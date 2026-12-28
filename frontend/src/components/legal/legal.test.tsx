import { render, screen, within } from "@testing-library/react";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";
import { SiteFooter } from "@/components/SiteFooter";
import { PRIVACY, TERMS } from "@/lib/legal";
import { ContactView } from "./ContactView";
import { LegalView } from "./LegalView";

describe("LegalView", () => {
  it.each([
    ["Privacy", PRIVACY],
    ["Terms of use", TERMS],
  ])("%s has its date, the short version and every part", (title, doc) => {
    render(<LegalView doc={doc} />);
    expect(screen.getByRole("heading", { level: 1, name: title })).toBeInTheDocument();
    expect(screen.getByText("Dec 28, 2026")).toHaveAttribute("datetime", "2026-12-28");
    const short = screen.getByRole("region", { name: "The short version" });
    expect(within(short).getAllByRole("listitem")).toHaveLength(doc.short.length);
    for (const s of doc.sections) expect(screen.getByRole("region", { name: s.title })).toBeInTheDocument();
  });

  it("says who else sees a visitor's traffic", () => {
    render(<LegalView doc={PRIVACY} />);
    const others = screen.getByRole("region", { name: "Who else is involved" });
    expect(others).toHaveTextContent("Cloudflare");
    expect(others).toHaveTextContent("OpenFreeMap");
  });

  it("points at a part of the About page that exists", () => {
    render(<LegalView doc={PRIVACY} />);
    expect(screen.getByRole("link", { name: "Clear them on the About page" })).toHaveAttribute(
      "href",
      "/about#section-on-this-device",
    );
  });
});

describe("ContactView", () => {
  it("starts a county request with the questions already in it", () => {
    render(<ContactView />);
    const url = new URL(screen.getByRole("link", { name: "Email a county request" }).getAttribute("href")!);
    expect(url.pathname).toBe("hello@klybite.com");
    expect(url.searchParams.get("subject")).toBe("County request");
    expect(url.searchParams.get("body")).toMatch(/County or city and state:/);
  });
});

describe("SiteFooter", () => {
  it("links the pages every visitor should be able to find", () => {
    render(<SiteFooter />);
    const nav = screen.getByRole("navigation", { name: "More about Klybite" });
    for (const [name, href] of [
      ["Contact", "/contact"],
      ["Privacy", "/privacy"],
      ["Terms", "/terms"],
    ] as const) {
      expect(within(nav).getByRole("link", { name })).toHaveAttribute("href", href);
    }
    expect(screen.getByRole("contentinfo")).toHaveTextContent("Not a government website");
  });
});

describe("search engines", () => {
  it("get the fixed pages and not the sample data", () => {
    const paths = sitemap().map((p) => new URL(p.url).pathname);
    expect(paths).toEqual(expect.arrayContaining(["/", "/map", "/discover/recent-closures", "/privacy", "/terms"]));
    expect(robots().rules).toMatchObject({ allow: "/", disallow: "/mock/" });
  });
});
