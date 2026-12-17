/**
 * Neural speech on the node: Kokoro-82M (Apache-2.0) through kokoro-js and ONNX Runtime for Node, on the GPU where the
 * runtime can reach one (CUDA on Linux, DirectML on Windows), else the CPU's cores at full precision. The same voices as
 * the game's own Kokoro, so a line sounds the same wherever it was made.
 *
 * Two uses: `/v1/audio/speech` (OpenAI-compatible: the game's speech engines speak it line by line), and the
 * `voice.batch` job (the booth's library made ahead, so every library line is in the natural voice at once).
 */
import { existsSync } from "node:fs";
import { KokoroTTS } from "kokoro-js";
import { encodeWav, pack } from "../../../src/lib/node/pack";
import type { VoiceBatchInput } from "../../../src/lib/node/protocol";
import type { Engine } from "../jobs";

const MODEL = "onnx-community/Kokoro-82M-v1.0-ONNX";

export class Voice {
  private tts: Promise<KokoroTTS> | null = null;
  device = "cpu";
  voices: string[] = [];
  /** Lines are made one at a time (the model is not re-entrant) */
  private chain: Promise<unknown> = Promise.resolve();

  constructor(private readonly log: (s: string) => void) {}

  load(): Promise<KokoroTTS> {
    if (this.tts) return this.tts;
    const want = process.env.OVERLINE_NODE_DEVICE;
    // a GPU is tried only where one is present: a failed GPU session can leave ONNX Runtime unable to open the CPU one in
    // the same process (set OVERLINE_NODE_DEVICE=cpu if a GPU is present but its runtime is not installed)
    const nvidia = process.platform === "linux" && (existsSync("/dev/nvidia0") || existsSync("/proc/driver/nvidia/version"));
    const tries = want ? [want] : process.platform === "win32" ? ["dml", "cpu"] : nvidia ? ["cuda", "cpu"] : ["cpu"];
    this.tts = (async () => {
      let last: unknown = null;
      for (const device of tries) {
        try {
          const t = await KokoroTTS.from_pretrained(MODEL, { dtype: (process.env.OVERLINE_NODE_DTYPE ?? (device === "cpu" ? "q8" : "fp32")) as never, device: device as never });
          this.device = device;
          this.voices = Object.keys(t.voices);
          this.log(`voice: Kokoro ready on ${device} (${this.voices.length} voices)`);
          return t;
        } catch (e) {
          last = e;
          if (tries.length > 1) this.log(`voice: ${device} unavailable (${String((e as Error)?.message ?? e).slice(0, 80)}), trying the next`);
        }
      }
      this.tts = null;
      throw last ?? new Error("no device for Kokoro");
    })();
    return this.tts;
  }

  /** One line: samples at 24 kHz */
  speak(text: string, voice: string, speed: number): Promise<{ pcm: Float32Array; rate: number }> {
    const run = async () => {
      const t = await this.load();
      const v = t.voices[voice as keyof typeof t.voices] ? voice : voice.startsWith("bm") || voice.startsWith("am") ? "bm_george" : "bf_emma";
      const audio = await t.generate(text.slice(0, 600), { voice: v as never, speed: Math.max(0.5, Math.min(2, speed || 1)) });
      return { pcm: audio.audio as Float32Array, rate: audio.sampling_rate };
    };
    const p = this.chain.then(run, run);
    this.chain = p.catch(() => {});
    return p;
  }

  /** `/v1/audio/speech`'s answer: a WAV */
  async speech(body: { input?: string; voice?: string; speed?: number }): Promise<Uint8Array> {
    const text = String(body.input ?? "").trim();
    if (!text) throw Object.assign(new Error("no input"), { status: 400, code: "no_input" });
    const { pcm, rate } = await this.speak(text, String(body.voice ?? "bf_emma"), Number(body.speed ?? 1));
    return encodeWav(pcm, rate);
  }

  /** The `voice.batch` job: every line, packed (index → samples), with each line's text, voice and speed in the header */
  engine(): Engine {
    return async (input, progress) => {
      const { items } = input as VoiceBatchInput;
      if (!Array.isArray(items) || !items.length) throw new Error("no lines");
      const list = items.slice(0, 2000).filter((i) => typeof i?.text === "string" && i.text.trim());
      const arrays: Record<string, Float32Array> = {};
      const meta: { text: string; voice: string; speed: number; rate: number }[] = [];
      for (let k = 0; k < list.length; k++) {
        const it = list[k];
        const { pcm, rate } = await this.speak(it.text, it.voice, it.speed);
        arrays[`l${k}`] = pcm;
        meta.push({ text: it.text, voice: it.voice, speed: it.speed, rate });
        progress((k + 1) / list.length);
      }
      return { files: [{ name: "lines.ovlp", type: "application/octet-stream", bytes: pack(meta, arrays) }], meta: { lines: meta.length, device: this.device } };
    };
  }
}
