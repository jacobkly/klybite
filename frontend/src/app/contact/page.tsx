import type { Metadata } from "next";
import { ContactView } from "@/components/legal/ContactView";
import { SiteHeader } from "@/components/SiteHeader";
import { CONTACT } from "@/lib/legal";

export const metadata: Metadata = {
  title: CONTACT.title,
  description: CONTACT.lead,
  alternates: { canonical: "/contact" },
};

export default function ContactPage() {
  return (
    <>
      <SiteHeader />
      <main id="main">
        <ContactView />
      </main>
    </>
  );
}
