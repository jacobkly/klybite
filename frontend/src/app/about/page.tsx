import type { Metadata } from "next";
import { AboutView } from "@/components/about/AboutView";
import { SiteHeader } from "@/components/SiteHeader";
import { api } from "@/lib/api-server";
import { JURISDICTION } from "@/lib/config";
import { ABOUT } from "@/lib/copy";
import { loadAbout } from "@/lib/jurisdiction";

// Render per request so a build never needs the API. The API reads are still cached for five minutes.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "About",
  description: ABOUT.lead,
  alternates: { canonical: "/about" },
};

export default async function AboutPage() {
  const bundle = await loadAbout(api, JURISDICTION);
  return (
    <>
      <SiteHeader current="about" />
      <main id="main">
        <AboutView bundle={bundle} />
      </main>
    </>
  );
}
