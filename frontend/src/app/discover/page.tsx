import type { Metadata } from "next";
import { DiscoverView } from "@/components/lists/DiscoverView";
import { SiteHeader } from "@/components/SiteHeader";
import { api } from "@/lib/api-server";
import { FEEDS } from "@/lib/copy";
import { loadFeeds } from "@/lib/lists";

// Render per request so a build never needs the API. The API reads are still cached for five minutes.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: FEEDS.title,
  description: FEEDS.lead,
  alternates: { canonical: "/discover" },
};

export default async function DiscoverPage() {
  const bundle = await loadFeeds(api);
  return (
    <>
      <SiteHeader current="discover" />
      <main id="main">
        <DiscoverView bundle={bundle} />
      </main>
    </>
  );
}
