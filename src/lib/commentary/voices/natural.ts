/**
 * Natural voices for the booth: neural speech instead of the browser's robotic one.
 *
 * Engines (one interface, `SpeechEngine`):
 * - **Kokoro** (default): Kokoro-82M (Apache-2.0) in a worker on this computer, WebGPU or WebAssembly. No server, no
 *   account. The model is fetched once (about 90 MB) and cached by the browser.
 * - **Local server**: any OpenAI-compatible speech endpoint (`POST {url}/v1/audio/speech`), such as Kokoro-FastAPI or
 *   another small Hugging Face voice model behind the same API, on this computer or the network.
 * - **Overline Cloud**: the same call to Overline Services (docs/commentary-cloud-contract.md, `/v1/audio/speech`).
 * - **Browser**: the old speech synthesis, also the fallback for any line a neural engine can't make in time.
 *
 * `NaturalVoice` plays the lines through Web Audio with a light broadcast chain (a low cut, a little presence, a
 * compressor) and ducks under the engineer instead of stopping. Lines are made ahead (`prepare`): the analyst's line is
 * synthesised while the lead speaks.
 */
import { servicesConnection } from "@/lib/services/overline-services";
import type { CommentaryLine, Speaker, Tone } from "../types";
import { SpeechVoice, type VoiceOutput } from "../voice";

import { type VoiceSettings, type VoiceEngineId } from "./voice-settings";
import { cachedSynth } from "./speech-cache";
import { checkNode, nodeConnection, nodeSpeechBase } from "../../node/node-client";
export { DEFAULT_VOICE, KOKORO_VOICES, type VoiceSettings, type VoiceEngineId } from "./voice-settings";

export interface Pcm {
  pcm: Float32Array;
  rate: number;
}

export interface SpeechEngine {
  readonly id: VoiceEngineId;
  /** "ready" once lines can be made; "loading" while the model downloads; "failed": use the fallback */
  readonly status: "idle" | "loading" | "ready" | "failed";
  /** 0..1 of the model's download, while loading */
  readonly progress: number;
  /** Starts loading (the model, a connection check) without waiting */
  warm(): void;
  synth(text: string, voice: string, speed: number): Promise<Pcm>;
}

/** Kokoro in a worker */
export class KokoroEngine implements SpeechEngine {
  readonly id = "kokoro" as const;
  status: SpeechEngine["status"] = "idle";
  progress = 0;
  private worker: Worker | null = null;
  private n = 0;
  private waiting = new Map<number, { ok: (p: Pcm) => void; fail: (e: Error) => void }>();
  private readyWaiters: { ok: () => void; fail: () => void }[] = [];

  constructor(private readonly model = "onnx-community/Kokoro-82M-v1.0-ONNX") {}

  /** Settles once the model has loaded (or failed to) */
  whenReady(): Promise<void> {
    this.warm();
    if (this.status === "ready") return Promise.resolve();
    if (this.status === "failed") return Promise.reject(new Error("Kokoro is not available"));
    return new Promise((ok, fail) => this.readyWaiters.push({ ok, fail }));
  }

  warm(): void {
    if (this.worker || typeof Worker === "undefined") return;
    try {
      this.worker = new Worker(new URL("./kokoro.worker.ts", import.meta.url), { type: "module" });
    } catch {
      this.status = "failed";
      return;
    }
    this.status = "loading";
    this.worker.onmessage = (e: MessageEvent) => {
      const m = e.data as { type: string; id?: number; pcm?: Float32Array; rate?: number; loaded?: number; total?: number; error?: string };
      if (m.type === "progress" && m.total) this.progress = m.loaded! / m.total;
      else if (m.type === "ready") {
        this.status = "ready";
        this.progress = 1;
        console.info("[commentary] Kokoro voices ready");
        for (const w of this.readyWaiters.splice(0)) w.ok();
      } else if (m.type === "failed") {
        this.status = "failed";
        console.warn("[commentary] Kokoro could not load; the browser's voice speaks instead:", m.error);
        for (const w of this.readyWaiters.splice(0)) w.fail();
      }
      else if (m.type === "audio" && m.id !== undefined) {
        this.waiting.get(m.id)?.ok({ pcm: m.pcm!, rate: m.rate! });
        this.waiting.delete(m.id);
      } else if (m.type === "error" && m.id !== undefined) {
        this.waiting.get(m.id)?.fail(new Error(m.error));
        this.waiting.delete(m.id);
      }
    };
    this.worker.onerror = () => {
      this.status = "failed";
      for (const w of this.readyWaiters.splice(0)) w.fail();
      for (const w of this.waiting.values()) w.fail(new Error("the voice worker stopped"));
      this.waiting.clear();
    };
    this.worker.postMessage({ type: "load", model: this.model });
  }

  synth(text: string, voice: string, speed: number): Promise<Pcm> {
    this.warm();
    if (!this.worker || this.status === "failed") return Promise.reject(new Error("Kokoro is not available"));
    const id = ++this.n;
    return new Promise((ok, fail) => {
      this.waiting.set(id, { ok, fail });
      this.worker!.postMessage({ type: "speak", id, text, voice, speed });
    });
  }

  dispose(): void {
    this.worker?.terminate();
    this.worker = null;
    this.status = "idle";
  }
}

/** An OpenAI-compatible speech server (Kokoro-FastAPI and the like), or Overline Cloud's */
export class HttpSpeechEngine implements SpeechEngine {
  status: SpeechEngine["status"] = "idle";
  progress = 1;

  constructor(
    readonly id: "server" | "cloud" | "node",
    private readonly base: () => { url: string; key?: string } | null,
    private readonly model = "kokoro"
  ) {}

  warm(): void {
    if (this.status === "idle") this.status = this.base() ? "ready" : "failed";
  }

  async synth(text: string, voice: string, speed: number): Promise<Pcm> {
    const b = this.base();
    if (!b) throw new Error("no speech server");
    const res = await fetch(`${b.url.replace(/\/+$/, "")}/v1/audio/speech`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(b.key ? { Authorization: `Bearer ${b.key}` } : {}) },
      body: JSON.stringify({ model: this.model, input: text, voice, speed, response_format: "wav" }),
    });
    if (!res.ok) {
      this.status = "failed";
      throw new Error(`HTTP ${res.status}`);
    }
    this.status = "ready";
    return decodeWav(await res.arrayBuffer());
  }
}

/** A 16-bit PCM WAV (what the speech servers return) as samples */
export function decodeWav(buf: ArrayBuffer): Pcm {
  const v = new DataView(buf);
  let rate = 24000;
  let channels = 1;
  let off = 12;
  while (off + 8 <= v.byteLength) {
    const id = String.fromCharCode(v.getUint8(off), v.getUint8(off + 1), v.getUint8(off + 2), v.getUint8(off + 3));
    const size = v.getUint32(off + 4, true);
    if (id === "fmt ") {
      channels = v.getUint16(off + 10, true);
      rate = v.getUint32(off + 12, true);
    } else if (id === "data") {
      const n = Math.floor(Math.min(size, v.byteLength - off - 8) / 2 / channels);
      const pcm = new Float32Array(n);
      for (let i = 0; i < n; i++) pcm[i] = v.getInt16(off + 8 + i * 2 * channels, true) / 32768;
      return { pcm, rate };
    }
    off += 8 + size + (size % 2);
  }
  throw new Error("not a WAV file");
}

export const SPEED: Record<Tone, number> = { excited: 1.12, anticipation: 1.06, measured: 1.0, serious: 0.94, warm: 0.98, wry: 0.97 };

/**
 * The player's "Automatic" choice: Kokoro on this computer while it makes lines faster than they are said (a
 * real-time factor, time to make ÷ length, under 0.8: a GPU, or a fast CPU), else Overline Cloud's voices when a
 * server is connected, else Kokoro still with the browser's voice covering what it can't make in time. Measured once on
 * a typical line as the model loads, then kept up to date from every line it makes
 */
export class AutoEngine implements SpeechEngine {
  readonly id = "auto" as const;
  private active: SpeechEngine;
  private rtf = 0;
  private measured = false;

  constructor(
    private readonly kokoro: KokoroEngine,
    private readonly cloud: () => HttpSpeechEngine | null,
    private readonly limit = 0.8,
    /** A paired Overline Node with a voice: speaks first while it answers */
    private readonly node: () => HttpSpeechEngine | null = () => null
  ) {
    this.active = kokoro;
  }

  /** The node's engine while it is ready and hasn't just failed */
  private nodeNow(): HttpSpeechEngine | null {
    if (Date.now() < this.nodeRestUntil) return null;
    return this.node();
  }

  private nodeRestUntil = 0;

  get status(): SpeechEngine["status"] {
    return this.nodeNow() ? "ready" : this.active.status;
  }

  get progress(): number {
    return this.nodeNow() ? 1 : this.active.progress;
  }

  /** Which engine speaks now, and how fast this computer made its lines */
  get using(): { id: VoiceEngineId; rtf: number } {
    return { id: this.nodeNow() ? "node" : this.active.id, rtf: this.rtf };
  }

  warm(): void {
    // with a node speaking, this computer's model isn't loaded at all (its CPU stays for the race)
    const n = this.nodeNow();
    if (n) return n.warm();
    if (this.active !== this.kokoro) return this.active.warm();
    this.kokoro
      .whenReady()
      .then(async () => {
        if (this.measured) return;
        this.measured = true;
        const t0 = performance.now();
        const p = await this.kokoro.synth("Lights out, and away they go, side by side down to the first corner.", "bf_emma", 1.05);
        this.note((performance.now() - t0) / 1000 / Math.max(0.5, p.pcm.length / p.rate));
      })
      .catch(() => this.toCloud("Kokoro could not load"));
  }

  private note(rtf: number): void {
    this.rtf = this.rtf ? this.rtf * 0.7 + rtf * 0.3 : rtf;
    if (this.active === this.kokoro && this.rtf > this.limit) this.toCloud(`Kokoro makes a line in ${this.rtf.toFixed(2)}× its length here`);
  }

  private toCloud(why: string): void {
    const c = this.cloud();
    if (!c || this.active === c) return;
    console.info(`[commentary] ${why}: Overline Cloud's voices speak instead`);
    this.active = c;
    c.warm();
  }

  async synth(text: string, voice: string, speed: number): Promise<Pcm> {
    const n = this.nodeNow();
    if (n) {
      try {
        return await n.synth(text, voice, speed);
      } catch {
        // the node is away or busy: this computer's engine speaks, and the node is tried again in a minute
        this.nodeRestUntil = Date.now() + 60000;
        console.info("[commentary] the Overline Node did not answer; this computer's voice speaks for now");
        this.warm();
      }
    }
    const e = this.active;
    const t0 = performance.now();
    const p = await e.synth(text, voice, speed);
    if (e === this.kokoro) this.note((performance.now() - t0) / 1000 / Math.max(0.5, p.pcm.length / p.rate));
    return p;
  }
}

/** A line cut after its first sentence, so that sentence can be made, and heard, before the rest is ready */
export function splitFirst(text: string): [string, string] | [string] {
  const m = /^(.{12,}?[.!?])\s+(\S.{8,})$/s.exec(text.trim());
  return m ? [m[1], m[2]] : [text];
}

/**
 * The booth's lines in neural voices, ducking under the engineer; any line not made within `waitMs` (or failing) is
 * said by the browser's voice so the booth never falls silent
 */
export class NaturalVoice implements VoiceOutput {
  private ctx: AudioContext | null = null;
  private gain: GainNode | null = null;
  private source: AudioBufferSourceNode | null = null;
  private current: { line: CommentaryLine; onEnd: (said: number) => void; start: number; dur: number; upTo: number } | null = null;
  /** Each line made ahead: its first sentence, and the rest (made after it) */
  private made = new Map<string, { first: Promise<Pcm>; rest: { text: string; pcm: Promise<Pcm> } | null }>();
  private level = 1;
  private ducked = false;
  /** Lines in a row the engine missed: past three, this computer can't keep up, and the engine rests for the session */
  private missed = 0;
  private resting = false;
  readonly fallback = new SpeechVoice();

  constructor(
    private readonly engine: () => SpeechEngine,
    private readonly voices: () => Pick<VoiceSettings, "lead" | "analyst">,
    private readonly waitMs = 6500,
    private readonly duckLevel = 0.22
  ) {}

  get available(): boolean {
    return typeof window !== "undefined" && "AudioContext" in window;
  }

  get speaking(): boolean {
    return this.current !== null || this.fallback.speaking;
  }

  private key(line: CommentaryLine): string {
    return `${line.speaker}|${line.tone}|${line.text}`;
  }

  /** Make a line ahead of saying it: its first sentence first, so a slow computer can start it sooner */
  prepare(line: CommentaryLine): void {
    const k = this.key(line);
    if (this.made.has(k)) return;
    const e = this.engine();
    const v = this.voices()[line.speaker as Speaker];
    const speed = SPEED[line.tone] ?? 1;
    const [a, b] = splitFirst(line.text);
    // with the engine down or resting, lines this computer made before still play from its cache
    const cacheOnly = e.status === "failed" || this.resting;
    const make = (text: string) =>
      cachedSynth(v, speed, text, () => (cacheOnly ? Promise.reject(new Error("not made here before")) : e.synth(text, v, speed)));
    const t0 = performance.now();
    const first = make(a);
    first.then((x) => console.info(`[commentary] ${e.id} made ${(x.pcm.length / x.rate).toFixed(1)} s of ${line.speaker} in ${Math.round(performance.now() - t0)} ms`)).catch(() => {});
    const rest = b ? { text: b, pcm: first.then(() => make(b)) } : null;
    rest?.pcm.catch(() => {});
    first.catch(() => this.made.delete(k));
    this.made.set(k, { first, rest });
    if (this.made.size > 24) this.made.delete(this.made.keys().next().value!);
  }

  speak(line: CommentaryLine, volume: number, onEnd: (said: number) => void): void {
    this.prepare(line);
    const m = this.made.get(this.key(line));
    if (!m || !this.available) return this.fallback.speak(line, volume, onEnd);
    const share = m.rest ? splitFirst(line.text)[0].length / line.text.length : 1;
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      if (++this.missed >= 3 && !this.resting) {
        // too slow here (no GPU, a busy CPU): stop spending the race's CPU on it; the browser's voice speaks
        this.resting = true;
        console.warn("[commentary] the neural voice can't keep up on this computer; the browser's voice speaks for the rest of the session");
      }
      this.fallback.speak(line, volume, onEnd);
    }, this.waitMs);
    m.first.then(
      (pcm) => {
        if (settled) return;
        settled = true;
        this.missed = 0;
        clearTimeout(timer);
        this.play(line, pcm, volume, onEnd, share, (whole) => {
          if (!whole || !m.rest) return onEnd(whole ? 1 : share);
          this.speakRest(line, m.rest, volume, onEnd, share);
        });
      },
      () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.fallback.speak(line, volume, onEnd);
      }
    );
  }

  /** The rest of a line after its first sentence: in the same voice if it is made within 2.5 s, else the browser's */
  private speakRest(line: CommentaryLine, rest: { text: string; pcm: Promise<Pcm> }, volume: number, onEnd: (said: number) => void, share: number): void {
    let settled = false;
    const tail = { ...line, text: rest.text };
    const said = (f: number) => onEnd(share + (1 - share) * f);
    this.pending = () => {
      settled = true;
      said(0);
    };
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      this.pending = null;
      this.fallback.speak(tail, volume, said);
    }, 2500);
    rest.pcm.then(
      (pcm) => {
        if (settled) return;
        settled = true;
        this.pending = null;
        clearTimeout(timer);
        this.play(tail, pcm, volume, said, 1, (whole) => said(whole ? 1 : 0));
      },
      () => {
        if (settled) return;
        settled = true;
        this.pending = null;
        clearTimeout(timer);
        this.fallback.speak(tail, volume, said);
      }
    );
  }

  /** A line between its sentences, waiting for the rest: what `stop` ends */
  private pending: (() => void) | null = null;

  private chain(): GainNode {
    if (this.ctx && this.gain) return this.gain;
    const ctx = (this.ctx = new AudioContext());
    // the broadcast chain: no rumble, a little presence, held level
    const low = ctx.createBiquadFilter();
    low.type = "highpass";
    low.frequency.value = 85;
    const presence = ctx.createBiquadFilter();
    presence.type = "peaking";
    presence.frequency.value = 3200;
    presence.Q.value = 0.9;
    presence.gain.value = 2.5;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -20;
    comp.ratio.value = 3;
    comp.attack.value = 0.005;
    comp.release.value = 0.2;
    const gain = (this.gain = ctx.createGain());
    gain.connect(low).connect(presence).connect(comp).connect(ctx.destination);
    return gain;
  }

  /**
   * Plays one made piece of a line, the first `upTo` of what `onEnd` counts. `done(true)` when it played to its end;
   * `stop` calls `onEnd` with the share said instead, and `done` is not called
   */
  private play(line: CommentaryLine, p: Pcm, volume: number, onEnd: (said: number) => void, upTo: number, done: (whole: boolean) => void): void {
    const gain = this.chain();
    const ctx = this.ctx!;
    if (ctx.state === "suspended") void ctx.resume();
    const buf = ctx.createBuffer(1, p.pcm.length, p.rate);
    buf.copyToChannel(p.pcm as Float32Array<ArrayBuffer>, 0);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(gain);
    this.level = Math.max(0, Math.min(1, volume));
    gain.gain.cancelScheduledValues(ctx.currentTime);
    gain.gain.value = this.ducked ? this.level * this.duckLevel : this.level;
    this.source = src;
    const cur = { line, onEnd, start: ctx.currentTime, dur: buf.duration, upTo };
    this.current = cur;
    src.onended = () => {
      if (this.current !== cur) return;
      this.current = null;
      this.source = null;
      done(true);
    };
    src.start();
  }

  stop(): void {
    this.fallback.stop();
    if (this.pending) {
      const p = this.pending;
      this.pending = null;
      p();
    }
    const cur = this.current;
    if (!cur || !this.source || !this.ctx) return;
    this.current = null;
    try {
      this.source.stop();
    } catch {
      /* already ended */
    }
    this.source = null;
    const f = cur.dur ? Math.min(1, (this.ctx.currentTime - cur.start) / cur.dur) : 0;
    cur.onEnd(cur.upTo * f);
  }

  duck(on: boolean): "ducked" | "stopped" {
    this.ducked = on;
    if (this.fallback.speaking) return this.fallback.duck(on);
    if (this.gain && this.ctx) {
      const t = this.ctx.currentTime;
      this.gain.gain.cancelScheduledValues(t);
      this.gain.gain.setValueAtTime(this.gain.gain.value, t);
      this.gain.gain.linearRampToValueAtTime(on ? this.level * this.duckLevel : this.level, t + 0.25);
    }
    return "ducked";
  }
}

/** The engine for the player's choice (one of each, made once a session) */
export function engineFor(): (s: VoiceSettings) => SpeechEngine | null {
  let kokoro: KokoroEngine | null = null;
  let server: HttpSpeechEngine | null = null;
  let serverUrl = "";
  let cloud: HttpSpeechEngine | null = null;
  let auto: AutoEngine | null = null;
  let node: HttpSpeechEngine | null = null;
  const nodeEngine = () => (nodeSpeechBase() ? (node ??= new HttpSpeechEngine("node", () => nodeSpeechBase())) : null);
  return (s) => {
    void checkNode();
    if (s.engine === "auto")
      return (auto ??= new AutoEngine(
        (kokoro ??= new KokoroEngine()),
        () => (servicesConnection() ? (cloud ??= new HttpSpeechEngine("cloud", () => servicesConnection())) : null),
        0.8,
        nodeEngine
      ));
    if (s.engine === "node") return (node ??= new HttpSpeechEngine("node", () => nodeSpeechBase() ?? nodeConnection()));
    if (s.engine === "kokoro") return (kokoro ??= new KokoroEngine());
    if (s.engine === "server") {
      if (!server || serverUrl !== s.serverUrl) {
        serverUrl = s.serverUrl;
        server = new HttpSpeechEngine("server", () => (s.serverUrl ? { url: s.serverUrl } : null));
      }
      return server;
    }
    if (s.engine === "cloud") return (cloud ??= new HttpSpeechEngine("cloud", () => servicesConnection()));
    return null;
  };
}
