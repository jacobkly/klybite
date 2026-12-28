import type { Metadata } from "next";
import { LegalView } from "@/components/legal/LegalView";
import { SiteHeader } from "@/components/SiteHeader";
import { TERMS } from "@/lib/legal";

export const metadata: Metadata = {
  title: TERMS.title,
  description: TERMS.lead,
  alternates: { canonical: "/terms" },
};

export default function TermsPage() {
  return (
    <>
      <SiteHeader />
      <main id="main">
        <LegalView doc={TERMS} />
      </main>
    </>
  );
}
