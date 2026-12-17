import type { Metadata } from "next";
import { StreamClient } from "@/components/node/StreamClient";

export const metadata: Metadata = {
  title: "Stream from your node",
  robots: { index: false, follow: false },
};

/** A race played on the paired Overline Node, shown and heard here, with this computer's keys, mouse and pad */
export default function StreamPage() {
  return (
    <main translate="no" className="h-dvh w-screen overflow-hidden bg-black">
      <StreamClient />
    </main>
  );
}
