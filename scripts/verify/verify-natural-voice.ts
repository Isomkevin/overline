/**
 * The booth's neural voice (commentary/voices/natural.ts) with a stand-in engine and audio: a line heard first
 * sentence first, the rest following; a slow rest handed to the browser's voice; a stop counting what was said; the
 * automatic engine moving to the cloud when this computer is too slow.
 *
 *   npx tsx scripts/verify/verify-natural-voice.ts
 */
const t0 = Date.now();
const now = () => (Date.now() - t0) / 1000;
class FakeNode {
  connect(n: unknown) {
    return n;
  }
}
class FakeParam {
  value = 1;
  cancelScheduledValues() {}
  setValueAtTime() {}
  linearRampToValueAtTime() {}
}
const played: string[] = [];
class FakeCtx {
  state = "running";
  destination = new FakeNode();
  get currentTime() {
    return now();
  }
  createBiquadFilter() {
    return Object.assign(new FakeNode(), { type: "", frequency: new FakeParam(), Q: new FakeParam(), gain: new FakeParam() });
  }
  createDynamicsCompressor() {
    return Object.assign(new FakeNode(), { threshold: new FakeParam(), ratio: new FakeParam(), attack: new FakeParam(), release: new FakeParam() });
  }
  createGain() {
    return Object.assign(new FakeNode(), { gain: new FakeParam() });
  }
  createBuffer(_c: number, len: number, rate: number) {
    return { duration: len / rate, copyToChannel() {} };
  }
  createBufferSource() {
    const src = {
      buffer: null as { duration: number } | null,
      onended: null as null | (() => void),
      timer: 0 as unknown as ReturnType<typeof setTimeout>,
      connect: (n: unknown) => n,
      start() {
        played.push(`play ${src.buffer!.duration.toFixed(2)}`);
        src.timer = setTimeout(() => src.onended?.(), src.buffer!.duration * 1000);
      },
      stop() {
        clearTimeout(src.timer);
        src.onended?.();
      },
    };
    return src;
  }
  resume() {}
}
(globalThis as unknown as { window: unknown }).window = { AudioContext: FakeCtx };
(globalThis as unknown as { AudioContext: unknown }).AudioContext = FakeCtx;

import { AutoEngine, KokoroEngine, NaturalVoice, type Pcm, type SpeechEngine } from "@/lib/commentary/voices/natural";
import type { CommentaryLine } from "@/lib/commentary/types";

let failed = 0;
const check = (ok: boolean, what: string) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failed++;
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** An engine that makes `text.length * perChar` seconds of audio in `delay(text)` ms */
const fakeEngine = (delay: (t: string) => number, perChar = 0.004, id: "kokoro" | "cloud" = "kokoro"): SpeechEngine & { made: string[] } => {
  const made: string[] = [];
  return {
    id,
    status: "ready",
    progress: 1,
    made,
    warm() {},
    synth(text: string): Promise<Pcm> {
      made.push(text);
      return new Promise((ok) => setTimeout(() => ok({ pcm: new Float32Array(Math.round(text.length * perChar * 1000)), rate: 1000 }), delay(text)));
    },
  };
};

const line = (text: string): CommentaryLine => ({ speaker: "lead", tone: "excited", text }) as CommentaryLine;

async function main() {
  // a two-sentence line: the first heard while the rest is made, then the rest; onEnd once, all of it said
  {
    played.length = 0;
    const e = fakeEngine((t) => (t.startsWith("They") ? 60 : 200));
    const v = new NaturalVoice(() => e, () => ({ lead: "bf_emma", analyst: "bm_george" }), 2000);
    let ended: number[] = [];
    v.speak(line("They've swapped again! MUS back ahead for P2."), 1, (s) => ended.push(s));
    await sleep(900);
    check(e.made.length === 2 && e.made[0] === "They've swapped again!", "the first sentence is made first, the rest after it");
    check(played.length === 2, "both pieces play, one after the other");
    check(ended.length === 1 && ended[0] === 1, "the line ends once, all of it said");
  }
  // the rest too slow: the browser's voice takes it (here no browser speech: it ends at once), the line still ends once
  {
    played.length = 0;
    const e = fakeEngine((t) => (t.startsWith("Five") ? 30 : 6000));
    const v = new NaturalVoice(() => e, () => ({ lead: "bf_emma", analyst: "bm_george" }), 2000);
    const ended: number[] = [];
    v.speak(line("Five lights, and they're gone! The race is on."), 1, (s) => ended.push(s));
    await sleep(3200);
    check(played.length === 1 && ended.length === 1, "a rest not made in 2.5 s goes to the browser's voice, and the line ends once");
  }
  // stopped during the first sentence: what was said is counted as a share of the first part
  {
    played.length = 0;
    const e = fakeEngine(() => 20, 0.02);
    const v = new NaturalVoice(() => e, () => ({ lead: "bf_emma", analyst: "bm_george" }), 2000);
    const ended: number[] = [];
    v.speak(line("HUY will want that one back. Watch the next few corners."), 1, (s) => ended.push(s));
    await sleep(250);
    v.stop();
    await sleep(50);
    check(ended.length === 1 && ended[0] > 0 && ended[0] < 0.55, `a stop counts the part said (${ended[0]?.toFixed(2)})`);
  }
  // the automatic engine: slow here, a cloud connected → the cloud speaks
  {
    const slow = fakeEngine(() => 400, 0.004); // 0.4 s to make ~0.27 s: too slow
    const cloud = fakeEngine(() => 10, 0.004, "cloud");
    const k = slow as unknown as KokoroEngine;
    (k as unknown as { whenReady: () => Promise<void> }).whenReady = () => Promise.resolve();
    const auto = new AutoEngine(k, () => cloud as never);
    auto.warm();
    await sleep(700);
    check(auto.using.id === "cloud" && auto.using.rtf > 0.8, `too slow here (${auto.using.rtf.toFixed(2)}× real time): the cloud's voices take the booth`);
    await auto.synth("Lights out.", "bf_emma", 1);
    check(cloud.made.includes("Lights out."), "and make its lines from then on");
    const none = new AutoEngine(fakeEngine(() => 400) as unknown as KokoroEngine, () => null);
    (none as unknown as { kokoro: { whenReady: () => Promise<void> } }).kokoro.whenReady = () => Promise.resolve();
    none.warm();
    await sleep(700);
    check(none.using.id === "kokoro", "with no cloud, Kokoro stays and the browser covers what it can't make in time");
    const fast = fakeEngine(() => 5);
    (fast as unknown as { whenReady: () => Promise<void> }).whenReady = () => Promise.resolve();
    const auto2 = new AutoEngine(fast as unknown as KokoroEngine, () => cloud as never);
    auto2.warm();
    await sleep(200);
    await auto2.synth("Into the first corner side by side.", "bf_emma", 1);
    check(auto2.using.rtf < 0.8, "fast enough here: Kokoro keeps the booth");
  }
  console.log("Lines made once are kept on this computer");
  {
    const store = new Map<string, Response>();
    (globalThis as unknown as { caches: unknown }).caches = {
      open: async () => ({
        match: async (u: string) => store.get(u)?.clone(),
        put: async (u: string, r: Response) => void store.set(u, r),
        keys: async () => [...store.keys()],
        delete: async (u: string) => store.delete(u),
      }),
    };
    const { SpeechCache, cachedSynth } = await import("../../src/lib/commentary/voices/speech-cache");
    let made = 0;
    const make = async () => ((made += 1), { pcm: new Float32Array([0.1, -0.2, 0.3]), rate: 24000 });
    await cachedSynth("bf_emma", 1.05, "Lights out and away they go.", make);
    await sleep(20);
    await cachedSynth("bf_emma", 1.05, "Lights out and away they go.", make);
    check(made === 1, "a line said twice is made once");
    const fresh = new SpeechCache();
    const back = await fresh.get("bf_emma", 1.05, "Lights out and away they go.");
    check(!!back && back.rate === 24000 && Math.abs(back.pcm[1] + 0.2) < 1e-6, "and comes back from the browser's store in a new session, sample for sample");
    check((await fresh.get("bm_george", 1.05, "Lights out and away they go.")) === null, "another voice's line is not taken for it");
    const small = new SpeechCache(3);
    for (let i = 0; i < 6; i++) await small.put("bf_emma", 1, `line ${i}`, { pcm: new Float32Array(1), rate: 24000 });
    check(store.size <= 4, `the store stays bounded (${store.size} lines kept)`);
  }
  if (failed) {
    console.log(`${failed} check(s) failed.`);
    process.exit(1);
  }
  console.log("All natural voice checks passed.");
  process.exit(0);
}
void main();
