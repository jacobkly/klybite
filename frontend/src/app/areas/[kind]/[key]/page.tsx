import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { AreaView } from "@/components/lists/AreaView";
import { SiteHeader } from "@/components/SiteHeader";
import { api } from "@/lib/api-server";
import { SEO, areaLead, areaTitle, inState } from "@/lib/copy";
import { isAreaKind, loadArea } from "@/lib/lists";

type Props = { params: Promise<{ kind: string; key: string }> };

// One load per request, shared by the metadata and the page. Unknown kinds never reach the API.
const getArea = cache((kind: string, key: string) => (isAreaKind(kind) ? loadArea(api, kind, key) : null));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { kind, key } = await params;
  const bundle = await getArea(kind, key);
  if (!bundle) return { title: "Area not found" };
  const { area } = bundle;
  const where = inState(areaTitle(area.kind, area.name), area.jurisdictions[0]?.name);
  return {
    title: SEO.area(where),
    description: `${SEO.areaAbout(where)} ${areaLead(area.places, area.rated)}`,
    alternates: { canonical: `/areas/${area.kind}/${area.key}` },
  };
}

export default async function AreaPage({ params }: Props) {
  const { kind, key } = await params;
  const bundle = await getArea(kind, key);
  if (!bundle) notFound();
  return (
    <>
      <SiteHeader />
      <main id="main">
        <AreaView bundle={bundle} />
      </main>
    </>
  );
}
