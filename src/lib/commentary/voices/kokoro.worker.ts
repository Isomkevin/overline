/// <reference lib="webworker" />
/**
 * Kokoro-82M (Apache-2.0; kokoro-js, ONNX Runtime Web) in a worker: the booth's voices made on this computer, so the
 * race never waits for them. WebGPU where the browser has it, else WebAssembly on the CPU (8-bit weights). The model
 * (about 90 MB, q8) is fetched once from Hugging Face and kept in the browser's cache.
 */
import { KokoroTTS } from "kokoro-js";

type In = { type: "load"; model: string } | { type: "speak"; id: number; text: string; voice: string; speed: number };

let tts: Promise<KokoroTTS> | null = null;
const post = (m: unknown, transfer: Transferable[] = []) => (self as unknown as Worker).postMessage(m, transfer);

async function load(model: string): Promise<KokoroTTS> {
  const gpu =
    typeof navigator !== "undefined" &&
    "gpu" in navigator &&
    !!(await (navigator as unknown as { gpu: { requestAdapter(): Promise<unknown> } }).gpu.requestAdapter().catch(() => null));
  const progress = (p: { status?: string; file?: string; loaded?: number; total?: number }) => {
    if (p.status === "progress" && p.file?.endsWith(".onnx")) post({ type: "progress", loaded: p.loaded ?? 0, total: p.total ?? 0 });
  };
  try {
    return await KokoroTTS.from_pretrained(model, { dtype: gpu ? "fp32" : "q8", device: gpu ? "webgpu" : "wasm", progress_callback: progress });
  } catch (e) {
    if (!gpu) throw e;
    return await KokoroTTS.from_pretrained(model, { dtype: "q8", device: "wasm", progress_callback: progress });
  }
}

self.onmessage = async (e: MessageEvent<In>) => {
  const m = e.data;
  if (m.type === "load") {
    tts ??= load(m.model);
    try {
      await tts;
      post({ type: "ready" });
    } catch (err) {
      tts = null;
      post({ type: "failed", error: String(err) });
    }
    return;
  }
  try {
    const t = await (tts ??= load("onnx-community/Kokoro-82M-v1.0-ONNX"));
    const audio = await t.generate(m.text, { voice: m.voice as never, speed: m.speed });
    const pcm = audio.audio as Float32Array;
    post({ type: "audio", id: m.id, pcm, rate: audio.sampling_rate }, [pcm.buffer]);
  } catch (err) {
    post({ type: "error", id: m.id, error: String(err) });
  }
};
