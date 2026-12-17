/**
 * The team garage lit by its own light: with an Overline Node paired that has a browser, the node opens the game's
 * /bake/garage page in the team's kit, captures the room as an HDR environment map and keeps it (keyed by kit and
 * build). The garage then reflects its real lamps, screens and walls in place of a generic studio. Without a node the
 * garage keeps the studio light; nothing waits on this.
 */
import { pageBuild } from "../build-id";
import { withBasePath } from "../base-path";
import type { GarageData } from "../render/garage-scene";
import { checkNode, nodeDoes, runJob } from "./node-client";

/** The key the node keeps a garage's capture under */
export function garageLightKey(d: Pick<GarageData, "colour" | "number" | "kit">, size: number, build = pageBuild()): string {
  const text = `${d.colour}|${d.number}|${d.kit ? JSON.stringify(d.kit) : ""}|${size}|${build}`;
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return `garage-${(h >>> 0).toString(36)}`;
}

/** The game's address as the node should open it (this page's origin and base path) */
export function gameOrigin(): string {
  return `${location.origin}${withBasePath("/")}`.replace(/\/+$/, "");
}

/**
 * Asks the paired node for the garage's light and hands the .hdr to `apply`; resolves false when there is no node that
 * can (or it failed: the studio light stays)
 */
export async function garageLightFromNode(d: Pick<GarageData, "colour" | "number" | "kit">, apply: (hdr: ArrayBuffer) => Promise<void>, size = 2048): Promise<boolean> {
  await checkNode();
  if (!nodeDoes("bake.environment")) return false;
  try {
    const { job, file } = await runJob(
      "bake.environment",
      { origin: gameOrigin(), scene: "garage", kit: { colour: d.colour, number: d.number, kit: d.kit }, size },
      garageLightKey(d, size),
      undefined,
      10 * 60000
    );
    await apply(file);
    console.info(`[garage] lit by its own light from the Overline Node (${job.cached ? "kept from before" : "captured now"})`);
    return true;
  } catch (e) {
    console.warn("[garage] the Overline Node could not capture the garage's light; the studio light stays", e);
    return false;
  }
}
