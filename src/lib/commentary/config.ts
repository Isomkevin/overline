/**
 * The player's commentary settings and the presets, by role. Kept in the player's settings (settings.audio.commentary),
 * so they persist; a race reads them each frame, so a change takes effect at once.
 *
 * Everything here may also be set from outside the game later (Overline Cloud's feature flags and personality
 * configuration, docs/commentary-cloud-contract.md): `CommentaryRemoteConfig` is the part that may be.
 */
import type { CommentaryEventKind, PlayerRole } from "./types";
import { DEFAULT_VOICE, type VoiceSettings } from "./voices/voice-settings";

export type CommentaryPreset = "fullBroadcast" | "driverFocus" | "engineerFocus" | "minimal" | "off" | "custom";

export interface CommentarySettings {
  preset: CommentaryPreset;
  enabled: boolean;
  /** AI-written lines (the race engineer AI's provider: a local model or Overline Cloud); off: the curated library */
  ai: boolean;
  /** One commentator or the two-person booth */
  commentators: 1 | 2;
  /** 0..1, of the game's volume */
  volume: number;
  /** How much the voices lift for big moments: 0 calm, 1 normal, 2 lively */
  intensity: 0 | 1 | 2;
  /** How often they speak: 0 only the big moments, 1 normal, 2 busy */
  frequency: 0 | 1 | 2;
  /** Technical analysis: 0 little, 1 some, 2 a lot (tyres, gaps, strategy) */
  technical: 0 | 1 | 2;
  /** Which events are announced at all */
  announce: { overtakes: boolean; pits: boolean; incidents: boolean; fastestLaps: boolean; strategy: boolean; weather: boolean };
  /** Real-world motorsport news (verified, from approved sources) worked in now and then: AI only, needs a source */
  news: boolean;
  /** Spoken language (English only for now; captions follow it) */
  language: "en";
  /** Captions on screen for every line */
  captions: boolean;
  /** The voices (voices/natural.ts): Kokoro on this computer by default, a local speech server, Overline Cloud, or the browser's */
  voice: VoiceSettings;
}

export const DEFAULT_COMMENTARY: CommentarySettings = {
  preset: "driverFocus",
  enabled: true,
  ai: false,
  commentators: 2,
  volume: 0.8,
  intensity: 1,
  frequency: 1,
  technical: 1,
  announce: { overtakes: true, pits: true, incidents: true, fastestLaps: true, strategy: true, weather: true },
  news: false,
  language: "en",
  captions: true,
  voice: DEFAULT_VOICE,
};

/** The presets: what each sets (the player may change any part after, which makes it "custom") */
export const PRESETS: Record<Exclude<CommentaryPreset, "custom">, Partial<CommentarySettings>> = {
  fullBroadcast: { enabled: true, commentators: 2, intensity: 2, frequency: 2, technical: 2, announce: { overtakes: true, pits: true, incidents: true, fastestLaps: true, strategy: true, weather: true } },
  driverFocus: { enabled: true, commentators: 2, intensity: 1, frequency: 0, technical: 0, announce: { overtakes: true, pits: false, incidents: true, fastestLaps: false, strategy: false, weather: true } },
  engineerFocus: { enabled: true, commentators: 2, intensity: 1, frequency: 1, technical: 2, announce: { overtakes: true, pits: true, incidents: true, fastestLaps: true, strategy: true, weather: true } },
  minimal: { enabled: true, commentators: 1, intensity: 0, frequency: 0, technical: 0, announce: { overtakes: true, pits: false, incidents: true, fastestLaps: false, strategy: false, weather: true } },
  off: { enabled: false },
};

export const PRESET_LABEL: Record<CommentaryPreset, string> = {
  fullBroadcast: "Full broadcast",
  driverFocus: "Driver focus",
  engineerFocus: "Engineer focus",
  minimal: "Minimal",
  off: "Off",
  custom: "Custom",
};

export function applyPreset(s: CommentarySettings, preset: Exclude<CommentaryPreset, "custom">): CommentarySettings {
  const p = PRESETS[preset];
  return { ...s, ...p, announce: { ...s.announce, ...(p.announce ?? {}) }, preset };
}

/** Settings read from storage: every field checked, the defaults for what is missing or wrong */
export function sanitizeCommentary(v: unknown): CommentarySettings {
  const o = (v && typeof v === "object" ? v : {}) as Partial<CommentarySettings>;
  const d = DEFAULT_COMMENTARY;
  const lvl = (x: unknown, def: 0 | 1 | 2): 0 | 1 | 2 => (x === 0 || x === 1 || x === 2 ? x : def);
  const b = (x: unknown, def: boolean) => (typeof x === "boolean" ? x : def);
  const a = (o.announce ?? {}) as Partial<CommentarySettings["announce"]>;
  return {
    preset: (["fullBroadcast", "driverFocus", "engineerFocus", "minimal", "off", "custom"] as const).includes(o.preset as CommentaryPreset) ? (o.preset as CommentaryPreset) : d.preset,
    enabled: b(o.enabled, d.enabled),
    ai: b(o.ai, d.ai),
    commentators: o.commentators === 1 ? 1 : 2,
    volume: typeof o.volume === "number" && Number.isFinite(o.volume) ? Math.max(0, Math.min(1, o.volume)) : d.volume,
    intensity: lvl(o.intensity, d.intensity),
    frequency: lvl(o.frequency, d.frequency),
    technical: lvl(o.technical, d.technical),
    announce: {
      overtakes: b(a.overtakes, true),
      pits: b(a.pits, true),
      incidents: b(a.incidents, true),
      fastestLaps: b(a.fastestLaps, true),
      strategy: b(a.strategy, true),
      weather: b(a.weather, true),
    },
    news: b(o.news, d.news),
    language: "en",
    captions: b(o.captions, d.captions),
    voice: sanitizeVoice(o.voice),
  };
}

/** Which announcement switch governs an event kind (null: always on, such as the start and the flag) */
export function announceKey(kind: CommentaryEventKind): keyof CommentarySettings["announce"] | null {
  switch (kind) {
    case "overtake":
    case "newLeader":
    case "battle":
    case "defence":
    case "closing":
    case "startGains":
      return "overtakes";
    case "pitStop":
      return "pits";
    case "undercut":
      return "strategy";
    case "retired":
    case "incident":
    case "yellow":
    case "penalty":
    case "investigation":
      return "incidents";
    case "fastestLap":
      return "fastestLaps";
    case "rain":
    case "drying":
      return "weather";
    default:
      return null;
  }
}

/**
 * How the director paces the booth for a role and the player's settings: the least time between two lines (s), the
 * least importance an event needs, and how much the field beyond the player's car matters
 */
export function pacing(role: PlayerRole, s: CommentarySettings): { gapS: number; minImportance: number; fieldWeight: number; maxQueue: number } {
  const base = role === "driver" ? { gapS: 22, minImportance: 0.45, fieldWeight: 0.55 } : role === "engineer" ? { gapS: 10, minImportance: 0.25, fieldWeight: 1 } : { gapS: 7, minImportance: 0.18, fieldWeight: 1 };
  const f = [1.7, 1, 0.65][s.frequency];
  const imp = [0.15, 0, -0.08][s.frequency];
  // a driver who asked for a busy booth hears more of the field too
  const fieldWeight = role === "driver" ? [0.45, 0.55, 0.85][s.frequency] : base.fieldWeight;
  return { gapS: base.gapS * f, minImportance: Math.max(0.05, base.minImportance + imp), fieldWeight, maxQueue: role === "driver" ? 2 : 3 };
}

/**
 * What Overline Cloud may set remotely, when it orchestrates the AI (docs/commentary-cloud-contract.md). The game
 * merges it over the player's settings only where the player allowed AI, and never turns commentary on by itself
 */
export interface CommentaryRemoteConfig {
  /** Feature flags: AI commentary allowed for this account; news allowed */
  aiAllowed?: boolean;
  newsAllowed?: boolean;
  /** Personality and prompt version the cloud wants used */
  personalityVersion?: string;
  /** Calls a race at most, and the least seconds between two AI calls */
  maxAiCallsPerRace?: number;
  minAiIntervalS?: number;
  /** The AI's latency budget (ms): past it, the library's line is said */
  aiBudgetMs?: number;
}

function sanitizeVoice(v: unknown): VoiceSettings {
  const o = (v && typeof v === "object" ? v : {}) as Partial<VoiceSettings>;
  const id = (x: unknown, d: string) => (typeof x === "string" && /^[a-z]{2}_[a-z]{2,16}$|^[\w.-]{1,48}$/i.test(x) ? x : d);
  return {
    engine: (["auto", "kokoro", "node", "server", "cloud", "browser"] as const).includes(o.engine as VoiceSettings["engine"]) ? (o.engine as VoiceSettings["engine"]) : DEFAULT_VOICE.engine,
    serverUrl: typeof o.serverUrl === "string" && /^https?:\/\//.test(o.serverUrl) ? o.serverUrl.slice(0, 200) : DEFAULT_VOICE.serverUrl,
    lead: id(o.lead, DEFAULT_VOICE.lead),
    analyst: id(o.analyst, DEFAULT_VOICE.analyst),
  };
}
