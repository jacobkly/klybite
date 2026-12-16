import type { Metadata } from "next";
import { SearchView } from "@/components/search/SearchView";
import { SiteHeader } from "@/components/SiteHeader";
import { api } from "@/lib/api-server";
import { JURISDICTION } from "@/lib/config";
import { SEARCH } from "@/lib/copy";
import { SEARCH_DIMS, parseFilters } from "@/lib/filters";
import { lastUpdated, loadJurisdiction, officialLabels } from "@/lib/jurisdiction";
import { cleanQuery } from "@/lib/search";
import type { AreaRef, PlaceSummary } from "@/lib/types";

export const metadata: Metadata = {
  title: "Search",
  description: "Find any restaurant in King County by name, street or ZIP code.",
  alternates: { canonical: "/search" },
  // Result pages are endless and thin. The place pages are what should be found.
  robots: { index: false, follow: true },
};

type Params = Record<string, string | string[] | undefined>;

async function find(q: string): Promise<{ places: PlaceSummary[] | null; areas: AreaRef[]; failed: boolean }> {
  if (!q) return { places: null, areas: [], failed: false };
  const [places, areas] = await Promise.all([
    api
      .search({ q, limit: 50 })
      .then((r) => r.data)
      .catch(() => null),
    q.length <= 60
      ? api
          .areas({ q, jurisdiction: JURISDICTION, limit: 3 })
          .then((r) => r.data)
          .catch(() => [])
      : [],
  ]);
  return { places, areas, failed: places === null };
}

export default async function SearchPage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  const q = cleanQuery(params.q);
  const [found, here] = await Promise.all([find(q), loadJurisdiction(api, JURISDICTION)]);

  return (
    <>
      <SiteHeader current="search" />
      <main id="main">
        <h1 className="visually-hidden">{SEARCH.title}</h1>
        <SearchView
          // A new search from the header or the home page starts fresh
          key={q}
          initialQuery={q}
          initialResults={found.places}
          initialAreas={found.areas}
          initialFailed={found.failed}
          initialFilters={parseFilters(params, SEARCH_DIMS)}
          openFilters={params.filters === "open"}
          officialLabels={officialLabels(here)}
          updated={lastUpdated(here)}
        />
      </main>
    </>
  );
}
