/** The booth's voice settings and Kokoro's voice list: no imports, so the settings module stays light */
/**
 * `auto`: a paired Overline Node's Kokoro when one is ready, else Kokoro on this computer when it can make lines faster
 * than they are said, else Overline Cloud's voices when connected, else the best voice the browser has. `node`: the
 * paired Overline Node only (Settings > Display > Render node)
 */
export type VoiceEngineId = "auto" | "kokoro" | "node" | "server" | "cloud" | "browser";

export interface VoiceSettings {
  engine: VoiceEngineId;
  /** The local server's address (OpenAI-compatible speech) */
  serverUrl: string;
  /** Voice ids per speaker (Kokoro's names; a server may have its own) */
  lead: string;
  analyst: string;
}

export const DEFAULT_VOICE: VoiceSettings = { engine: "auto", serverUrl: "http://localhost:8880", lead: "bf_emma", analyst: "bm_george" };

/** Kokoro's English voices worth hearing in a booth (American and British), with a name for the settings */
export const KOKORO_VOICES: { id: string; label: string }[] = [
  { id: "bf_emma", label: "Emma (British)" },
  { id: "bf_isabella", label: "Isabella (British)" },
  { id: "bf_alice", label: "Alice (British)" },
  { id: "bf_lily", label: "Lily (British)" },
  { id: "af_heart", label: "Heart (American)" },
  { id: "af_bella", label: "Bella (American)" },
  { id: "af_nicole", label: "Nicole (American)" },
  { id: "bm_george", label: "George (British)" },
  { id: "bm_fable", label: "Fable (British)" },
  { id: "bm_lewis", label: "Lewis (British)" },
  { id: "bm_daniel", label: "Daniel (British)" },
  { id: "am_michael", label: "Michael (American)" },
  { id: "am_fenrir", label: "Fenrir (American)" },
  { id: "am_puck", label: "Puck (American)" },
];

