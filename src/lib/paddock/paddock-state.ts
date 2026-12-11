/**
 * The Paddock: the team behind the driver, between races. The player is the team principal; three AI staff (the
 * Technical Director, the Race Strategist and the Loophole Specialist) send memos, and the Stewards rule on protests.
 *
 * Everything the staff know is real game state: the career's season (standings, the next round, the last result and
 * its penalties), the Overlord's model of the driver (where they lose time) and the rulebook read from the code
 * (rulebook.ts). What the team principal decides is kept here, in its own save (`overline.paddock`): the budget, the
 * stewards' trust, development, the race plans and grey-area plays adopted, and every hearing. A plan adopted for a
 * circuit is what the race briefing reads out at that circuit.
 *
 * Without an active career the Paddock opens on a demo season, so it can be shown on its own.
 */
import { loadCareerSave, nextRound, seasonStandings, promotionPlaces, type CareerRun } from "@/lib/career/career-state";
import { lapsFor, seriesById, stopsFor } from "@/lib/career/ladder";
import { readMemory } from "@/lib/ai/overlord/overlord-memory";
import { weaknessOf } from "@/lib/ai/overlord/player-model";
import { TRACKS, getTrackInfo } from "@/lib/track-registry";
import { rulebook } from "./rulebook";

export type StaffId = "td" | "strategist" | "loophole" | "stewards";

export const STAFF: Record<StaffId, { name: string; role: string; initials: string; colour: string; brief: string }> = {
  td: { name: "Ines Varga", role: "Technical Director", initials: "IV", colour: "#38bdf8", brief: "Where the car is slow, and what to build with the money" },
  strategist: { name: "Tomás Reyes", role: "Race Strategist", initials: "TR", colour: "#ccff00", brief: "The plan for the next round: stints, stops, tyres" },
  loophole: { name: "Odile Marchetti", role: "Regulations & Grey Areas", initials: "OM", colour: "#f59e0b", brief: "What the rulebook allows that rivals haven't noticed" },
  stewards: { name: "The Stewards", role: "Race control panel", initials: "⚖", colour: "#ef4444", brief: "Protests, penalties and hearings" },
};

export interface PaddockContext {
  demo: boolean;
  careerId: string;
  team: string;
  series: string;
  car: string;
  season: { round: number; of: number; attempt: number };
  championship: { position: number; of: number; points: number; leaderPoints: number; promotionTop: number };
  nextRound?: { trackId: string; circuit: string; laps: number; stopsRequired: number; lengthKm: number; openWheel: boolean };
  lastRound?: { circuit: string; position: number; grid: number; points: number; penaltyS: number; lapsLed: number; fastestLap: boolean; dnf: boolean };
  rounds: { circuit: string; position: number | null; penaltyS: number }[];
  rivals: { code: string; name: string; points: number; position: number; pace: number; aggression: number }[];
  driver: { weakness: string; weakBand?: "slow" | "medium" | "fast"; corners?: Record<string, number>; consistency?: number; trials: number; trialsBeaten: number; nemesis?: string };
}

const humanize = (s: string) => s.replace(/([a-z])([A-Z0-9])/g, "$1 $2").replace(/^./, (c) => c.toUpperCase());

function activeRun(): CareerRun | null {
  try {
    const save = loadCareerSave();
    const run = save.runs.find((r) => r.id === save.activeId) ?? save.runs.find((r) => r.status === "active") ?? null;
    return run?.season ? run : null;
  } catch {
    return null;
  }
}

export function paddockContext(): PaddockContext {
  const mem = readMemory();
  const w = mem.model ? weaknessOf(mem.model) : null;
  const bands = mem.model?.bands;
  const raced = mem.plans.filter((p) => p.outcome);
  const nemesis = Object.values(mem.rivals).sort((a, b) => b.battles - a.battles)[0];
  const driver: PaddockContext["driver"] = {
    weakness: !w ? "Not enough laps yet for the Overlord's model" : w.kind === "corners" ? `${w.band} corners (${Math.round(w.deficit * 100)}% under the car's limit)` : w.kind === "consistency" ? "Consistency between laps" : "No clear weakness",
    weakBand: w?.kind === "corners" ? w.band : undefined,
    corners: bands
      ? Object.fromEntries(Object.entries(bands).filter(([, b]) => b).map(([k, b]) => [k, Math.round((b as { apexScale: number }).apexScale * 1000) / 10]))
      : undefined,
    consistency: mem.model ? Math.round(mem.model.consistency * 100) / 100 : undefined,
    trials: raced.length,
    trialsBeaten: raced.filter((p) => p.outcome!.verdict === "triumph").length,
    nemesis: nemesis && nemesis.battles >= 2 ? nemesis.name ?? nemesis.code : undefined,
  };
  const run = activeRun();
  return run ? fromCareer(run, driver) : demoContext(driver);
}

function fromCareer(run: CareerRun, driver: PaddockContext["driver"]): PaddockContext {
  const season = run.season!;
  const series = seriesById(season.seriesId);
  const standings = seasonStandings(season);
  const meIdx = standings.findIndex((r) => r.who === "me");
  const rivalById = new Map(run.rivals.map((r) => [r.id, r]));
  const next = nextRound(season);
  const circuits = season.settings.circuits;
  const done = season.rounds.map((r, i) => ({ r, i })).filter((x) => x.r);
  const last = done[done.length - 1];
  let nextRoundCtx: PaddockContext["nextRound"];
  const nextId = next !== null ? circuits[next] : !season.started ? circuits[0] : undefined;
  if (nextId && series) {
    const info = getTrackInfo(nextId);
    const laps = lapsFor(series, season.race.raceLength, info.lengthM);
    nextRoundCtx = {
      trackId: nextId,
      circuit: info.name,
      laps,
      stopsRequired: stopsFor(series, season.race.raceLength, laps),
      lengthKm: Math.round(info.lengthM / 100) / 10,
      openWheel: series.family === "grandPrix",
    };
  }
  return {
    demo: false,
    careerId: run.id,
    team: "Overline Racing",
    series: series ? humanize(series.family) + (series.region ? ` (${humanize(series.region)})` : "") : season.seriesId,
    car: String(season.settings.car),
    season: { round: done.length + (next !== null ? 1 : 0), of: circuits.length, attempt: season.attempt },
    championship: {
      position: meIdx + 1,
      of: standings.length,
      points: standings[meIdx]?.points ?? 0,
      leaderPoints: standings[0]?.points ?? 0,
      promotionTop: series ? promotionPlaces(series, season.race.gridSize) : 3,
    },
    nextRound: nextRoundCtx,
    lastRound: last
      ? {
          circuit: getTrackInfo(last.r!.trackId).name,
          position: last.r!.position,
          grid: last.r!.grid,
          points: last.r!.points,
          penaltyS: last.r!.penaltyS,
          lapsLed: last.r!.lapsLed,
          fastestLap: last.r!.fastestLap,
          dnf: last.r!.dnf,
        }
      : undefined,
    rounds: season.rounds.map((r, i) => ({ circuit: getTrackInfo(circuits[i]).name, position: r?.position ?? null, penaltyS: r?.penaltyS ?? 0 })),
    rivals: standings
      .filter((s) => s.who !== "me")
      .slice(0, 6)
      .map((s) => {
        const r = rivalById.get(s.who);
        return {
          code: r?.code ?? s.who.slice(0, 3).toUpperCase(),
          name: r ? `${r.first} ${r.last}` : s.who,
          points: s.points,
          position: standings.indexOf(s) + 1,
          pace: r ? Math.round(r.rating * 100) : 50,
          aggression: r ? Math.round(r.aggression * 100) / 100 : 0,
        };
      }),
    driver,
  };
}

/** A season to show the Paddock with when no career is under way (made-up names, the game's real circuits) */
function demoContext(driver: PaddockContext["driver"]): PaddockContext {
  // the game's own circuits, the real ones first (a copy may not ship every circuit)
  const pool = [...DEMO_TRACKS.filter((id) => TRACKS.some((t) => t.id === id)), ...TRACKS.filter((t) => t.quality !== "generated").map((t) => t.id)];
  const pick = (i: number) => getTrackInfo(pool[i] ?? pool[0] ?? TRACKS[0].id);
  const next = pick(3);
  return {
    demo: true,
    careerId: "demo",
    team: "Overline Racing",
    series: "GT3 Championship",
    car: "Overline GT",
    season: { round: 4, of: 6, attempt: 1 },
    championship: { position: 4, of: 12, points: 41, leaderPoints: 58, promotionTop: 3 },
    nextRound: { trackId: next.id, circuit: next.name, laps: 14, stopsRequired: 1, lengthKm: Math.round(next.lengthM / 100) / 10, openWheel: false },
    lastRound: { circuit: pick(2).name, position: 5, grid: 9, points: 10, penaltyS: 5, lapsLed: 0, fastestLap: false, dnf: false },
    rounds: [
      { circuit: pick(0).name, position: 3, penaltyS: 0 },
      { circuit: pick(1).name, position: 6, penaltyS: 0 },
      { circuit: pick(2).name, position: 5, penaltyS: 5 },
      { circuit: next.name, position: null, penaltyS: 0 },
    ],
    rivals: [
      { code: "ROU", name: "Valentin Roux", points: 58, position: 1, pace: 81, aggression: 0.6 },
      { code: "OKA", name: "Amara Okafor", points: 52, position: 2, pace: 78, aggression: -0.2 },
      { code: "SAT", name: "Kenji Sato", points: 44, position: 3, pace: 74, aggression: 0.3 },
      { code: "BRA", name: "Freya Brandt", points: 37, position: 5, pace: 70, aggression: 0.1 },
    ],
    driver: driver.weakBand ? driver : { ...driver, weakness: "slow corners (9% under the car's limit)", weakBand: "slow", corners: { slow: 91, medium: 95.5, fast: 97.2 }, consistency: 0.86 },
  };
}

const DEMO_TRACKS = ["rwanda_official", "spielberg", "okayama", "watkins_glen"];

// ── The team principal's save ──

export interface LedgerLine {
  at: number;
  who: StaffId | "you";
  text: string;
  amountK?: number;
}
export interface Hearing {
  id: string;
  at: number;
  title: string;
  /** Who brought it: you against a rival, or a rival against you */
  by: "you" | string;
  against: "you" | string;
  ref?: string;
  status: "pending" | "ruled";
  verdict?: "upheld" | "dismissed" | "warning";
  fineK?: number;
  repDelta?: number;
  program?: string;
}
export interface PaddockSave {
  v: 1;
  careerId: string;
  budgetK: number;
  /** The stewards' trust in the team, 0-100: high, they give the benefit of the doubt */
  reputation: number;
  dev: Record<"aero" | "mechanical" | "power" | "reliability", number>;
  ledger: LedgerLine[];
  plays: { ref: string; title: string; at: number; round: number; risk: number }[];
  plans: { trackId: string; circuit: string; text: string; at: number }[];
  hearings: Hearing[];
  memos: Partial<Record<StaffId, { at: number; program: string; decided?: string }>>;
  roundsSeen: number;
}

const KEY = "overline.paddock";

export function loadPaddock(ctx: PaddockContext): PaddockSave {
  try {
    const raw = localStorage.getItem(KEY);
    const all = raw ? (JSON.parse(raw) as Record<string, PaddockSave>) : {};
    const s = all[ctx.careerId];
    if (s?.v === 1) return s;
  } catch {}
  return {
    v: 1,
    careerId: ctx.careerId,
    budgetK: 2400,
    reputation: 62,
    dev: { aero: 1, mechanical: 1, power: 1, reliability: 1 },
    ledger: [{ at: Date.now(), who: "you", text: `Took charge of ${ctx.team} in the ${ctx.series}`, amountK: 2400 }],
    plays: [],
    plans: [],
    // the last round's penalty is the first case the Stewards review
    hearings: ctx.lastRound?.penaltyS
      ? [{ id: `h-first-${ctx.careerId}`, at: Date.now(), title: `Review: +${ctx.lastRound.penaltyS} s at ${ctx.lastRound.circuit}`, by: "Race control", against: "you", status: "pending" }]
      : [],
    memos: {},
    roundsSeen: ctx.rounds.filter((r) => r.position !== null).length,
  };
}

export function savePaddock(s: PaddockSave): void {
  try {
    const raw = localStorage.getItem(KEY);
    const all = raw ? (JSON.parse(raw) as Record<string, PaddockSave>) : {};
    all[s.careerId] = s;
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {}
}

export function resetPaddock(careerId: string): void {
  try {
    const raw = localStorage.getItem(KEY);
    const all = raw ? (JSON.parse(raw) as Record<string, PaddockSave>) : {};
    delete all[careerId];
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {}
}

/** The plan adopted for a circuit, for the race briefing; null when none */
export function paddockPlanFor(trackId: string): string | null {
  try {
    const raw = localStorage.getItem(KEY);
    const all = raw ? (JSON.parse(raw) as Record<string, PaddockSave>) : {};
    const plans = Object.values(all).flatMap((s) => s.plans.filter((p) => p.trackId === trackId));
    plans.sort((a, b) => b.at - a.at);
    return plans[0]?.text ?? null;
  } catch {
    return null;
  }
}

// ── Decisions ──

export type Decision =
  | { type: "Approve"; title: string; area: string; costK: number }
  | { type: "AdoptPlan"; title: string }
  | { type: "AdoptPlay"; ref: string; title: string; risk: number }
  | { type: "Protest"; rival: string; ref: string }
  | { type: "Decline"; title: string };

const AREAS = ["aero", "mechanical", "power", "reliability"] as const;

/** Applies what the team principal decided; returns the new save and a line for the toast */
export function decide(s: PaddockSave, ctx: PaddockContext, staff: StaffId, d: Decision): { save: PaddockSave; message: string; ok: boolean } {
  const next: PaddockSave = { ...s, dev: { ...s.dev }, ledger: [...s.ledger], plays: [...s.plays], plans: [...s.plans], hearings: [...s.hearings], memos: { ...s.memos } };
  const log = (text: string, amountK?: number) => next.ledger.unshift({ at: Date.now(), who: staff, text, amountK });
  const mark = (decided: string) => {
    const m = next.memos[staff];
    if (m) next.memos[staff] = { ...m, decided };
  };
  switch (d.type) {
    case "Approve": {
      const cost = Math.max(0, Math.round(d.costK));
      if (cost > next.budgetK) return { save: s, ok: false, message: `Not enough budget: ${fmtK(cost)} asked, ${fmtK(next.budgetK)} left` };
      const area = (AREAS as readonly string[]).includes(d.area) ? (d.area as (typeof AREAS)[number]) : "mechanical";
      if (next.dev[area] >= 5) return { save: s, ok: false, message: `${humanize(area)} is fully developed` };
      next.budgetK -= cost;
      next.dev[area] += 1;
      log(`Approved: ${d.title}`, -cost);
      mark(`Approved ${d.title}`);
      return { save: next, ok: true, message: `${d.title} approved · ${fmtK(cost)}` };
    }
    case "AdoptPlan": {
      if (!ctx.nextRound) return { save: s, ok: false, message: "No round coming up to plan" };
      next.plans = next.plans.filter((p) => p.trackId !== ctx.nextRound!.trackId);
      next.plans.unshift({ trackId: ctx.nextRound.trackId, circuit: ctx.nextRound.circuit, text: d.title, at: Date.now() });
      log(`Race plan for ${ctx.nextRound.circuit}: ${d.title}`);
      mark(`Adopted ${d.title}`);
      return { save: next, ok: true, message: `Plan set for ${ctx.nextRound.circuit}. The pit wall will brief it.` };
    }
    case "AdoptPlay": {
      const clause = rulebook().find((c) => c.ref === d.ref);
      if (!clause?.loophole) return { save: s, ok: false, message: "That clause has no grey area" };
      next.plays = next.plays.filter((p) => p.ref !== d.ref);
      next.plays.unshift({ ref: d.ref, title: d.title || clause.loophole.play, at: Date.now(), round: ctx.season.round, risk: clause.loophole.protestRisk });
      log(`Grey-area play adopted (${d.ref}): ${d.title || clause.loophole.play}`);
      mark(`Adopted play ${d.ref}`);
      return { save: next, ok: true, message: `Play ${d.ref} adopted · ${Math.round(clause.loophole.protestRisk * 100)}% protest risk` };
    }
    case "Protest": {
      const fee = 25;
      if (next.budgetK < fee) return { save: s, ok: false, message: "A protest costs a 25k deposit" };
      next.budgetK -= fee;
      const id = `h${Date.now().toString(36)}`;
      next.hearings.unshift({ id, at: Date.now(), title: `${STAFF.loophole.role}: protest against ${d.rival} (${d.ref})`, by: "you", against: d.rival, ref: d.ref, status: "pending" });
      log(`Protest lodged against ${d.rival} under ${d.ref}`, -fee);
      mark(`Protested ${d.rival}`);
      return { save: next, ok: true, message: `Protest lodged against ${d.rival}. The Stewards will hear it.` };
    }
    case "Decline":
      log(`Declined: ${d.title}`);
      mark(`Declined ${d.title}`);
      return { save: next, ok: true, message: "Declined" };
  }
}

/**
 * New career rounds since the Paddock last looked: a penalty in a round becomes a hearing to review, and every play
 * adopted for that round may draw a rival's protest (its risk, less the stewards' trust)
 */
export function catchUp(s: PaddockSave, ctx: PaddockContext): PaddockSave {
  const raced = ctx.rounds.filter((r) => r.position !== null);
  if (raced.length <= s.roundsSeen) return s;
  const next: PaddockSave = { ...s, hearings: [...s.hearings], ledger: [...s.ledger] };
  for (let i = s.roundsSeen; i < raced.length; i++) {
    const r = raced[i];
    const prize = r.position !== null ? Math.max(0, 200 - (r.position - 1) * 25) : 0;
    if (prize) next.ledger.unshift({ at: Date.now(), who: "you", text: `Prize money, ${r.circuit}: P${r.position}`, amountK: prize });
    next.budgetK += prize;
    if (r.penaltyS > 0)
      next.hearings.unshift({ id: `h${Date.now().toString(36)}${i}`, at: Date.now(), title: `Review: +${r.penaltyS} s at ${r.circuit}`, by: "Race control", against: "you", status: "pending" });
    for (const p of s.plays) {
      const chance = Math.max(0, p.risk - (s.reputation - 50) / 250);
      if (seeded(`${s.careerId}:${i}:${p.ref}`) < chance) {
        const rival = ctx.rivals[Math.floor(seeded(`${p.ref}:${i}`) * Math.max(1, ctx.rivals.length))]?.code ?? "a rival";
        next.hearings.unshift({ id: `h${Date.now().toString(36)}${p.ref}${i}`, at: Date.now(), title: `${rival} protests your ${p.ref} play at ${r.circuit}`, by: rival, against: "you", ref: p.ref, status: "pending" });
      }
    }
  }
  next.roundsSeen = raced.length;
  return next;
}

/** The stewards' ruling on a hearing: from the clause's risk, who brought it and the team's standing with them */
export function rule(h: Hearing, s: PaddockSave): Pick<Hearing, "verdict" | "fineK" | "repDelta"> {
  const clause = h.ref ? rulebook().find((c) => c.ref === h.ref) : undefined;
  const roll = seeded(h.id);
  const trust = (s.reputation - 50) / 100;
  if (h.by === "you") {
    // your protest against a rival using a grey area: it is legal as written, so it rarely sticks
    const p = 0.25 + (clause?.loophole?.protestRisk ?? 0.2) + trust * 0.4;
    return roll < p ? { verdict: "upheld", fineK: 0, repDelta: 3 } : { verdict: "dismissed", fineK: 25, repDelta: -4 };
  }
  if (h.by === "Race control") return roll < 0.5 + trust ? { verdict: "warning", fineK: 0, repDelta: -1 } : { verdict: "upheld", fineK: 50, repDelta: -3 };
  const p = 0.35 - trust * 0.5;
  return roll < p ? { verdict: "upheld", fineK: 120, repDelta: -8 } : roll < p + 0.25 ? { verdict: "warning", fineK: 20, repDelta: -2 } : { verdict: "dismissed", fineK: 0, repDelta: 2 };
}

function seeded(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return ((h >>> 0) % 10000) / 10000;
}

export const fmtK = (k: number) => (Math.abs(k) >= 1000 ? `€${(k / 1000).toFixed(2)}M` : `€${Math.round(k)}k`);
