/**
 * The commentary director: decides whether an event is worth a line, who says it, when, and when to stay quiet.
 *
 * - Events come from the detector (the authoritative race) into the race context; each is scored by how much it
 *   matters, whether it is the player's, and the player's role and settings (`pacing`), and waits in a short queue
 *   ordered by score. Old news is dropped (every event has a time after which it is stale), and so is an event like one
 *   said a moment ago (per kind and per driver cooldowns).
 * - One line at a time. A gap after each, shorter for big moments; a serious moment cuts in on colour.
 * - The engineer's radio comes first (`VoiceArbiter`): while the engineer (or the player on the radio) talks, the booth
 *   waits; if the engineer starts mid-line, the booth stops (or ducks, with clip audio) and, if the line is still news
 *   and was not mostly said, says it again after, with a short way back in. Events that went stale meanwhile are not
 *   said.
 * - Lines come from the AI when it is on and answers within the latency budget with lines that pass the grounding
 *   check, else from the curated library. The AI is asked only for events, never continuously, and its calls are
 *   capped. Nothing here blocks the race: the AI call runs on its own and is dropped if it comes too late.
 */
import { aiLines, compactStory, groundLines, PERSONALITY_VERSION, type CommentaryAiProvider } from "./ai";
import { announceKey, pacing, type CommentaryRemoteConfig, type CommentarySettings } from "./config";
import { RaceContextManager } from "./context";
import { CommentaryDetector, type RaceFrame } from "./detector";
import { DeterministicEngine } from "./deterministic";
import type { NewsCache } from "./news";
import type { CommentaryEvent, CommentaryLine, PlayerRole, Speaker, Tone } from "./types";
import type { VoiceArbiter, VoiceOutput } from "./voice";

export interface DirectorStats {
  events: number;
  queued: number;
  said: number;
  dropped: number;
  stale: number;
  aiCalls: number;
  aiUsed: number;
  aiRejectedLines: number;
  aiFailures: number;
  aiLate: number;
  interruptions: number;
  resumed: number;
  aiLatencyMs: number[];
  /** Time to choose a library line (ms), the slowest seen */
  libraryMsMax: number;
}

export interface DirectorDeps {
  settings: () => CommentarySettings;
  role: () => PlayerRole;
  voice: VoiceOutput;
  arbiter: VoiceArbiter;
  ai?: () => CommentaryAiProvider | null;
  news?: NewsCache;
  remote?: () => CommentaryRemoteConfig | null;
  /** Every line as it starts (captions, logs) */
  onLine?: (line: CommentaryLine) => void;
  /** Volume 0..1 of the game's (muted: 0) */
  masterVolume: () => number;
}

interface Pending {
  event: CommentaryEvent;
  fallback: CommentaryLine[];
  abort: AbortController;
  startedMs: number;
  deadlineMs: number;
  result: CommentaryLine[] | null;
  settled: boolean;
}

const KIND_COOLDOWN_MS: Partial<Record<CommentaryEvent["kind"], number>> = {
  overtake: 6000,
  battle: 25000,
  defence: 30000,
  closing: 30000,
  pitStop: 5000,
  fastestLap: 20000,
  quiet: 90000,
  incident: 4000,
};
const SUBJECT_COOLDOWN_MS = 15000;
const MIN_GAP_MS = 1200;
/** A line interrupted after this much of it was said is not said again */
const MOSTLY_SAID = 0.7;

export class CommentaryDirector {
  readonly detector = new CommentaryDetector();
  readonly context = new RaceContextManager();
  readonly engine = new DeterministicEngine(Date.now() & 0xffff);
  readonly stats: DirectorStats = { events: 0, queued: 0, said: 0, dropped: 0, stale: 0, aiCalls: 0, aiUsed: 0, aiRejectedLines: 0, aiFailures: 0, aiLate: 0, interruptions: 0, resumed: 0, aiLatencyMs: [], libraryMsMax: 0 };
  private queue: { e: CommentaryEvent; score: number }[] = [];
  private current: { line: CommentaryLine; rest: CommentaryLine[]; event: CommentaryEvent } | null = null;
  private held: { lines: CommentaryLine[]; event: CommentaryEvent; resume: boolean } | null = null;
  private pending: Pending | null = null;
  private yielding = false;
  private lastEndMs = -Infinity;
  private lastKind = new Map<string, number>();
  private lastSubject = new Map<string, number>();
  private recentLines: string[] = [];
  private aiLastMs = -Infinity;
  private now = 0;

  constructor(private readonly d: DirectorDeps) {
    d.arbiter.onYield("commentary", () => this.yieldToHigher(), () => this.d.voice.duck(false));
  }

  reset(): void {
    this.detector.reset();
    this.context.reset();
    this.queue = [];
    this.held = null;
    this.pending?.abort.abort();
    this.pending = null;
    this.d.voice.stop();
    this.current = null;
    this.lastEndMs = -Infinity;
    this.d.news?.newRace();
  }

  /** One frame of the race. Cheap: the detector's diffing, the queue, and at most one line started */
  update(f: RaceFrame): void {
    this.now = f.nowMs;
    const s = this.d.settings();
    const events = this.detector.update(f);
    this.context.frame(f, (c) => this.detector.ref(c, f));
    for (const e of events) {
      this.stats.events++;
      this.context.event(e, summary(e));
      if (s.enabled && this.wanted(e, s)) {
        this.queue.push({ e, score: this.score(e) });
        this.stats.queued++;
      }
    }
    if (!s.enabled) {
      if (this.current || this.queue.length) this.silence();
      return;
    }
    this.tick(s);
  }

  /** Everything stops: commentary switched off mid-race */
  silence(): void {
    this.queue = [];
    this.held = null;
    this.pending?.abort.abort();
    this.pending = null;
    if (this.current) {
      this.current = null;
      this.d.voice.stop();
    }
    this.d.arbiter.end("commentary");
  }

  private wanted(e: CommentaryEvent, s: CommentarySettings): boolean {
    const k = announceKey(e.kind);
    if (k && !s.announce[k]) return false;
    if (e.kind === "raceIntro" || e.kind === "lightsOut" || e.kind === "winner") return true;
    const p = pacing(this.d.role(), s);
    if (this.score(e) < p.minImportance) return false;
    const kindAt = this.lastKind.get(e.kind);
    const cd = KIND_COOLDOWN_MS[e.kind];
    if (cd && kindAt !== undefined && this.now - kindAt < cd && e.importance < 0.8) return false;
    const subj = e.drivers.map((x) => x.code).join("-");
    const subjAt = subj ? this.lastSubject.get(`${e.kind}:${subj}`) : undefined;
    if (subjAt !== undefined && this.now - subjAt < SUBJECT_COOLDOWN_MS) return false;
    // two cars swapping back and forth: not every swap, unless it is for the lead
    if ((e.kind === "overtake" || e.kind === "newLeader") && e.drivers.length >= 2 && e.importance < 0.95) {
      const pairAt = this.lastSubject.get(`pass:${[e.drivers[0].code, e.drivers[1].code].sort().join("-")}`);
      if (pairAt !== undefined && this.now - pairAt < 20_000) return false;
    }
    return true;
  }

  private score(e: CommentaryEvent): number {
    const role = this.d.role();
    const p = pacing(role, this.d.settings());
    // the race's big moments (the lead changing hands, the start, the flag) matter to everyone, whatever the role
    let sc = e.importance * (e.player || e.importance >= 0.9 ? 1 : p.fieldWeight);
    // the driver hears what happens to them first; the engineer and the viewer hear the field
    if (e.player && role === "driver") sc += 0.2;
    if (e.serious) sc += 0.15;
    return Math.min(1.2, sc);
  }

  private tick(s: CommentarySettings): void {
    const now = this.now;
    // old news out; the queue kept short, best first
    const before = this.queue.length;
    this.queue = this.queue.filter((q) => q.e.staleAtMs > now + 1500);
    this.stats.stale += before - this.queue.length;
    this.queue.sort((a, b) => b.score - a.score);
    const max = pacing(this.d.role(), s).maxQueue;
    if (this.queue.length > max) {
      this.stats.dropped += this.queue.length - max;
      this.queue.length = max;
    }
    // the engineer, race control, the player on the radio: wait
    if (this.d.arbiter.busyAbove("commentary")) return;
    // a line under way: let it finish, unless something serious has come up and this is only colour
    if (this.current) {
      const top = this.queue[0];
      // a serious moment, the start, the flag, a new leader: those cut across colour
      if (top && (top.e.serious || top.e.importance >= 0.95) && this.current.line.urgency === 3) {
        this.current.rest = [];
        this.d.voice.stop();
      }
      return;
    }
    // an AI answer awaited: say it (or the library's) once it is in, or once it is late
    if (this.pending) {
      const p = this.pending;
      if (!p.settled && now < p.deadlineMs) return;
      if (!p.settled) {
        this.stats.aiLate++;
        p.abort.abort();
      }
      this.pending = null;
      const lines = p.result && p.result.length ? p.result : p.fallback;
      if (p.result?.length) this.stats.aiUsed++;
      if (p.event.staleAtMs > now + 500) this.begin(lines, p.event);
      return;
    }
    // a line the engineer cut across: back to it if it is still news
    if (this.held) {
      const h = this.held;
      this.held = null;
      const fresh = h.lines.filter((l) => l.staleAtMs > now + 800);
      if (fresh.length) {
        this.stats.resumed++;
        if (h.resume) {
          const story = this.context.snapshot();
          // the library's line said again in other words (not the same words twice), after a way back in
          if (fresh[0].source === "library" && fresh[0].speaker === "lead") {
            for (let k = 0; k < 4; k++) {
              const again = this.engine.lines(h.event, story, { commentators: 1, technical: 0, intensity: this.d.settings().intensity }).lines[0];
              // not the same words, and not a line that only works as a first reaction ("And it's done!")
              if (again && again.text !== fresh[0].text && !/^(And|Oh|At last)\b/.test(again.text)) {
                fresh[0] = { ...fresh[0], text: again.text };
                break;
              }
            }
          }
          const way = this.engine.resume(h.event, story, fresh[0].speaker);
          if (way) fresh[0] = { ...fresh[0], text: `${way} ${lowerFirst(fresh[0].text)}` };
        }
        this.begin(fresh, h.event);
        return;
      }
    }
    const top = this.queue[0];
    if (!top) return;
    const big = top.e.serious || top.e.importance >= 0.95;
    const gapMs = big ? 0 : pacing(this.d.role(), s).gapS * 1000 * (top.e.importance >= 0.9 ? 0.3 : top.e.importance >= 0.7 ? 0.55 : 1);
    if (now - this.lastEndMs < Math.max(big ? 500 : MIN_GAP_MS, gapMs)) return;
    this.queue.shift();
    this.prepare(top.e, s);
  }

  /** The lines for an event: the library's now; the AI's if it is on, within budget and in time */
  private prepare(e: CommentaryEvent, s: CommentarySettings): void {
    const t0 = performance.now();
    const story = this.context.snapshot();
    const det = this.engine.lines(e, story, { commentators: s.commentators, technical: s.technical, intensity: s.intensity });
    this.stats.libraryMsMax = Math.max(this.stats.libraryMsMax, performance.now() - t0);
    if (det.story) this.context.mentioned(det.story.kind, det.story.key);
    const remote = this.d.remote?.() ?? null;
    const provider = s.ai && remote?.aiAllowed !== false ? (this.d.ai?.() ?? null) : null;
    const budget = remote?.aiBudgetMs ?? 2600;
    const maxCalls = remote?.maxAiCallsPerRace ?? 120;
    const minInterval = (remote?.minAiIntervalS ?? 4) * 1000;
    const room = e.staleAtMs - this.now - 1500;
    const aiOk = provider && provider.available() && !e.serious && this.stats.aiCalls < maxCalls && this.now - this.aiLastMs >= minInterval && room > 1200;
    if (!aiOk) {
      if (det.lines.length) this.begin(det.lines, e);
      return;
    }
    const speakers: Speaker[] = s.commentators === 2 ? ["lead", "analyst"] : ["lead"];
    const news = s.news && remote?.newsAllowed !== false && e.kind === "quiet" ? (this.d.news?.offer(1) ?? []) : [];
    const req = {
      event: e,
      story: compactStory(story),
      speakers,
      tone: toneOf(e, s),
      technical: s.technical,
      recentLines: this.recentLines.slice(0, 6),
      news,
      language: s.language,
      personalityVersion: remote?.personalityVersion ?? PERSONALITY_VERSION,
    } as const;
    const ac = new AbortController();
    const p: Pending = { event: e, fallback: det.lines, abort: ac, startedMs: this.now, deadlineMs: this.now + Math.min(budget, room), result: null, settled: false };
    this.pending = p;
    this.stats.aiCalls++;
    this.aiLastMs = this.now;
    const started = performance.now();
    provider
      .generate({ ...req, news: [...req.news] }, ac.signal)
      .then((r) => {
        const { kept, rejected } = groundLines(r.lines, { ...req, news: [...req.news] });
        this.stats.aiRejectedLines += rejected.length;
        for (const k of kept) if (k.newsId) this.d.news?.markUsed(k.newsId);
        p.result = aiLines(kept, e, req.tone);
        this.stats.aiLatencyMs.push(Math.round(performance.now() - started));
        if (this.stats.aiLatencyMs.length > 50) this.stats.aiLatencyMs.shift();
      })
      .catch(() => {
        if (!ac.signal.aborted) this.stats.aiFailures++;
        p.result = null;
      })
      .finally(() => {
        p.settled = true;
      });
  }

  private begin(lines: CommentaryLine[], e: CommentaryEvent): void {
    if (!lines.length) return;
    this.lastKind.set(e.kind, this.now);
    const subj = e.drivers.map((x) => x.code).join("-");
    if (subj) this.lastSubject.set(`${e.kind}:${subj}`, this.now);
    if ((e.kind === "overtake" || e.kind === "newLeader") && e.drivers.length >= 2) this.lastSubject.set(`pass:${[e.drivers[0].code, e.drivers[1].code].sort().join("-")}`, this.now);
    // every line of the exchange made ahead: the analyst's is synthesised while the lead speaks
    for (const l of lines) this.d.voice.prepare?.(l);
    this.current = { line: lines[0], rest: lines.slice(1), event: e };
    this.say();
  }

  private say(): void {
    const c = this.current;
    if (!c) return;
    const s = this.d.settings();
    this.d.arbiter.begin("commentary");
    this.d.onLine?.(c.line);
    this.recentLines.unshift(c.line.text);
    if (this.recentLines.length > 10) this.recentLines.pop();
    this.stats.said++;
    const line = c.line;
    this.d.voice.speak(line, s.volume * this.d.masterVolume(), (said) => this.lineEnded(line, said));
  }

  private lineEnded(line: CommentaryLine, said: number): void {
    const c = this.current;
    if (!c || c.line !== line) return;
    if (this.yielding) {
      // the engineer cut in: keep what is still news, to say after
      this.yielding = false;
      this.stats.interruptions++;
      const keep = said < MOSTLY_SAID ? [c.line, ...c.rest] : c.rest;
      this.held = keep.length ? { lines: keep, event: c.event, resume: said > 0.05 || keep[0] !== c.line } : null;
      this.current = null;
      this.lastEndMs = this.now;
      return;
    }
    this.d.arbiter.end("commentary");
    const next = c.rest.shift();
    // a big moment waiting (the start, a new leader, a crash): the colour that was to follow gives way to it
    const bigWaiting = this.queue.some((q) => q.e.serious || q.e.importance >= 0.95);
    if (next && next.staleAtMs > this.now + 300 && !(bigWaiting && next.urgency === 3)) {
      // the second voice picks up after a breath
      this.current = { line: next, rest: c.rest, event: c.event };
      const go = () => {
        if (this.current?.line !== next) return;
        if (this.d.arbiter.busyAbove("commentary")) {
          this.held = { lines: [next, ...this.current.rest], event: c.event, resume: false };
          this.current = null;
          return;
        }
        this.say();
      };
      typeof window !== "undefined" ? window.setTimeout(go, 280) : go();
      return;
    }
    this.current = null;
    this.lastEndMs = this.now;
  }

  /** A higher channel started: duck, or stop and keep the line */
  private yieldToHigher(): void {
    if (!this.current) return;
    this.yielding = true;
    const r = this.d.voice.duck(true);
    if (r === "ducked") this.yielding = false;
  }
}

function toneOf(e: CommentaryEvent, s: CommentarySettings): Tone {
  if (e.serious) return "serious";
  if (e.kind === "finalLap") return "anticipation";
  if (e.kind === "quiet" || e.kind === "pitStop" || e.kind === "undercut" || e.kind === "closing") return "measured";
  if (e.importance >= 0.7) return s.intensity === 0 ? "measured" : "excited";
  return "measured";
}

/** An event in a few words, for the race context's recent list */
export function summary(e: CommentaryEvent): string {
  const [a, b] = e.drivers.map((x) => x.short);
  const f = e.facts;
  switch (e.kind) {
    case "overtake":
      return `${a} passed ${b} for P${f.position}`;
    case "newLeader":
      return `${a} took the lead from ${b}`;
    case "battle":
      return `${a} and ${b} fighting for P${f.position}, ${f.gapS?.toFixed(1)} s`;
    case "defence":
      return `${a} holding off ${b} for P${f.position}`;
    case "pitStop":
      return `${a} pitted${f.stationaryS ? `, ${f.stationaryS.toFixed(1)} s` : ""}${f.compound ? `, ${f.compound}s` : ""}`;
    case "retired":
      return `${a} retired`;
    case "fastestLap":
      return `${a} fastest lap`;
    case "undercut":
      return `${a} undercut ${b}`;
    default:
      return `${e.kind}${a ? ` ${a}` : ""}`;
  }
}

/** "As we were saying," then the line: its first word lower-cased only when it is a common word, never a name */
const COMMON = new Set(["The", "That", "This", "And", "What", "Now", "Here", "There", "It", "It's", "A", "An", "Up", "Still", "Fastest", "Lap", "Last", "Late", "Lights", "Five", "Away", "Halfway", "Final", "Change", "Stop", "Big", "Trouble", "Yellow", "Green", "Spots", "Superb", "Lightning", "Problem", "Purple", "Chequered", "Keep", "Clean", "Textbook", "Hard", "Everyone", "Every", "Somewhere", "Nobody", "Remember", "Different", "Cheap", "Drying", "No", "If", "Running", "After", "At", "With", "Oh", "Good", "Welcome", "Engines", "Thoroughly", "Half", "Sorry"]);
const lowerFirst = (t: string) => {
  const first = t.split(/\s/)[0] ?? "";
  return COMMON.has(first.replace(/[^A-Za-z']/g, "")) ? t[0].toLowerCase() + t.slice(1) : t;
};
