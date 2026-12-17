/**
 * A scene's reflections and ambient light, captured on the node: the game's own page opens in the node's browser in bake
 * mode (`/bake/garage`, src/components/node/GarageBake.tsx), builds the scene as the player's looks (their kit, number and colour), lets it settle, renders a
 * high-resolution cube from the scene's probe point with full shadows, and hands back an equirectangular HDR (Radiance
 * .hdr) of it. The game lights the scene with that in place of its generic studio environment, so the car's paint, the
 * glossy floor and the screens reflect the actual room.
 */
import type { EnvironmentBakeInput } from "../../../src/lib/node/protocol";
import { gamePage } from "../browser";
import type { Engine } from "../jobs";

export function environmentEngine(log: (s: string) => void): Engine {
  return async (input, progress) => {
    const job = input as EnvironmentBakeInput;
    if (!/^https?:\/\//.test(job.origin ?? "")) throw new Error("no game address to open");
    if (job.scene !== "garage") throw new Error(`no bake for scene ${job.scene}`);
    const size = Math.max(256, Math.min(4096, Math.round(job.size ?? 2048)));
    const page = await gamePage({}, 960, 640);
    try {
      page.on("console", (m) => {
        if (m.type() === "error") log(`bake page: ${m.text().slice(0, 200)}`);
      });
      const kit = Buffer.from(JSON.stringify(job.kit ?? {})).toString("base64url");
      progress(0.05);
      await page.goto(`${job.origin.replace(/\/+$/, "")}/bake/garage?size=${size}&kit=${kit}`, { waitUntil: "domcontentloaded", timeout: 180_000 });
      progress(0.2);
      const hdr = await page.waitForFunction(() => (window as unknown as { __lcBakeResult?: string; __lcBakeError?: string }).__lcBakeResult ?? (window as unknown as { __lcBakeError?: string }).__lcBakeError ?? null, null, { timeout: 300_000, polling: 500 });
      const value = String(await hdr.jsonValue());
      if (value.startsWith("error:")) throw new Error(value.slice(6));
      const bytes = Buffer.from(value, "base64");
      if (bytes.subarray(0, 10).toString() !== "#?RADIANCE") throw new Error("the bake did not return an HDR image");
      progress(1);
      return { files: [{ name: "environment.hdr", type: "image/vnd.radiance", bytes: new Uint8Array(bytes) }], meta: { size, height: size / 2 } };
    } finally {
      await page.close().catch(() => {});
    }
  };
}
