import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { ChainView } from "@/components/lists/ChainView";
import { SiteHeader } from "@/components/SiteHeader";
import { api } from "@/lib/api-server";
import { chainLead } from "@/lib/copy";
import { chainQuery, loadChain, type ChainQuery } from "@/lib/lists";

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

// One load per request, shared by the metadata and the page.
const getChain = cache((id: string, sort: ChainQuery["sort"], page: number) =>
  loadChain(api, id, { sort, page }),
);

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const [{ id }, q] = await Promise.all([params, searchParams.then(chainQuery)]);
  const bundle = await getChain(id, q.sort, q.page);
  if (!bundle) return { title: "Chain not found" };
  return {
    title: `${bundle.chain.name} locations`,
    description: chainLead(bundle.chain.locations, bundle.chain.rated_locations),
    alternates: { canonical: `/chains/${bundle.chain.id}` },
  };
}

export default async function ChainPage({ params, searchParams }: Props) {
  const [{ id }, q] = await Promise.all([params, searchParams.then(chainQuery)]);
  const bundle = await getChain(id, q.sort, q.page);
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
