/**
 * The booth's library made ahead on the paired Overline Node: every library line with no slots to fill (the flag calls,
 * "Lights out and away we go!", the pit calls), in both commentators' voices, put straight into this computer's speech
 * cache. After that they play at once in the natural voice, even with the node away and no model on this computer.
 */
import { LIBRARY } from "../commentary/library";
import { SPEED, splitFirst, type Pcm } from "../commentary/voices/natural";
import { boothCache } from "../commentary/voices/speech-cache";
import type { VoiceSettings } from "../commentary/voices/voice-settings";
import { unpack } from "./pack";
import { nodeDoes, runJob } from "./node-client";

export interface PrevoiceItem {
  text: string;
  voice: string;
  speed: number;
}

/** The library's fixed lines as the booth would make them: each line's first sentence and its rest, per voice and speed */
export function prevoiceItems(voices: Pick<VoiceSettings, "lead" | "analyst">): PrevoiceItem[] {
  const seen = new Set<string>();
  const out: PrevoiceItem[] = [];
  for (const l of LIBRARY) {
    if (l.text.includes("{")) continue;
    const voice = l.speaker === "analyst" ? voices.analyst : voices.lead;
    const speed = SPEED[l.tone] ?? 1;
    for (const text of splitFirst(l.text)) {
      const k = `${voice}|${speed}|${text}`;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({ text, voice, speed });
    }
  }
  return out;
}

/** A short stable key for a list of lines (the node keeps the batch under it) */
function keyOf(items: PrevoiceItem[]): string {
  let h = 2166136261;
  const s = items.map((i) => `${i.voice}|${i.speed.toFixed(2)}|${i.text}`).join("\n");
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return `booth-${items.length}-${(h >>> 0).toString(36)}`;
}

/**
 * Makes the lines this computer hasn't kept yet on the node and keeps them. Returns how many were added (0 when all were
 * already here). Throws if the node can't.
 */
export async function prevoiceBooth(voices: Pick<VoiceSettings, "lead" | "analyst">, progress?: (p: number) => void): Promise<{ added: number; total: number }> {
  if (!nodeDoes("voice.batch")) throw new Error("no Overline Node with a voice is paired");
  const all = prevoiceItems(voices);
  const missing: PrevoiceItem[] = [];
  for (const it of all) if (!(await boothCache.get(it.voice, it.speed, it.text))) missing.push(it);
  if (!missing.length) return { added: 0, total: all.length };
  const { file } = await runJob("voice.batch", { items: missing }, keyOf(missing), progress, 30 * 60000);
  const p = unpack(file);
  const meta = p.meta as { text: string; voice: string; speed: number; rate: number }[];
  let added = 0;
  for (let k = 0; k < meta.length; k++) {
    const pcm = p.arrays[`l${k}`] as Float32Array | undefined;
    if (!pcm) continue;
    const m = meta[k];
    await boothCache.put(m.voice, m.speed, m.text, { pcm, rate: m.rate } satisfies Pcm);
    added++;
  }
  return { added, total: all.length };
}
