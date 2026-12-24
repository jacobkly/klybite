// The link preview picture for /r/{id} and /p/{id}. Drawn on request from the place's data.
import { ImageResponse } from "next/og";
import { shareFonts } from "@/components/share/fonts";
import { BrandImage, ShareImage } from "@/components/share/ShareImage";
import { api } from "@/lib/api-server";
import { OG_SIZE, loadShare, shareCard } from "@/lib/share";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [share, fonts] = await Promise.all([loadShare(api, id).catch(() => null), shareFonts()]);
  return new ImageResponse(share ? <ShareImage card={shareCard(share.place)} /> : <BrandImage />, {
    ...OG_SIZE,
    fonts,
    status: share ? 200 : 404,
    // The data changes once a day at most. A missing place might just be the API being down.
    headers: { "cache-control": share ? "public, max-age=3600" : "public, max-age=60" },
  });
}
