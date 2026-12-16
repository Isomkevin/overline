/**
 * The AI commentary engine: original dialogue from the race's own facts, through any provider behind one interface.
 *
 * - `CommentaryAiProvider` is the seam: the player's local model (Ollama or an OpenAI-compatible server, the race
 *   engineer AI's settings), Overline Cloud, or a mock for tests and offline demos. A future Overline Cloud orchestrator
 *   is one more provider (docs/commentary-cloud-contract.md); the race never knows which one answered.
 * - The request carries only facts: the event, the race story (order, gaps, tyres, stops, stories, recent lines), the
 *   two personalities, the tone the moment calls for, and verified real-world news when allowed, labelled as such.
 * - Every answer is checked before it is said (`groundLines`): drivers it names must be in the race, every number must
 *   be one the facts hold, lines must be short, and no joke in a serious moment. A line that fails is dropped; if none
 *   is left, the library's line is said instead.
 */
import { chatLocalAi, localAiOn, type EngineerAiConfig } from "@/lib/ai/engineer-radio";
import { servicesChat, servicesConnection } from "@/lib/services/overline-services";
import type { NewsItem } from "./news";
import type { CommentaryEvent, CommentaryLine, RaceStory, Speaker, Tone } from "./types";

export interface CommentaryAiRequest {
  event: CommentaryEvent;
  story: CompactStory;
  /** The voices in the booth: one or both */
  speakers: Speaker[];
  /** The tone the moment asks for */
  tone: Tone;
  technical: 0 | 1 | 2;
  /** Lines said lately, so the AI does not repeat them */
  recentLines: string[];
  /** Verified real-world news, when the player allows it: never part of the race */
  news?: NewsItem[];
  language: "en";
  personalityVersion: string;
}

export interface CommentaryAiResponse {
  lines: { speaker: Speaker; text: string; tone?: Tone; newsId?: string }[];
  /** The provider's own figures, for observability */
  model?: string;
  tokens?: number;
}

export interface CommentaryAiProvider {
  readonly id: string;
  available(): boolean;
  generate(req: CommentaryAiRequest, signal: AbortSignal): Promise<CommentaryAiResponse>;
}

/** The race story cut down to what a prompt needs */
export interface CompactStory {
  track: string;
  lap: number;
  totalLaps: number;
  phase: RaceStory["phase"];
  order: { pos: number; code: string; name: string; gapToLeaderS?: number; intervalS?: number; tyre?: string; stops: number; player?: boolean }[];
  stories: { kind: string; drivers: string[]; facts: Record<string, string | number>; mentions: number }[];
  recentEvents: string[];
  weather?: { rainPct: number };
  vsc: boolean;
}

export function compactStory(s: RaceStory): CompactStory {
  return {
    track: s.trackName,
    lap: s.lap,
    totalLaps: s.totalLaps,
    phase: s.phase,
    order: s.order.slice(0, 12).map((o) => ({
      pos: o.position,
      code: o.ref.code,
      name: o.ref.name,
      gapToLeaderS: o.gapS !== undefined ? r1(o.gapS) : undefined,
      intervalS: o.intervalS !== undefined ? r1(o.intervalS) : undefined,
      tyre: o.compound,
      stops: o.stops,
      player: o.ref.player || undefined,
    })),
    stories: s.stories.slice(0, 4).map((x) => ({ kind: x.kind, drivers: x.drivers, facts: x.facts, mentions: x.mentions })),
    recentEvents: s.recent.slice(0, 5).map((r) => `lap ${r.lap}: ${r.summary}`),
    weather: s.weather ? { rainPct: s.weather.rainPct } : undefined,
    vsc: s.vsc,
  };
}

const r1 = (x: number) => Math.round(x * 10) / 10;

export const PERSONALITY_VERSION = "booth-2026.12-a";

/** The booth, for the model: who they are, how they speak, what they must never do */
export const BOOTH_PROMPT = `You write live race commentary for a motorsport video game, as a two-person broadcast booth. Both are original characters:
- NIA ACHIENG (speaker "lead"): lead commentator. Former Safari Rally co-driver. Quick, vivid, clear; carries the story of the race and lifts her voice for the big moments, never for the small ones.
- THEO BRANDT (speaker "analyst"): technical co-commentator. Twenty years a race engineer. Measured, explains tyres, gaps and strategy, dry wit when the moment allows.
They talk like colleagues: they build on each other, sometimes disagree politely, sometimes joke. Not every exchange is a question and an answer.

RULES (hard):
1. Use ONLY the facts in EVENT and RACE. Never invent a pass, a gap, a lap time, a statistic, a record, a quote or a history. If a number is not in the facts, do not say a number.
2. Name drivers only as they appear in RACE.order (name or code). Never confuse who passed whom or who is where.
3. Each line at most 28 words. One or two lines in all (two only when both speakers are allowed). No stage directions, no emojis.
4. Tone: match the TONE asked. No humour, sarcasm or jokes when the event is serious (a crash, a retirement, a VSC). Ordinary events get ordinary reactions.
5. Do not repeat what RECENT_LINES already said. Tie the event to the race's STORIES when it fits ("that's the third time these two have swapped places"), and say why it matters.
6. REAL_WORLD_NEWS, when present, is real motorsport news from verified sources, not part of this race. Mention it only if it fits naturally, at most once, say it is from the real world, and set newsId. Never mix it with what is happening in this race.
7. Answer with JSON only: {"lines":[{"speaker":"lead"|"analyst","tone":"excited"|"measured"|"serious"|"anticipation"|"warm"|"wry","text":"...","newsId":"optional"}]}`;

export function buildMessages(req: CommentaryAiRequest): { role: "system" | "user"; content: string }[] {
  const ev = { kind: req.event.kind, lap: req.event.lap, drivers: req.event.drivers.map((d) => ({ code: d.code, name: d.name, player: d.player || undefined })), facts: req.event.facts, serious: !!req.event.serious };
  const user = [
    `EVENT: ${JSON.stringify(ev)}`,
    `RACE: ${JSON.stringify(req.story)}`,
    `SPEAKERS ALLOWED: ${req.speakers.join(", ")}`,
    `TONE: ${req.tone}`,
    `TECHNICAL DEPTH: ${["light", "some", "deep"][req.technical]}`,
    `RECENT_LINES: ${JSON.stringify(req.recentLines.slice(0, 6))}`,
    req.news?.length ? `REAL_WORLD_NEWS: ${JSON.stringify(req.news.map((n) => ({ id: n.id, headline: n.headline, source: n.source, published: n.publishedAt.slice(0, 10) })))}` : "",
  ]
    .filter(Boolean)
    .join("\n");
  return [
    { role: "system", content: BOOTH_PROMPT },
    { role: "user", content: user },
  ];
}

/** The model's text read as lines: the JSON it was asked for, or nothing */
export function parseLines(raw: string): CommentaryAiResponse["lines"] {
  const m = raw.match(/\{[\s\S]*\}/);
  if (!m) return [];
  try {
    const j = JSON.parse(m[0]) as { lines?: { speaker?: string; text?: string; tone?: string; newsId?: string }[] };
    return (j.lines ?? [])
      .filter((l) => typeof l.text === "string" && l.text.trim())
      .slice(0, 2)
      .map((l) => ({ speaker: l.speaker === "analyst" ? "analyst" : "lead", text: l.text!.trim(), tone: TONES.includes(l.tone as Tone) ? (l.tone as Tone) : undefined, newsId: l.newsId || undefined }));
  } catch {
    return [];
  }
}

const TONES: Tone[] = ["excited", "measured", "serious", "anticipation", "warm", "wry"];
const WIT = /\b(joke|funny|lol|haha|podcast|keys|memo)\b/i;

/**
 * The grounding check: each line kept only if every driver it names is in the race, every number in it is one of the
 * facts (or a place, lap or count the race holds), it is short, and it is not wry in a serious moment. News lines need
 * a news id the request carried
 */
export function groundLines(lines: CommentaryAiResponse["lines"], req: CommentaryAiRequest): { kept: CommentaryAiResponse["lines"]; rejected: { text: string; why: string }[] } {
  const allowedNames = new Set<string>();
  for (const o of req.story.order) {
    allowedNames.add(o.code.toLowerCase());
    for (const part of o.name.split(/\s+/)) if (part.length > 2) allowedNames.add(part.toLowerCase());
  }
  for (const d of req.event.drivers) {
    allowedNames.add(d.code.toLowerCase());
    for (const part of d.name.split(/\s+/)) if (part.length > 2) allowedNames.add(part.toLowerCase());
  }
  const nums = new Set<string>();
  const addNum = (x: number | undefined) => {
    if (x === undefined || !Number.isFinite(x)) return;
    for (const v of [x, Math.round(x), r1(x), Math.round(x * 100) / 100]) nums.add(String(v));
  };
  const f = req.event.facts;
  [f.position, f.places, f.gapS, f.lapsTogether, f.stationaryS, f.lapsLeft, f.totalLaps, f.rateS, f.catchLaps ?? undefined, f.swaps, f.startPos, f.rainPct, req.story.lap, req.story.totalLaps, req.event.lap].forEach((v) => addNum(v as number | undefined));
  if (f.lapMs) {
    addNum(f.lapMs / 1000);
    const m = Math.floor(f.lapMs / 60000), sec = (f.lapMs % 60000) / 1000;
    nums.add(`${m}:${sec.toFixed(3).padStart(6, "0")}`);
    nums.add(`${m}:${sec.toFixed(1).padStart(4, "0")}`);
  }
  if (req.story.totalLaps) addNum(Math.max(0, req.story.totalLaps - req.story.lap + 1));
  for (const o of req.story.order) {
    addNum(o.pos);
    addNum(o.gapToLeaderS);
    addNum(o.intervalS);
    addNum(o.stops);
  }
  for (const st of req.story.stories) for (const v of Object.values(st.facts)) if (typeof v === "number") addNum(v);
  addNum(req.story.order.length);
  for (const n of [0, 1, 2, 3, 4, 5]) nums.add(String(n));
  const newsIds = new Set((req.news ?? []).map((n) => n.id));
  const kept: CommentaryAiResponse["lines"] = [];
  const rejected: { text: string; why: string }[] = [];
  for (const l of lines) {
    const words = l.text.split(/\s+/).length;
    if (words > 34) {
      rejected.push({ text: l.text, why: "too long" });
      continue;
    }
    if (!req.speakers.includes(l.speaker)) {
      rejected.push({ text: l.text, why: "speaker not in the booth" });
      continue;
    }
    if (req.event.serious && (l.tone === "wry" || WIT.test(l.text))) {
      rejected.push({ text: l.text, why: "humour in a serious moment" });
      continue;
    }
    // numbers: each one must be a fact ("P3" and "lap 12" count their digits; ordinals like "third" are words)
    const found = l.text.match(/\d+(?::\d{2}(?:\.\d+)?|\.\d+)?/g) ?? [];
    const bad = found.find((n) => !nums.has(n) && !nums.has(String(Number(n))));
    if (bad) {
      rejected.push({ text: l.text, why: `number not in the facts: ${bad}` });
      continue;
    }
    // names: capitalised words that look like a driver code (3 capitals) must be in the race
    const codes = l.text.match(/\b[A-Z]{3}\b/g) ?? [];
    const strange = codes.find((c) => !allowedNames.has(c.toLowerCase()) && !["VSC", "DRS", "ERS", "MGU"].includes(c));
    if (strange) {
      rejected.push({ text: l.text, why: `driver not in the race: ${strange}` });
      continue;
    }
    if (l.newsId && !newsIds.has(l.newsId)) {
      rejected.push({ text: l.text, why: "news it was not given" });
      continue;
    }
    kept.push(l);
  }
  return { kept, rejected };
}

/** The player's own model (the race engineer AI's provider and model), or Overline Cloud when that is the provider */
export function engineerAiProvider(cfg: () => EngineerAiConfig): CommentaryAiProvider {
  return {
    get id() {
      const c = cfg();
      return c.provider === "cloud" ? "overline-cloud" : `${c.provider}:${c.model}`;
    },
    available: () => localAiOn(cfg()),
    async generate(req, signal) {
      const c = cfg();
      const raw =
        c.provider === "cloud"
          ? await cloudChat(buildMessages(req), signal)
          : await chatLocalAi(buildMessages(req), c, signal, { maxTokens: 160, temperature: 0.8, purpose: "commentary" });
      return { lines: parseLines(raw), model: c.model };
    },
  };
}

async function cloudChat(messages: { role: "system" | "user"; content: string }[], signal: AbortSignal): Promise<string> {
  if (!servicesConnection()) throw new Error("Overline Cloud is not connected");
  const r = await servicesChat(messages, { purpose: "commentary", maxTokens: 160, temperature: 0.8, signal });
  if (!r.ok) throw new Error(r.reason);
  return r.value.text;
}

/**
 * A mock provider: answers from the facts alone, after a set delay, sometimes with a line that breaks a rule (to
 * exercise the check), or not at all. For the verification script and for demos with no model at hand
 */
export function mockProvider(opts: { delayMs?: number; failEvery?: number; inventEvery?: number } = {}): CommentaryAiProvider {
  let n = 0;
  return {
    id: "mock",
    available: () => true,
    async generate(req, signal) {
      n++;
      await new Promise<void>((res, rej) => {
        const t = setTimeout(res, opts.delayMs ?? 300);
        signal.addEventListener("abort", () => (clearTimeout(t), rej(new DOMException("aborted", "AbortError"))));
      });
      if (opts.failEvery && n % opts.failEvery === 0) throw new Error("mock outage");
      const [a, b] = req.event.drivers;
      const lines: CommentaryAiResponse["lines"] = [];
      const p = req.event.facts.position;
      if (opts.inventEvery && n % opts.inventEvery === 0) lines.push({ speaker: "lead", text: `${a?.name ?? "The leader"} sets a record 47 seconds faster than anyone!`, tone: "excited" });
      else if (req.event.kind === "overtake" || req.event.kind === "newLeader")
        lines.push({ speaker: "lead", text: `${a?.name} finds the gap on ${b?.name}${p ? ` and takes P${p}` : ""}. The story of this race just changed.`, tone: "excited" });
      else lines.push({ speaker: "lead", text: `${a?.name ?? "The field"} on lap ${req.event.lap}: that matters here.`, tone: req.tone });
      if (req.speakers.includes("analyst")) lines.push({ speaker: "analyst", text: `And the reason, Nia: track position. Everything else follows from it.`, tone: "measured" });
      return { lines, model: "mock" };
    },
  };
}

/** The AI's lines as the booth's lines */
export function aiLines(kept: CommentaryAiResponse["lines"], e: CommentaryEvent, fallbackTone: Tone): CommentaryLine[] {
  return kept.map((l) => ({ speaker: l.speaker, text: l.text, tone: l.tone ?? fallbackTone, eventId: e.id, staleAtMs: e.staleAtMs, source: "ai" as const, urgency: e.serious ? 1 : l.speaker === "analyst" ? 3 : e.importance >= 0.7 ? 2 : 3 }));
}
