import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { FeedView } from "@/components/lists/FeedView";
import { SiteHeader } from "@/components/SiteHeader";
import { api } from "@/lib/api-server";
import { FEEDS, SEO } from "@/lib/copy";
import { FEED_MAX, isFeedSlug, loadFeeds } from "@/lib/lists";

type Props = { params: Promise<{ feed: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { feed } = await params;
  if (!isFeedSlug(feed)) return { title: "Page not found" };
  return {
    title: SEO.feed(FEEDS[feed].title),
    description: FEEDS[feed].about,
    alternates: { canonical: `/discover/${feed}` },
  };
}

export default async function FeedPage({ params }: Props) {
  const { feed } = await params;
  if (!isFeedSlug(feed)) notFound();
  const bundle = await loadFeeds(api, FEED_MAX);
  return (
    <>
      <SiteHeader current="discover" />
      <main id="main">
        <FeedView bundle={bundle} slug={feed} />
      </main>
    </>
  );
}
