import type { Metadata } from "next";
import { GarageBake } from "@/components/node/GarageBake";

export const metadata: Metadata = {
  title: "Garage light bake",
  robots: { index: false, follow: false },
};

/** Opened by an Overline Node's browser: the team garage, captured as an environment map (components/node/GarageBake) */
export default function GarageBakePage() {
  return (
    <main translate="no">
      <GarageBake />
    </main>
  );
}
