/**
 * The race context manager: the race as a story. It keeps each driver's afternoon (grid slot, best and worst place,
 * passes made and suffered, stops, tyres, incidents), the order now, the events said or seen lately, and the stories
 * that develop: two drivers trading places, a recovery from a bad start, an underdog up front, a team's pit trouble, an
 * odd strategy, a leader under pressure, a charge through the field. Stories evolve (their facts update) and count their
 * mentions, so the booth does not tell the same one twice in a row.
 *
 * Built only from race frames and the detector's events: every fact in it is the race's.
 */
import type { RaceStatus } from "@/types/f1";
import type { RaceFrame } from "./detector";
import type { CommentaryEvent, DriverRef, DriverStory, RaceStory, Story } from "./types";

const RECENT = 8;

export class RaceContextManager {
  private drivers = new Map<string, DriverStory>();
  private stories = new Map<string, Story>();
  private recent: RaceStory["recent"] = [];
  private grid: string[] = [];
  private passLog: { lap: number; passer: string; passed: string }[] = [];
  private lastFrame: RaceFrame | null = null;
  private stopTimes: number[] = [];
  championship?: RaceStory["championship"];

  reset(): void {
    this.drivers.clear();
    this.stories.clear();
    this.recent = [];
    this.grid = [];
    this.passLog = [];
    this.stopTimes = [];
    this.lastFrame = null;
  }

  /** One race frame: the order and each driver's figures */
  frame(f: RaceFrame, refOf: (code: string) => DriverRef): void {
    this.lastFrame = f;
    const st = f.race.standings;
    if (f.race.phase === "lights" || !this.grid.length) this.grid = st.map((s) => s.driverCode);
    st.forEach((s, i) => {
      let d = this.drivers.get(s.driverCode);
      if (!d) {
        d = { ref: refOf(s.driverCode), startPos: this.grid.indexOf(s.driverCode) + 1 || null, position: i + 1, best: i + 1, worst: i + 1, passes: 0, passedBy: 0, stops: 0, compounds: [], bestLapMs: null, retired: false, incidents: 0, lastMentionedMs: 0 };
        this.drivers.set(s.driverCode, d);
      }
      if (f.race.phase === "lights") d.startPos = i + 1;
      d.position = i + 1;
      if (f.race.phase === "racing") {
        d.best = Math.min(d.best, i + 1);
        d.worst = Math.max(d.worst, i + 1);
      }
      d.stops = s.pitStops ?? d.stops;
      if (s.compound) {
        d.compound = s.compound;
        if (!d.compounds.includes(s.compound)) d.compounds.push(s.compound);
      }
      d.bestLapMs = s.bestLapMs ?? d.bestLapMs;
      d.retired = !!s.retired;
    });
  }

  /** An event seen: the drivers' records, the stories, the recent list */
  event(e: CommentaryEvent, summary: string): void {
    this.recent.unshift({ kind: e.kind, lap: e.lap, summary });
    if (this.recent.length > RECENT) this.recent.pop();
    const [a, b] = e.drivers;
    const da = a ? this.drivers.get(a.code) : undefined;
    const db = b ? this.drivers.get(b.code) : undefined;
    switch (e.kind) {
      case "overtake":
      case "newLeader": {
        if (da) da.passes++;
        if (db) db.passedBy++;
        if (a && b) {
          this.passLog.push({ lap: e.lap, passer: a.code, passed: b.code });
          // a rivalry: the same two have swapped places twice or more
          const key = [a.code, b.code].sort().join("-");
          const swaps = this.passLog.filter((p) => [p.passer, p.passed].sort().join("-") === key).length;
          if (swaps >= 2) this.story("rivalry", key, [a.code, b.code], e.lap, { swaps, position: e.facts.position ?? 0 });
          // a charge: three passes or more in five laps
          const recentPasses = this.passLog.filter((p) => p.passer === a.code && p.lap > e.lap - 5).length;
          if (recentPasses >= 3) this.story("charge", a.code, [a.code], e.lap, { passes: recentPasses, position: e.facts.position ?? 0 });
        }
        break;
      }
      case "incident":
        if (da) da.incidents++;
        break;
      case "pitStop":
        if (e.facts.stationaryS) {
          this.stopTimes.push(e.facts.stationaryS);
          const median = [...this.stopTimes].sort((x, y) => x - y)[Math.floor(this.stopTimes.length / 2)];
          if (a && this.stopTimes.length >= 3 && e.facts.stationaryS > median * 1.6 && e.facts.stationaryS - median > 1.2)
            this.story("pitTrouble", a.team ?? a.code, [a.code], e.lap, { lostS: Math.round((e.facts.stationaryS - median) * 10) / 10 });
        }
        break;
      case "battle":
      case "defence":
        if (a && b && (e.facts.position ?? 99) === 1) this.story("leadPressure", "lead", [e.kind === "defence" ? a.code : b.code, e.kind === "defence" ? b.code : a.code], e.lap, { gapS: e.facts.gapS ?? 0, laps: e.facts.lapsTogether ?? 0 });
        break;
      default:
        break;
    }
    // recovery and underdog stories, from where each driver is against where they started and fell to
    for (const d of this.drivers.values()) {
      if (d.startPos === null || d.retired) continue;
      const field = this.drivers.size;
      if (d.worst - d.startPos >= 3 && d.worst - d.position >= 3 && e.lap >= 3) this.story("recovery", d.ref.code, [d.ref.code], e.lap, { from: d.worst, now: d.position, start: d.startPos });
      if (d.startPos > Math.max(4, field * 0.6) && d.position <= 3) this.story("underdog", d.ref.code, [d.ref.code], e.lap, { start: d.startPos, now: d.position });
    }
    // a different strategy: a car in the top six on another compound from the leaders, or a stop count apart
    const top = [...this.drivers.values()].filter((d) => !d.retired).sort((x, y) => x.position - y.position).slice(0, 6);
    if (top.length >= 4) {
      const common = mode(top.map((d) => d.compound ?? ""));
      for (const d of top) if (d.compound && common && d.compound !== common && e.lap >= 3) this.story("altStrategy", d.ref.code, [d.ref.code], e.lap, { compound: d.compound, others: common, stops: d.stops });
    }
  }

  private story(kind: Story["kind"], key: string, drivers: string[], lap: number, facts: Story["facts"]): void {
    const k = `${kind}:${key}`;
    const s = this.stories.get(k);
    if (s) {
      s.lastLap = lap;
      s.facts = facts;
      s.drivers = drivers;
    } else this.stories.set(k, { kind, key, drivers, sinceLap: lap, lastLap: lap, mentions: 0, facts });
  }

  /** A story told: its mention counted */
  mentioned(kind: Story["kind"], key: string): void {
    const s = this.stories.get(`${kind}:${key}`);
    if (s) s.mentions++;
  }

  driver(code: string): DriverStory | undefined {
    return this.drivers.get(code);
  }

  /** The race as a story, now */
  snapshot(): RaceStory {
    const f = this.lastFrame;
    const race: RaceStatus | undefined = f?.race;
    const st = race?.standings ?? [];
    const lap = Math.max(1, st[0]?.lap ?? race?.lap ?? 1);
    const total = race?.totalLaps ?? 0;
    const phase: RaceStory["phase"] =
      !race || race.phase === "lights" ? "pre" : race.phase === "finished" ? "finished" : lap <= 1 ? "start" : total && lap >= total ? "final" : total && lap > total * 0.75 ? "late" : total && lap <= total * 0.25 ? "early" : "middle";
    return {
      lap,
      totalLaps: total,
      phase,
      leader: st[0] ? this.drivers.get(st[0].driverCode)?.ref : undefined,
      order: st.map((s, i) => ({ ref: this.drivers.get(s.driverCode)?.ref ?? { code: s.driverCode, name: s.driverCode, short: s.driverCode, player: s.isPlayer }, position: i + 1, gapS: s.gapToLeaderS, intervalS: s.intervalS, compound: s.compound, stops: s.pitStops ?? 0, inPit: s.inPit })),
      drivers: Object.fromEntries(this.drivers),
      stories: [...this.stories.values()].sort((a, b) => b.lastLap - a.lastLap),
      recent: [...this.recent],
      weather: f?.rain !== undefined ? { rainPct: Math.round(f.rain * 100), wet: f.rain > 0.15 } : undefined,
      vsc: race?.vsc?.phase === "deployed",
      trackName: f?.trackName ?? "",
      championship: this.championship,
    };
  }
}

function mode(xs: string[]): string | null {
  const n = new Map<string, number>();
  for (const x of xs) if (x) n.set(x, (n.get(x) ?? 0) + 1);
  let best: string | null = null;
  let c = 0;
  for (const [k, v] of n) if (v > c) (best = k), (c = v);
  return best;
}
