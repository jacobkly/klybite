import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { ChainView } from "@/components/lists/ChainView";
import { SiteHeader } from "@/components/SiteHeader";
import { api } from "@/lib/api-server";
import { SEO, chainLead } from "@/lib/copy";
import { chainHref, chainQuery, loadChain, type ChainQuery } from "@/lib/lists";

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

// One load per request, shared by the metadata and the page.
const getChain = cache(
  (id: string, sort: ChainQuery["sort"], page: number, county: string | null) =>
    loadChain(api, id, { sort, page, county }),
);

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const [{ id }, q] = await Promise.all([params, searchParams.then(chainQuery)]);
  const bundle = await getChain(id, q.sort, q.page, q.county);
  if (!bundle) return { title: "Chain not found" };
  const { chain } = bundle;
  // A chain in two counties has two pages. One in a single county has just the plain address.
  const county = chain.other_jurisdictions.length > 0 ? chain.jurisdiction.slug : null;
  return {
    title: SEO.chain(chain.name, chain.jurisdiction.short_name),
    description: chainLead(chain.locations, chain.rated_locations, chain.jurisdiction.short_name, chain.permits),
    alternates: { canonical: chainHref(chain.id, { sort: "best", page: 1, county }) },
  };
}

export default async function ChainPage({ params, searchParams }: Props) {
  const [{ id }, q] = await Promise.all([params, searchParams.then(chainQuery)]);
  const bundle = await getChain(id, q.sort, q.page, q.county);
  if (!bundle) notFound();
  return (
    <>
      <SiteHeader />
      <main id="main">
        <ChainView bundle={bundle} query={q} />
      </main>
    </>
  );
}
