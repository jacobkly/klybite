import { render, screen, within } from "@testing-library/react";
import { createApi } from "@/lib/api";
import { loadReportPlace } from "@/lib/place-data";
import { sampleTransport } from "@/lib/samples-fs";
import type { Place } from "@/lib/types";
import { ReportView } from "./ReportView";

const api = createApi(sampleTransport);
const load = async (id: string) => (await loadReportPlace(api, id))!;

describe("ReportView", () => {
  it("names the place and links back to it", async () => {
    render(<ReportView place={await load("k7gvt5uz")} />);
    expect(screen.getByRole("heading", { level: 1, name: "Report a problem" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Tan Dinh Deli" })).toHaveAttribute("href", "/p/k7gvt5uz");
  });

  it("sends inspection problems to the county with the name it uses", async () => {
    const place = await load("k7gvt5uz");
    render(<ReportView place={place} />);
    const county = screen.getByRole("region", { name: "Contact King County" });
    expect(within(county).getByText(/can't change them/)).toBeInTheDocument();
    expect(within(county).getByText(/lists this place as TAN DINH DELI/)).toBeInTheDocument();
    const link = within(county).getByRole("link", { name: /Search King County's records/ });
    expect(link).toHaveAttribute("href", place.links.official);
    expect(link).toHaveAttribute("target", "_blank");
  });

  it("names the county the place is in", async () => {
    render(<ReportView place={await load("kd5wx6rz")} />);
    const county = screen.getByRole("region", { name: "Contact Snohomish County" });
    expect(within(county).getByRole("link", { name: /Search Snohomish County's records/ })).toBeInTheDocument();
    expect(screen.queryByText(/King County/)).not.toBeInTheDocument();
  });

  it("hides the county link when there isn't one", async () => {
    const a = await load("k7gvt5uz");
    const place: Place = { ...a, links: { ...a.links, official: null } };
    render(<ReportView place={place} />);
    const county = screen.getByRole("region", { name: "Contact King County" });
    expect(within(county).queryByRole("link")).not.toBeInTheDocument();
  });

  it("takes Klybite problems by email, with the place in the subject", async () => {
    render(<ReportView place={await load("k7gvt5uz")} />);
    const ours = screen.getByRole("region", { name: "Something wrong on Klybite" });
    const url = new URL(within(ours).getByRole("link", { name: "Send an email" }).getAttribute("href")!);
    expect(url.protocol + url.pathname).toBe("mailto:hello@klybite.com");
    expect(url.searchParams.get("subject")).toBe("Problem on Tan Dinh Deli (k7gvt5uz)");
  });

  it("sends Klybite problems to a GitHub issue named after the place", async () => {
    render(<ReportView place={await load("k7gvt5uz")} />);
    const ours = screen.getByRole("region", { name: "Something wrong on Klybite" });
    expect(within(ours).getByText(/Issues are public/)).toBeInTheDocument();
    const href = within(ours).getByRole("link", { name: /Open an issue on GitHub/ }).getAttribute("href")!;
    const url = new URL(href);
    expect(`${url.origin}${url.pathname}`).toBe("https://github.com/jacobkly/klybite/issues/new");
    expect(url.searchParams.get("title")).toBe("Problem on Tan Dinh Deli (k7gvt5uz)");
  });
});
