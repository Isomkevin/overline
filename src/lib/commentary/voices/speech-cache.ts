/**
 * Lines the booth has already said, kept on this computer (the browser's Cache Storage) so they play at once next
 * time, with no model to run: a computer with no GPU and no cloud still hears its common lines ("Lights out…", the
 * pit calls, the flag calls) in the natural voice after the first race. Keyed by voice, speed and text; the oldest
 * go past `limit` lines.
 */
import type { Pcm } from "./natural";

const NAME = "overline-booth-v1";

export class SpeechCache {
  private cache: Promise<Cache | null> | null = null;
  private memory = new Map<string, Pcm>();

  constructor(private readonly limit = 600) {}

  private open(): Promise<Cache | null> {
    if (typeof caches === "undefined") return Promise.resolve(null);
    return (this.cache ??= caches.open(NAME).catch(() => null));
  }

  private url(voice: string, speed: number, text: string): string {
    return `https://booth.overline.local/${encodeURIComponent(voice)}/${speed.toFixed(2)}/${encodeURIComponent(text.trim())}`;
  }

  /** The line if this computer has made it before, else null */
  async get(voice: string, speed: number, text: string): Promise<Pcm | null> {
    const u = this.url(voice, speed, text);
    const m = this.memory.get(u);
    if (m) return m;
    const c = await this.open();
    if (!c) return null;
    try {
      const r = await c.match(u);
      if (!r) return null;
      const rate = Number(r.headers.get("x-rate")) || 24000;
      const pcm = { pcm: new Float32Array(await r.arrayBuffer()), rate };
      this.remember(u, pcm);
      return pcm;
    } catch {
      return null;
    }
  }

  async put(voice: string, speed: number, text: string, p: Pcm): Promise<void> {
    const u = this.url(voice, speed, text);
    this.remember(u, p);
    const c = await this.open();
    if (!c) return;
    try {
      const body = p.pcm.slice().buffer;
      await c.put(u, new Response(body, { headers: { "content-type": "application/octet-stream", "x-rate": String(p.rate) } }));
      const keys = await c.keys();
      for (let i = 0; i < keys.length - this.limit; i++) await c.delete(keys[i]);
    } catch {
      /* full or private mode: the line is still kept for this session */
    }
  }

  private remember(u: string, p: Pcm): void {
    this.memory.delete(u);
    this.memory.set(u, p);
    if (this.memory.size > 80) this.memory.delete(this.memory.keys().next().value!);
  }
}

export const boothCache = new SpeechCache();

/** A line from the cache, else made by `make` and kept */
export async function cachedSynth(voice: string, speed: number, text: string, make: () => Promise<Pcm>): Promise<Pcm> {
  const hit = await boothCache.get(voice, speed, text);
  if (hit) return hit;
  const p = await make();
  void boothCache.put(voice, speed, text, p);
  return p;
}
