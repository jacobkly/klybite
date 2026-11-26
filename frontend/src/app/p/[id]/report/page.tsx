import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { ReportView } from "@/components/report/ReportView";
import { SiteHeader } from "@/components/SiteHeader";
import { api } from "@/lib/api-server";
import { REPORT } from "@/lib/copy";
import { displayName } from "@/lib/format";
import { loadReportPlace } from "@/lib/place-data";

type Props = { params: Promise<{ id: string }> };

// One load per request, shared by the metadata and the page.
const getPlace = cache((id: string) => loadReportPlace(api, id));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const place = await getPlace(id);
  if (!place) return { title: "Place not found" };
  return {
    title: `${REPORT.title} with ${displayName(place)}`,
    description: REPORT.lead,
    alternates: { canonical: `/p/${place.id}/report` },
    // One of these per place adds nothing to search results.
    robots: { index: false, follow: true },
  };
}

export default async function ReportPage({ params }: Props) {
  const { id } = await params;
  const place = await getPlace(id);
  if (!place) notFound();
  return (
    <>
      <SiteHeader />
      <main id="main">
        <ReportView place={place} />
      </main>
    </>
  );
}
