import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { PlaceView } from "@/components/place/PlaceView";
import { SiteHeader } from "@/components/SiteHeader";
import { api } from "@/lib/api-server";
import { loadPlace } from "@/lib/place-data";
import { placeMetadata } from "@/lib/share";

type Props = { params: Promise<{ id: string }> };

// One load per request, shared by the metadata and the page.
const getBundle = cache((id: string) => loadPlace(api, id));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const bundle = await getBundle(id);
  return bundle ? placeMetadata(bundle.place, "place") : { title: "Place not found" };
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
