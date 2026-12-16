/**
 * Voices and the audio priority between the game's speaking channels.
 *
 * `VoiceArbiter` holds who may speak. Each channel has a priority (configurable): 1 race control and safety, 2 the
 * engineer's radio (and the player talking to the engineer), 3 critical gameplay alerts, 4 commentary, 5 ambience. A
 * channel that starts asks the arbiter; lower channels speaking are told to yield (the commentary ducks: a clip fades
 * to a low level, a speech-synthesis line stops and is kept to resume if it is still news), and they wait while a
 * higher channel is busy. Nothing is silenced that does not need to be: a channel only yields to a higher one.
 *
 * `CommentaryVoice` speaks the booth's lines: two distinct voices from the browser's speech synthesis, rate and pitch by
 * the line's tone, its volume the player's. The browser has one speech queue for the whole page, so the engineer and
 * the booth take turns on it; with recorded or cloud-generated audio (`ClipVoice`), the booth ducks under the engineer
 * instead of stopping.
 */
import type { CommentaryLine, Speaker, Tone } from "./types";

/** `radio`: the player talking to the engineer (the radio box open), as high as the engineer's own voice */
export type AudioChannel = "raceControl" | "engineer" | "radio" | "alert" | "commentary" | "ambient";

export const DEFAULT_PRIORITY: Record<AudioChannel, number> = { raceControl: 1, engineer: 2, radio: 2, alert: 3, commentary: 4, ambient: 5 };

export class VoiceArbiter {
  private active = new Map<AudioChannel, number>();
  private yielders = new Map<AudioChannel, () => void>();
  private resumers = new Map<AudioChannel, () => void>();

  constructor(public priority: Record<AudioChannel, number> = { ...DEFAULT_PRIORITY }) {}

  /** What a channel does when a higher one starts (yield) and when the way is clear again (resume) */
  onYield(ch: AudioChannel, f: () => void, resume?: () => void): void {
    this.yielders.set(ch, f);
    if (resume) this.resumers.set(ch, resume);
  }

  /** A channel starts (or keeps) speaking: lower channels that are speaking yield */
  begin(ch: AudioChannel, nowMs = performance.now()): void {
    const was = this.active.has(ch);
    this.active.set(ch, nowMs);
    if (was) return;
    for (const other of this.active.keys()) if (other !== ch && this.priority[other] > this.priority[ch]) this.yielders.get(other)?.();
  }

  /** A channel stopped */
  end(ch: AudioChannel): void {
    if (!this.active.delete(ch)) return;
    if (!this.busyAbove("commentary")) this.resumers.get("commentary")?.();
  }

  isActive(ch: AudioChannel): boolean {
    return this.active.has(ch);
  }

  /** Whether a channel above this one is speaking (this one waits) */
  busyAbove(ch: AudioChannel): boolean {
    for (const other of this.active.keys()) if (this.priority[other] < this.priority[ch]) return true;
    return false;
  }

  /** A channel speaking below this one: true when this one would have to cut in */
  lowerSpeaking(ch: AudioChannel): boolean {
    for (const other of this.active.keys()) if (this.priority[other] > this.priority[ch]) return true;
    return false;
  }
}

export interface VoiceOutput {
  /** Makes a line ready ahead of saying it (a neural voice synthesises it meanwhile); optional */
  prepare?(line: CommentaryLine): void;
  /** Speaks a line; `onEnd(fraction)` with how much of it was said (1: all of it) */
  speak(line: CommentaryLine, volume: number, onEnd: (said: number) => void): void;
  /** Stops at once (the line ends with what it had said) */
  stop(): void;
  /** Under a higher channel: duck to a low level where the output can, else stop */
  duck(on: boolean): "ducked" | "stopped";
  readonly speaking: boolean;
  readonly available: boolean;
}

const RATE: Record<Tone, number> = { excited: 1.16, anticipation: 1.08, measured: 1.02, serious: 0.96, warm: 1.0, wry: 0.98 };
const PITCH: Record<Tone, number> = { excited: 1.12, anticipation: 1.05, measured: 1, serious: 0.92, warm: 1, wry: 0.97 };

/** The browser's speech synthesis, two voices */
export class SpeechVoice implements VoiceOutput {
  private synth: SpeechSynthesis | null = typeof window !== "undefined" && "speechSynthesis" in window ? window.speechSynthesis : null;
  private voices: Partial<Record<Speaker, SpeechSynthesisVoice | null>> = {};
  private current: { u: SpeechSynthesisUtterance; len: number; at: number; onEnd: (said: number) => void } | null = null;

  get available(): boolean {
    return this.synth !== null;
  }

  get speaking(): boolean {
    return this.current !== null;
  }

  private voiceFor(sp: Speaker): SpeechSynthesisVoice | null {
    if (this.voices[sp] !== undefined || !this.synth) return this.voices[sp] ?? null;
    // the best the computer has first: the neural voices Edge and Chrome on Windows ("Natural", "Online"), Google's,
    // and Apple's Premium and Enhanced ones sound far closer to a person than the old system voices
    const quality = (v: SpeechSynthesisVoice) => (/natural|neural/i.test(v.name) ? 3 : /online|premium|enhanced/i.test(v.name) ? 2 : /google/i.test(v.name) ? 1 : 0);
    const all = this.synth
      .getVoices()
      .filter((v) => /^en/i.test(v.lang))
      .sort((a, b) => quality(b) - quality(a));
    if (!all.length) return null;
    // two distinct voices: the lead a brighter one, the analyst another, where the browser has two
    const female = all.filter((v) => /female|samantha|karen|moira|tessa|serena|libby|sonia|zira|hazel|susan|fiona|victoria|maisie|natasha|aria|jenny|emma|ava|ashley|michelle/i.test(v.name));
    const male = all.filter((v) => /male|daniel|george|ryan|arthur|oliver|alex|fred|david|mark|thomas|guy|william|christopher|eric|andrew|brian|roger|steffan/i.test(v.name) && !/female/i.test(v.name));
    const lead = female.find((v) => /en-GB|en-ZA|en-KE|en-AU/i.test(v.lang)) ?? female[0] ?? all[0];
    const analyst = male.find((v) => v !== lead && /en-GB|en-US/i.test(v.lang)) ?? male.find((v) => v !== lead) ?? all.find((v) => v !== lead) ?? lead;
    this.voices = { lead, analyst };
    return this.voices[sp] ?? null;
  }

  speak(line: CommentaryLine, volume: number, onEnd: (said: number) => void): void {
    if (!this.synth) {
      onEnd(1);
      return;
    }
    const u = new SpeechSynthesisUtterance(line.text);
    const v = this.voiceFor(line.speaker);
    if (v) u.voice = v;
    u.lang = v?.lang ?? "en-GB";
    u.rate = RATE[line.tone];
    // the same voice for both on a browser with one: the analyst lower
    u.pitch = PITCH[line.tone] * (line.speaker === "analyst" && this.voices.lead === this.voices.analyst ? 0.82 : 1);
    u.volume = Math.max(0, Math.min(1, volume));
    const cur = { u, len: line.text.length, at: 0, onEnd };
    this.current = cur;
    u.onboundary = (e) => {
      cur.at = e.charIndex;
    };
    // a voice that never says it has finished (no voices installed, a stalled engine): the line ends on time anyway
    const watchdog = setTimeout(() => {
      if (this.current !== cur) return;
      this.current = null;
      this.synth?.cancel();
      onEnd(1);
    }, Math.max(4000, line.text.length * 95 + 2500));
    u.onend = u.onerror = () => {
      clearTimeout(watchdog);
      if (this.current !== cur) return;
      this.current = null;
      onEnd(1);
    };
    this.synth.speak(u);
  }

  stop(): void {
    const cur = this.current;
    if (!cur) return;
    this.current = null;
    this.synth?.cancel();
    cur.onEnd(cur.len ? cur.at / cur.len : 0);
  }

  duck(on: boolean): "ducked" | "stopped" {
    if (on) this.stop();
    return "stopped";
  }
}

/**
 * Recorded or generated audio (a cloud voice provider's clips): plays through Web Audio and ducks under a higher
 * channel instead of stopping. `clipFor` turns a line into audio; null falls back to `fallback`
 */
export class ClipVoice implements VoiceOutput {
  private ctx: AudioContext | null = null;
  private gain: GainNode | null = null;
  private source: AudioBufferSourceNode | null = null;
  private onEndCb: ((said: number) => void) | null = null;
  private startedAt = 0;
  private duration = 0;
  private level = 1;

  constructor(
    private readonly clipFor: (line: CommentaryLine) => Promise<ArrayBuffer | null>,
    private readonly fallback: VoiceOutput,
    private readonly duckLevel = 0.22
  ) {}

  get available(): boolean {
    return typeof window !== "undefined" && "AudioContext" in window;
  }

  get speaking(): boolean {
    return this.source !== null || this.fallback.speaking;
  }

  speak(line: CommentaryLine, volume: number, onEnd: (said: number) => void): void {
    void (async () => {
      const buf = await this.clipFor(line).catch(() => null);
      if (!buf || !this.available) return this.fallback.speak(line, volume, onEnd);
      this.ctx ??= new AudioContext();
      this.gain ??= this.ctx.createGain();
      this.gain.connect(this.ctx.destination);
      const audio = await this.ctx.decodeAudioData(buf.slice(0)).catch(() => null);
      if (!audio) return this.fallback.speak(line, volume, onEnd);
      this.level = volume;
      this.gain.gain.value = volume;
      const src = this.ctx.createBufferSource();
      src.buffer = audio;
      src.connect(this.gain);
      this.source = src;
      this.onEndCb = onEnd;
      this.startedAt = this.ctx.currentTime;
      this.duration = audio.duration;
      src.onended = () => {
        if (this.source !== src) return;
        this.source = null;
        onEnd(1);
      };
      src.start();
    })();
  }

  stop(): void {
    this.fallback.stop();
    const src = this.source;
    if (!src || !this.ctx) return;
    this.source = null;
    src.stop();
    this.onEndCb?.(this.duration ? Math.min(1, (this.ctx.currentTime - this.startedAt) / this.duration) : 0);
  }

  duck(on: boolean): "ducked" | "stopped" {
    if (this.fallback.speaking) return this.fallback.duck(on);
    if (this.gain && this.ctx) {
      const t = this.ctx.currentTime;
      this.gain.gain.cancelScheduledValues(t);
      this.gain.gain.linearRampToValueAtTime(on ? this.level * this.duckLevel : this.level, t + 0.25);
    }
    return "ducked";
  }
}
