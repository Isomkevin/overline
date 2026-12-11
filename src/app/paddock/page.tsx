import type { Metadata } from "next";
import { Paddock } from "@/components/paddock/Paddock";
import { SITE_NAME } from "@/lib/site";

export const metadata: Metadata = {
  title: "The Paddock",
  description: "Run the team between races: your AI staff write to you, you decide.",
  alternates: { canonical: "/paddock" },
  openGraph: { type: "website", url: "/paddock", siteName: SITE_NAME, title: `The Paddock | ${SITE_NAME}` },
};

/** The team principal's desk (components/paddock): between races, with the career's season */
export default function PaddockPage() {
  return (
    <main translate="no">
      <Paddock />
    </main>
  );
}
