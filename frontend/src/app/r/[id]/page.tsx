import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { ShareView } from "@/components/share/ShareView";
import { SiteHeader } from "@/components/SiteHeader";
import { api } from "@/lib/api-server";
import { loadShare, placeMetadata } from "@/lib/share";

type Props = { params: Promise<{ id: string }> };

// One load per request, shared by the metadata and the page.
const getShare = cache((id: string) => loadShare(api, id));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const share = await getShare(id);
  return share ? placeMetadata(share.place, "share") : { title: "Place not found" };
}

export default async function SharePage({ params }: Props) {
  const { id } = await params;
  const share = await getShare(id);
  if (!share) notFound();
  return (
    <>
      <SiteHeader />
      <main id="main">
        <ShareView place={share.place} attribution={share.attribution} />
      </main>
    </>
  );
}
