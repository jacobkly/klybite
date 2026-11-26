import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { PlaceView } from "@/components/place/PlaceView";
import { SiteHeader } from "@/components/SiteHeader";
import { api } from "@/lib/api-server";
import { displayName } from "@/lib/format";
import { placeDescription, ratingFromPlace } from "@/lib/place";
import { loadPlace } from "@/lib/place-data";

type Props = { params: Promise<{ id: string }> };

// One load per request, shared by the metadata and the page.
const getBundle = cache((id: string) => loadPlace(api, id));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const bundle = await getBundle(id);
  if (!bundle) return { title: "Place not found" };
  const { place } = bundle;
  return {
    title: displayName(place),
    description: placeDescription(ratingFromPlace(place)),
    alternates: { canonical: `/p/${place.id}` },
  };
}

export default async function PlacePage({ params }: Props) {
  const { id } = await params;
  const bundle = await getBundle(id);
  if (!bundle) notFound();
  return (
    <>
      <SiteHeader />
      <main id="main">
        <PlaceView bundle={bundle} />
      </main>
    </>
  );
}
