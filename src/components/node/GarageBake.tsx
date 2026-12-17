"use client";
/**
 * The page an Overline Node's browser opens to capture the team garage's light (overline-node/src/engines/environment.ts):
 * the garage in the player's kit (`?kit=`, base64url JSON {colour, number, kit}), left to settle, then captured from
 * above the car as an HDR environment map (`?size=` wide). The result is put where the node reads it:
 * `window.__lcBakeResult` (base64 .hdr), or `window.__lcBakeError`.
 */
import { useEffect, useRef, useState } from "react";
import type { GarageData } from "@/lib/render/garage-scene";

type BakeWindow = Window & { __lcBakeResult?: string; __lcBakeError?: string };

function kitFrom(raw: string | null): Pick<GarageData, "colour" | "number" | "kit"> {
  const dflt = { colour: "#ccff00", number: "01" };
  if (!raw) return dflt;
  try {
    const json = atob(raw.replace(/-/g, "+").replace(/_/g, "/"));
    const v = JSON.parse(json) as { colour?: string; number?: string; kit?: GarageData["kit"] };
    return {
      colour: typeof v.colour === "string" && /^#[0-9a-f]{6}$/i.test(v.colour) ? v.colour : dflt.colour,
      number: typeof v.number === "string" ? v.number.slice(0, 3) : dflt.number,
      kit: v.kit ?? undefined,
    };
  } catch {
    return dflt;
  }
}

export function GarageBake() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState("Building the garage…");

  useEffect(() => {
    const w = window as BakeWindow;
    const q = new URLSearchParams(location.search);
    const size = Math.max(256, Math.min(4096, Math.round(Number(q.get("size")) || 2048)));
    const kit = kitFrom(q.get("kit"));
    let dispose: (() => void) | null = null;
    let alive = true;
    (async () => {
      const { GarageScene } = await import("@/lib/render/garage-scene");
      const { toBase64 } = await import("@/lib/render/environment-capture");
      if (!alive || !canvas.current) return;
      const data: GarageData = {
        ...kit,
        teamName: "Overline",
        standings: [],
        budgetK: 0,
        parts: [],
        staff: [
          { id: "td", name: "Technical director", role: "Technical director" },
          { id: "strategist", name: "Strategist", role: "Strategist" },
          { id: "loophole", name: "Regulations", role: "Regulations" },
        ],
      };
      const s = new GarageScene(canvas.current, data);
      dispose = () => s.dispose();
      (w as unknown as { __lcGarage?: unknown }).__lcGarage = s;
      s.resize(960, 640);
      // built without drawing (the loads aren't held up by frames), then drawn to settle
      await s.ready;
      s.start();
      setState("Letting the room settle…");
      // the screens drawn, the shadows and the people's poses settled
      await new Promise((r) => setTimeout(r, 2500));
      if (!alive) return;
      setState("Capturing…");
      const hdr = s.captureEnvironment(size);
      w.__lcBakeResult = toBase64(hdr);
      setState(`Captured ${size}×${size / 2}`);
    })().catch((e: unknown) => {
      w.__lcBakeError = `error:${String((e as Error)?.message ?? e).slice(0, 300)}`;
      setState(`Failed: ${w.__lcBakeError}`);
    });
    return () => {
      alive = false;
      dispose?.();
    };
  }, []);

  return (
    <div className="grid min-h-screen place-items-center bg-black text-white/70">
      <canvas ref={canvas} width={960} height={640} style={{ width: 960, height: 640 }} />
      <p className="mt-3 text-sm" data-bake-state>
        {state}
      </p>
    </div>
  );
}
