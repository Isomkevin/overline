/**
 * The race event interface: reads the authoritative race status frame by frame (the same `RaceStatus` the HUD and the
 * broadcast cards read, from the page's field or the simulation worker's) and turns what changed into
 * `CommentaryEvent`s. Nothing is guessed: a pass is a change in the running order that holds and is not a stop or a
 * retirement; a battle is two cars within a second at two lap lines running; a fastest lap is the race's own figure.
 *
 * Pure: no DOM, no three.js, no audio. The race calls `update` with the status and the clock.
 */
import type { RaceStatus, RaceStandingEntry } from "@/types/f1";
import type { CommentaryEvent, CommentaryEventKind, DriverRef } from "./types";

export interface RaceFrame {
  race: RaceStatus;
  nowMs: number;
  /** Names and teams by race code, where the race knows them */
  names?: Record<string, { name?: string; team?: string }>;
  /** Rain on the circuit, 0..1 */
  rain?: number;
  trackName: string;
}

/** A change in the order holds this long before it is a pass (ms): side by side, cars swap places frame to frame */
const SETTLE_MS = 2500;
const BATTLE_S = 1.0;
const ATTACK_S = 0.4;
const QUIET_MS = 70_000;

interface Seen {
  position: number;
  pitStops: number;
  inPit: boolean;
  retired: boolean;
  damage: number;
  boxS: number | null;
  compound?: string;
  /** Interval to the car ahead at each of its lap lines, with that car's code */
  lapGaps: { lap: number; ahead: string; gapS: number }[];
  lastLap: number;
  /** The car ahead and since which lap it has been within a second */
  pair: { ahead: string; sinceLap: number; announced: number; defended: number; closingAnnounced: number } | null;
  pitOnLap: number | null;
  /** The lap of the last "closing" call about this car */
  closingMark: number;
  /** When it stopped: the car directly ahead of it then (the one an undercut is on) */
  undercutOn: string | null;
}

export class CommentaryDetector {
  private cars = new Map<string, Seen>();
  private settled: string[] = [];
  private candidate: { order: string[]; since: number } | null = null;
  private phase: RaceStatus["phase"] | null = null;
  private grid: string[] = [];
  private bestLapMs: number | null = null;
  private seenControl = new Set<number>();
  private vsc = false;
  private wet = false;
  private halfway = false;
  private finalLap = false;
  private winner = false;
  private finished = false;
  private startCalled = false;
  private lastEventMs = 0;
  private n = 0;
  /** A stop that may have been undercut: the car that stopped first, the car that stopped after, until when to look */
  private undercuts: { a: string; b: string; untilMs: number }[] = [];
  /** Passes between each pair so far (key: the two codes sorted) */
  private pairPasses = new Map<string, number>();

  reset(): void {
    this.cars.clear();
    this.settled = [];
    this.candidate = null;
    this.phase = null;
    this.grid = [];
    this.bestLapMs = null;
    this.seenControl.clear();
    this.vsc = this.wet = this.halfway = this.finalLap = this.winner = this.finished = this.startCalled = false;
    this.lastEventMs = 0;
    this.undercuts = [];
    this.pairPasses.clear();
  }

  /** The race's drivers as the commentary names them */
  ref(code: string, f: RaceFrame, race = f.race): DriverRef {
    const r = race.standings.find((s) => s.driverCode === code);
    const meta = f.names?.[code];
    const name = meta?.name?.trim() || r?.name?.trim() || code;
    const short = name === code ? code : (name.split(/\s+/).pop() ?? name);
    return { code, name, short, team: meta?.team, player: !!r?.isPlayer };
  }

  update(f: RaceFrame): CommentaryEvent[] {
    const out: CommentaryEvent[] = [];
    const race = f.race;
    const now = f.nowMs;
    const st = race.standings;
    if (!st.length) return out;
    const lap = Math.max(1, st[0].lap ?? race.lap ?? 1);
    const total = race.totalLaps ?? 0;
    const ev = (kind: CommentaryEventKind, importance: number, codes: string[], facts: CommentaryEvent["facts"] = {}, lifeMs = 12_000, serious = false) => {
      const drivers = codes.map((c) => this.ref(c, f));
      out.push({ id: `${kind}-${++this.n}`, kind, atMs: now, lap, importance: Math.max(0, Math.min(1, importance)), drivers, player: drivers.some((d) => d.player), facts: { totalLaps: total || undefined, ...facts }, staleAtMs: now + lifeMs, serious });
    };
    const prevPhase = this.phase;
    this.phase = race.phase;

    // ── Before the lights, and the lights going out ──
    if (race.phase === "lights" && prevPhase !== "lights") {
      this.grid = st.map((s) => s.driverCode);
      ev("raceIntro", 1, this.grid.slice(0, 3), { totalLaps: total, rainPct: Math.round((f.rain ?? 0) * 100) }, 40_000);
    }
    if (race.phase === "racing" && prevPhase === "lights") {
      if (!this.grid.length) this.grid = st.map((s) => s.driverCode);
      ev("lightsOut", 1, [st[0].driverCode], {}, 8_000);
      this.settled = st.map((s) => s.driverCode);
    }
    if (race.phase !== "racing" && race.phase !== "finished") {
      for (const s of st) this.seen(s, lap);
      return out;
    }

    // ── The running order: a pass holds before it counts ──
    const order = st.map((s) => s.driverCode);
    if (!this.settled.length) this.settled = order;
    const same = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);
    if (!same(order, this.settled)) {
      if (!this.candidate || !same(this.candidate.order, order)) this.candidate = { order, since: now };
      else if (now - this.candidate.since >= SETTLE_MS) {
        this.passes(this.settled, order, f, lap, ev);
        this.settled = order;
        this.candidate = null;
      }
    } else this.candidate = null;

    // ── The start: places made on the opening lap ──
    if (!this.startCalled && lap >= 2 && this.grid.length) {
      this.startCalled = true;
      let best: { code: string; gained: number; from: number; to: number } | null = null;
      order.forEach((code, i) => {
        const from = this.grid.indexOf(code);
        if (from < 0) return;
        const gained = from - i;
        if (gained >= 2 && (!best || gained > best.gained)) best = { code, gained, from: from + 1, to: i + 1 };
      });
      if (best) {
        const b = best as { code: string; gained: number; from: number; to: number };
        ev("startGains", 0.45 + 0.05 * Math.min(6, b.gained), [b.code], { places: b.gained, startPos: b.from, position: b.to }, 25_000);
      }
    }

    // ── Each car: stops, retirements, damage, gaps at its lap line ──
    st.forEach((s, i) => {
      const code = s.driverCode;
      const c = this.seen(s, lap);
      const position = i + 1;
      if (s.retired && !c.retired) {
        c.retired = true;
        ev("retired", position <= 3 ? 0.95 : 0.6 + (s.isPlayer ? 0.3 : 0), [code], { position, reason: s.dnfReason ?? "out of the race" }, 25_000, true);
      }
      if (!s.retired && (s.damage ?? 0) - c.damage >= 0.25) {
        ev("incident", Math.min(1, 0.45 + (s.damage ?? 0) * 0.5 + (position <= 5 ? 0.15 : 0)), [code], { position, gapS: undefined, text: (s.damage ?? 0) >= 0.6 ? "heavy damage" : "damage" }, 12_000, (s.damage ?? 0) >= 0.6);
      }
      c.damage = s.damage ?? 0;
      if (s.pitBox) c.boxS = s.pitBox.totalS;
      if ((s.pitStops ?? 0) > c.pitStops) {
        // the car ahead before it stopped: the target of an undercut, if that car stops later
        const before = this.settled.indexOf(code);
        c.undercutOn = before > 0 ? this.settled[before - 1] : null;
        // a car that had stopped first to undercut this one: see who comes out ahead
        for (const [other, oc] of this.cars) if (oc.undercutOn === code && oc.pitStops > 0 && other !== code) this.undercuts.push({ a: other, b: code, untilMs: now + 40_000 });
        ev("pitStop", 0.25 + (position <= 3 ? 0.35 : position <= 10 ? 0.15 : 0), [code], { position, stationaryS: c.boxS ?? undefined, compound: s.compound, fromCompound: c.compound }, 20_000);
        c.pitOnLap = s.lap;
        c.boxS = null;
      }
      c.pitStops = s.pitStops ?? 0;
      if (s.compound) c.compound = s.compound;
      // at its lap line: the interval to the car ahead
      if (s.lap > c.lastLap) {
        c.lastLap = s.lap;
        const ahead = i > 0 ? st[i - 1] : null;
        if (ahead && s.intervalS !== undefined && !s.inPit && !ahead.inPit) {
          c.lapGaps.push({ lap: s.lap, ahead: ahead.driverCode, gapS: s.intervalS });
          if (c.lapGaps.length > 8) c.lapGaps.shift();
          this.pairs(c, s, ahead, position, lap, total, f, ev);
        } else {
          c.pair = null;
        }
      }
      c.position = position;
      c.inPit = !!s.inPit;
    });

    // ── Undercuts: a car that stopped first and came out ahead of the car that was ahead of it ──
    this.undercuts = this.undercuts.filter((u) => {
      if (now > u.untilMs) return false;
      const b = st.find((x) => x.driverCode === u.b);
      if (!b || b.inPit) return true;
      const ia = order.indexOf(u.a), ib = order.indexOf(u.b);
      if (ia >= 0 && ib >= 0 && ia < ib) ev("undercut", ia < 3 ? 0.7 : 0.45, [u.a, u.b], { position: ia + 1, gapS: st[ib]?.intervalS }, 20_000);
      const ca = this.cars.get(u.a);
      if (ca) ca.undercutOn = null;
      return false;
    });

    // ── Fastest lap of the race, from the second lap ──
    for (const s of st) {
      if (s.bestLapMs && s.lap >= 3 && (this.bestLapMs === null || s.bestLapMs < this.bestLapMs - 0.5)) {
        const prev = this.bestLapMs;
        this.bestLapMs = s.bestLapMs;
        if (prev !== null) ev("fastestLap", 0.3 + (st.indexOf(s) < 3 ? 0.15 : 0), [s.driverCode], { lapMs: s.bestLapMs, position: st.indexOf(s) + 1 }, 15_000);
      } else if (s.bestLapMs && this.bestLapMs === null) this.bestLapMs = s.bestLapMs;
    }

    // ── Race control: yellows, investigations, penalties; the VSC ──
    for (const m of race.raceControl ?? []) {
      if (this.seenControl.has(m.id)) continue;
      this.seenControl.add(m.id);
      const code = order.find((c) => m.text.includes(c));
      if (m.kind === "yellow") ev("yellow", 0.55, code ? [code] : [], { text: m.text }, 10_000, true);
      else if (m.kind === "penalty") ev("penalty", 0.65, code ? [code] : [], { text: m.text, reason: m.detail }, 20_000);
      else if (m.kind === "investigation") ev("investigation", 0.5, code ? [code] : [], { text: m.text, reason: m.detail }, 20_000);
    }
    const vscOn = !!race.vsc && race.vsc.phase === "deployed";
    if (vscOn && !this.vsc) ev("vsc", 0.9, [], {}, 15_000, true);
    if (!vscOn && this.vsc) ev("vscEnd", 0.7, [], {}, 10_000);
    this.vsc = vscOn;

    // ── Weather ──
    const rain = f.rain ?? 0;
    if (!this.wet && rain > 0.15) {
      this.wet = true;
      ev("rain", 0.75, [], { rainPct: Math.round(rain * 100) }, 30_000);
    } else if (this.wet && rain < 0.04) {
      this.wet = false;
      ev("drying", 0.6, [], { rainPct: Math.round(rain * 100) }, 30_000);
    }

    // ── Milestones ──
    if (total >= 6 && !this.halfway && lap >= Math.ceil(total / 2) + 1) {
      this.halfway = true;
      ev("halfway", 0.4, [order[0], order[1]].filter(Boolean), { lapsLeft: total - lap + 1, gapS: st[1]?.intervalS }, 30_000);
    }
    if (total > 1 && !this.finalLap && lap >= total) {
      this.finalLap = true;
      ev("finalLap", 0.9, [order[0], order[1]].filter(Boolean), { gapS: st[1]?.intervalS, lapsLeft: 1 }, 30_000);
    }
    if (race.phase === "finished" || st.some((s) => s.finished)) {
      const first = st.find((s) => s.finished);
      if (first && !this.winner) {
        this.winner = true;
        ev("winner", 1, [first.driverCode, ...(st[1] ? [st[1].driverCode] : []), ...(st[2] ? [st[2].driverCode] : [])], { gapS: st[1]?.intervalS, position: 1 }, 30_000);
      }
      const me = st.find((s) => s.isPlayer);
      if (me?.finished && !this.finished && first?.driverCode !== me.driverCode) {
        this.finished = true;
        ev("finished", 0.7, [me.driverCode], { position: st.indexOf(me) + 1, startPos: this.grid.indexOf(me.driverCode) + 1 || undefined }, 30_000);
      }
    }

    // ── A quiet spell: room for analysis ──
    if (out.length) this.lastEventMs = now;
    else if (race.phase === "racing" && lap >= 3 && now - this.lastEventMs > QUIET_MS) {
      this.lastEventMs = now;
      ev("quiet", 0.3, [order[0], order[1]].filter(Boolean), { gapS: st[1]?.intervalS, lapsLeft: total ? total - lap + 1 : undefined }, 20_000);
    }
    return out;
  }

  private seen(s: RaceStandingEntry, lap: number): Seen {
    let c = this.cars.get(s.driverCode);
    if (!c) {
      c = { position: 0, pitStops: s.pitStops ?? 0, inPit: !!s.inPit, retired: !!s.retired, damage: s.damage ?? 0, boxS: null, compound: s.compound, lapGaps: [], lastLap: s.lap, pair: null, pitOnLap: null, closingMark: -99, undercutOn: null };
      this.cars.set(s.driverCode, c);
    }
    void lap;
    return c;
  }

  /** The order changed and held: who passed whom (not a stop, not a retirement) */
  private passes(before: string[], after: string[], f: RaceFrame, lap: number, ev: (k: CommentaryEventKind, imp: number, codes: string[], facts?: CommentaryEvent["facts"], life?: number) => void): void {
    const st = f.race.standings;
    const entry = (c: string) => st.find((s) => s.driverCode === c);
    const found: { passer: string; passed: string; to: number }[] = [];
    after.forEach((code, i) => {
      const was = before.indexOf(code);
      if (was < 0 || was <= i) return;
      const me = entry(code);
      if (!me || me.inPit || me.retired) return;
      // the cars it is now ahead of that were ahead of it, on track (not in the lane, not out)
      for (let k = i + 1; k < after.length; k++) {
        const other = after[k];
        const ob = before.indexOf(other);
        if (ob < 0 || ob > was) continue;
        const o = entry(other);
        if (!o || o.inPit || o.retired) continue;
        const sc = this.cars.get(other);
        if (sc?.inPit) continue;
        found.push({ passer: code, passed: other, to: i + 1 });
      }
    });
    for (const p of found.slice(0, 2)) {
      const c = this.cars.get(p.passer);
      const together = c?.pair && c.pair.ahead === p.passed ? Math.max(0, lap - c.pair.sinceLap) : 0;
      const gained = (before.indexOf(p.passer) - after.indexOf(p.passer)) | 0;
      const lead = p.to === 1;
      const pk = [p.passer, p.passed].sort().join("-");
      const swaps = this.pairPasses.get(pk) ?? 0;
      this.pairPasses.set(pk, swaps + 1);
      const imp = lead ? 1 : p.to <= 3 ? 0.8 : p.to <= 6 ? 0.6 : p.to <= 10 ? 0.45 : 0.3;
      ev(lead ? "newLeader" : "overtake", imp, [p.passer, p.passed], { position: p.to, lapsTogether: together || undefined, places: gained > 1 ? gained : undefined, gapS: entry(p.passer)?.intervalS, swaps: swaps || undefined }, 9_000);
      if (c) c.pair = null;
    }
  }

  /** Two cars within a second at lap lines: a battle, a defence; a car reeling in the one ahead */
  private pairs(
    c: Seen,
    s: RaceStandingEntry,
    ahead: RaceStandingEntry,
    position: number,
    lap: number,
    total: number,
    f: RaceFrame,
    ev: (k: CommentaryEventKind, imp: number, codes: string[], facts?: CommentaryEvent["facts"], life?: number) => void
  ): void {
    const gap = s.intervalS ?? 99;
    const gaps = c.lapGaps.filter((g) => g.ahead === ahead.driverCode).slice(-4);
    if (gap <= BATTLE_S) {
      if (!c.pair || c.pair.ahead !== ahead.driverCode) c.pair = { ahead: ahead.driverCode, sinceLap: s.lap, announced: -99, defended: -99, closingAnnounced: -99 };
      const laps = s.lap - c.pair.sinceLap;
      const imp = (position - 1 <= 1 ? 0.75 : position - 1 <= 3 ? 0.6 : position - 1 <= 10 ? 0.4 : 0.25) + (s.isPlayer || ahead.isPlayer ? 0.15 : 0);
      if (laps >= 1 && s.lap - c.pair.announced >= 4) {
        c.pair.announced = s.lap;
        const trend = gaps.length >= 2 ? (gaps[gaps.length - 1].gapS < gaps[0].gapS - 0.1 ? "closing" : gaps[gaps.length - 1].gapS > gaps[0].gapS + 0.1 ? "pulling away" : "steady") : undefined;
        ev("battle", imp, [s.driverCode, ahead.driverCode], { position: position - 1, gapS: gap, lapsTogether: laps + 1, trend }, 15_000);
      } else if (laps >= 3 && gaps.slice(-2).every((g) => g.gapS <= ATTACK_S) && s.lap - c.pair.defended >= 5) {
        c.pair.defended = s.lap;
        ev("defence", imp + 0.05, [ahead.driverCode, s.driverCode], { position: position - 1, gapS: gap, lapsTogether: laps + 1 }, 15_000);
      }
    } else {
      if (c.pair && c.pair.ahead === ahead.driverCode && gap > 1.6) c.pair = null;
      // reeling in: 1.5-6 s behind, three lap lines closing by 0.25 s a lap or more
      if (gaps.length >= 3 && gap < 6 && gap > 1.2) {
        const rate = (gaps[0].gapS - gaps[gaps.length - 1].gapS) / (gaps.length - 1);
        if (rate >= 0.25 && s.lap - c.closingMark >= 6) {
          const lapsLeft = total ? total - lap + 1 : 99;
          const catchLaps = Math.ceil((gap - 0.5) / rate);
          c.closingMark = s.lap;
          if (catchLaps <= lapsLeft + 1)
            ev("closing", (position - 1 <= 3 ? 0.55 : 0.35) + (s.isPlayer || ahead.isPlayer ? 0.1 : 0), [s.driverCode, ahead.driverCode], { position: position - 1, gapS: gap, rateS: Math.round(rate * 100) / 100, catchLaps: catchLaps <= lapsLeft ? catchLaps : null, trend: "closing" }, 20_000);
        }
      }
    }
    void f;
  }
}
