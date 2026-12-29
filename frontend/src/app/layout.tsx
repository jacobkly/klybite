import type { Metadata, Viewport } from "next";
import { Inter, Overpass } from "next/font/google";
import type { ReactNode } from "react";
import { OfflineBanner } from "@/components/OfflineBanner";
import { SiteFooter } from "@/components/SiteFooter";
import { SITE_URL } from "@/lib/config";
import { SEO } from "@/lib/copy";
import "@/styles/globals.css";

// Self-hosted at build time, one variable file each. No request to Google from the browser.
const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const overpass = Overpass({ subsets: ["latin"], variable: "--font-sign", display: "swap" });

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: "Klybite", template: "%s · Klybite" },
  description: SEO.description,
  openGraph: { type: "website", siteName: "Klybite", locale: "en_US" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#ffffff",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${overpass.variable}`}>
      <body>
        <a href="#main" className="skip-link">
          Skip to content
        </a>
        {children}
        <SiteFooter />
        <OfflineBanner />
      </body>
    </html>
  );
}
