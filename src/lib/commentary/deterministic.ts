/**
 * The deterministic commentary engine: lines from the curated library (library.ts), chosen for the event and the race
 * story, varied and never repeated close together. It always answers; it is what the booth says without AI, and what
 * it falls back to when the AI is late, wrong or away.
 *
 * For an event it gives the lead commentator's line and, when the booth has two voices and the moment allows, the
 * analyst's follow-up: technical depth by the player's setting, a story the race has been telling (a rivalry, a
 * recovery) when one fits and has not been told lately, and humour only where nothing is serious.
 */
import { fill, LIBRARY, type LineTemplate } from "./library";
import type { CommentarySettings } from "./config";
import type { CommentaryEvent, CommentaryLine, RaceStory, Story, Tone } from "./types";

export interface DeterministicOptions {
  commentators: 1 | 2;
  technical: CommentarySettings["technical"];
  intensity: CommentarySettings["intensity"];
}

export class DeterministicEngine {
  /** When each template was last used (a counter of lines said) */
  private used = new Map<string, number>();
  private said = 0;
  private storyAt = new Map<string, number>();
  /** Every line's text said this race: never the same words twice */
  private saidTexts = new Set<string>();
  private rng: () => number;

  constructor(seed = 1) {
    let x = seed >>> 0 || 1;
    this.rng = () => {
      x ^= x << 13;
      x ^= x >>> 17;
      x ^= x << 5;
      return ((x >>> 0) % 10000) / 10000;
    };
  }

  /** The library's lines for an event: one or two, in the order they are said */
  lines(e: CommentaryEvent, s: RaceStory, o: DeterministicOptions): { lines: CommentaryLine[]; story?: Story } {
    const out: CommentaryLine[] = [];
    const lead = this.pick(e, s, "lead", o);
    if (lead) out.push(this.line(lead.t, lead.text, e, o));
    if (o.commentators === 2) {
      // the analyst: a story first if one fits and is due, else the event's own analysis
      const story = this.storyFor(e, s);
      let second: { t: LineTemplate; text: string } | null = null;
      if (story && this.rng() < 0.7) second = this.pickStory(story, e, s, o);
      if (!second && (o.technical > 0 || e.kind === "raceIntro" || e.kind === "winner") && this.rng() < [0.35, 0.6, 0.85][o.technical]) second = this.pick(e, s, "analyst", o);
      if (second) {
        out.push(this.line(second.t, second.text, e, o));
        if (story && second.t.kind.startsWith("story:")) return { lines: out, story };
      }
    }
    return { lines: out };
  }

  /** A short way back in after the engineer's radio cut across */
  resume(e: CommentaryEvent, s: RaceStory, speaker: "lead" | "analyst" = "lead"): string | null {
    const t = this.choose(LIBRARY.filter((x) => x.kind === "resume" && x.speaker === speaker));
    return t ? fill(t, e, s) : null;
  }

  private line(t: LineTemplate, text: string, e: CommentaryEvent, o: DeterministicOptions): CommentaryLine {
    this.saidTexts.add(text);
    const speaker = o.commentators === 1 ? "lead" : t.speaker;
    // the analyst's lines are colour: a big moment may cut across them
    return { speaker, text, tone: toneFor(t.tone, o.intensity, e), eventId: e.id, staleAtMs: e.staleAtMs, source: "library", urgency: e.serious ? 1 : t.speaker === "analyst" ? 3 : e.importance >= 0.7 ? 2 : 3 };
  }

  private pick(e: CommentaryEvent, s: RaceStory, speaker: "lead" | "analyst", o: DeterministicOptions): { t: LineTemplate; text: string } | null {
    const pool = LIBRARY.filter(
      (t) =>
        t.kind === e.kind &&
        t.speaker === speaker &&
        (t.technical === undefined || t.technical <= o.technical || speaker === "lead") &&
        !(t.wit && (e.serious || o.intensity === 0)) &&
        (!t.when || t.when(e, s))
    );
    // a line written for this case (it has a condition) is better than a general one
    const fitted = pool.filter((t) => t.when);
    const fresh = (xs: LineTemplate[]) => xs.map((t) => ({ t, text: fill(t, e, s) })).filter((x): x is { t: LineTemplate; text: string } => !!x.text && !this.saidTexts.has(x.text));
    // a line written for this case first; if all of those have been said in these words, the general ones
    let candidates = fitted.length && this.rng() < 0.8 ? fresh(fitted) : [];
    if (!candidates.length) candidates = fresh(pool);
    const best = this.choose(candidates.map((c) => c.t));
    return best ? (candidates.find((c) => c.t === best) ?? null) : null;
  }

  private pickStory(story: Story, e: CommentaryEvent, s: RaceStory, o: DeterministicOptions): { t: LineTemplate; text: string } | null {
    const pool = LIBRARY.filter((t) => t.kind === `story:${story.kind}` && !(t.wit && (e.serious || o.intensity === 0)) && (t.technical === undefined || t.technical <= o.technical));
    const ev: CommentaryEvent = { ...e, drivers: story.drivers.map((c) => s.drivers[c]?.ref ?? { code: c, name: c, short: c, player: false }) };
    const extra: Record<string, string | number> = { ...story.facts };
    const candidates = pool.map((t) => ({ t, text: fill(t, ev, s, extra) })).filter((x): x is { t: LineTemplate; text: string } => !!x.text && !this.saidTexts.has(x.text));
    const best = this.choose(candidates.map((c) => c.t));
    if (!best) return null;
    this.storyAt.set(`${story.kind}:${story.key}`, s.lap);
    return candidates.find((c) => c.t === best) ?? null;
  }

  /** A story about the event's drivers, told no more than every six laps and three times a race */
  private storyFor(e: CommentaryEvent, s: RaceStory): Story | null {
    if (e.serious) return null;
    const codes = new Set(e.drivers.map((d) => d.code));
    for (const st of s.stories) {
      if (!st.drivers.some((c) => codes.has(c))) continue;
      const last = this.storyAt.get(`${st.kind}:${st.key}`);
      // told at most three times, not within six laps of the last telling, and only while it is current
      if (st.mentions >= 3 || (last !== undefined && s.lap - last < 6) || s.lap - st.lastLap > 2) continue;
      return st;
    }
    return null;
  }

  /** The least recently used of the candidates; a random one among those never used */
  private choose(tsIn: LineTemplate[]): LineTemplate | null {
    let ts = tsIn;
    if (!ts.length) return null;
    const age = (t: LineTemplate) => this.said - (this.used.get(t.id) ?? -1000);
    // not a template used in the last eight lines, where another will do
    const rested = ts.filter((t) => age(t) > 8);
    if (rested.length) ts = rested;
    const max = Math.max(...ts.map(age));
    const oldest = ts.filter((t) => age(t) === max);
    const t = oldest[Math.floor(this.rng() * oldest.length)];
    this.used.set(t.id, ++this.said);
    return t;
  }
}

/** The line's tone at the player's intensity: calm takes the edge off excitement, lively lifts measured lines a little */
function toneFor(t: Tone, intensity: 0 | 1 | 2, e: CommentaryEvent): Tone {
  if (e.serious) return "serious";
  if (intensity === 0 && t === "excited") return "measured";
  if (intensity === 2 && t === "measured" && e.importance >= 0.7) return "excited";
  return t;
}
