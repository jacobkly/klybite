import type { Metadata } from "next";
import { LegalView } from "@/components/legal/LegalView";
import { SiteHeader } from "@/components/SiteHeader";
import { PRIVACY } from "@/lib/legal";

export const metadata: Metadata = {
  title: PRIVACY.title,
  description: PRIVACY.lead,
  alternates: { canonical: "/privacy" },
};

export default function PrivacyPage() {
  return (
    <>
      <SiteHeader />
      <main id="main">
        <LegalView doc={PRIVACY} />
      </main>
    </>
  );
}
