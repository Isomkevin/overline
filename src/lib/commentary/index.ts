/**
 * Race commentary, put together: the race's frames in, the booth's lines out, through the game's audio priority.
 *
 *   race status ─▶ CommentaryDetector (events) ─▶ RaceContextManager (story)
 *                                     │
 *                                     ▼
 *                           CommentaryDirector ──▶ DeterministicEngine (library)       ┐
 *                                     │       └──▶ CommentaryAiProvider (local / cloud) ┘ lines, checked
 *                                     ▼
 *                     VoiceArbiter ◀─▶ VoiceOutput (speech / clips)  ──▶  captions
 *                          ▲
 *                     the engineer's radio, race control
 *
 * The race calls `update` each frame (cheap) and reads nothing back; switching commentary off, or the AI failing,
 * changes nothing in the race. See docs/commentary.md and docs/commentary-cloud-contract.md.
 */
import type { EngineerAiConfig } from "@/lib/ai/engineer-radio";
import { engineerAiProvider, mockProvider, type CommentaryAiProvider } from "./ai";
import { CommentaryCaptions } from "./captions";
import type { CommentaryRemoteConfig, CommentarySettings } from "./config";
import { CommentaryDirector } from "./director";
import type { RaceFrame } from "./detector";
import { NewsCache, type NewsProvider } from "./news";
import type { PlayerRole } from "./types";
import { SpeechVoice, VoiceArbiter, type VoiceOutput } from "./voice";

export interface CommentaryOptions {
  container: HTMLElement | null;
  settings: () => CommentarySettings;
  role: () => PlayerRole;
  engineerAi: () => EngineerAiConfig;
  masterVolume: () => number;
  /** A provider other than the engineer AI's (tests: the mock; later: Overline Cloud's orchestrator) */
  provider?: CommentaryAiProvider | null;
  news?: NewsProvider | null;
  remote?: () => CommentaryRemoteConfig | null;
  voice?: VoiceOutput;
  arbiter?: VoiceArbiter;
}

export interface Commentary {
  readonly arbiter: VoiceArbiter;
  readonly director: CommentaryDirector;
  update(frame: RaceFrame): void;
  /** A new race (or a restart): the story starts over */
  reset(): void;
  dispose(): void;
}

export function createCommentary(o: CommentaryOptions): Commentary {
  const arbiter = o.arbiter ?? new VoiceArbiter();
  const voice = o.voice ?? new SpeechVoice();
  const captions = o.container && typeof document !== "undefined" ? new CommentaryCaptions(o.container) : null;
  const news = new NewsCache(o.news ?? null);
  const own = engineerAiProvider(o.engineerAi);
  // `?commentary=mock` in the address: the mock AI, for demos and checks with no model at hand
  const mock = typeof location !== "undefined" && /[?&]commentary=mock\b/.test(location.search) ? mockProvider({ delayMs: 600 }) : null;
  const director = new CommentaryDirector({
    settings: o.settings,
    role: o.role,
    voice,
    arbiter,
    ai: () => o.provider ?? mock ?? own,
    news,
    remote: o.remote,
    masterVolume: o.masterVolume,
    onLine: (line) => {
      if (o.settings().captions) captions?.show(line);
    },
  });
  news.refresh();
  return {
    arbiter,
    director,
    update: (f) => director.update(f),
    reset: () => director.reset(),
    dispose: () => {
      director.silence();
      captions?.dispose();
    },
  };
}

export type { CommentarySettings } from "./config";
export type { RaceFrame } from "./detector";
