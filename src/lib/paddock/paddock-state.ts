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
import { paddockGridOf } from "./tech/store";
import { parsePlan } from "./race-plan";
import { t } from "@/i18n/runtime";

/** A series as the career screen names it ("GT3 Europe"), not its id made readable ("Gt 3 (Europe)") */
function seriesLabel(family: string, region?: string): string {
  const name = (key: string, fallback: string) => {
    try {
      const v = t(key as Parameters<typeof t>[0]);
      return v && v !== key ? v : fallback;
    } catch {
      return fallback;
    }
  };
  const base = name(`menu.career.series.${family}`, humanize(family));
  return region ? `${base} ${name(`menu.career.region.${region}`, humanize(region))}` : base;
}

export type StaffId = "td" | "strategist" | "loophole" | "stewards";

export const STAFF: Record<StaffId, { name: string; role: string; initials: string; colour: string; brief: string }> = {
  td: { name: "Ines Varga", role: "Technical Director", initials: "IV", colour: "#00e5ff", brief: "Where the car is slow, and what to build with the money" },
  strategist: { name: "Tomás Reyes", role: "Race Strategist", initials: "TR", colour: "#ccff00", brief: "The plan for the next round: stints, stops, tyres" },
  loophole: { name: "Odile Marchetti", role: "Regulations & Grey Areas", initials: "OM", colour: "#ffb300", brief: "What the rulebook allows that rivals haven't noticed" },
  stewards: { name: "The Stewards", role: "Race control panel", initials: "⚖", colour: "#ff2a3c", brief: "Protests, penalties and hearings" },
};

export interface PaddockContext {
  demo: boolean;
  careerId: string;
  team: string;
  series: string;
  car: string;
  season: { round: number; of: number; attempt: number };
  championship: { position: number; of: number; points: number; leaderPoints: number; promotionTop: number };
  /** `pitLane`: the circuit has one (Overline's generated circuits don't: no pit plays or stop plans there) */
  nextRound?: { trackId: string; circuit: string; laps: number; stopsRequired: number; lengthKm: number; openWheel: boolean; pitLane: boolean };
  lastRound?: { circuit: string; position: number; grid: number; points: number; penaltyS: number; lapsLed: number; fastestLap: boolean; dnf: boolean };
  rounds: { circuit: string; position: number | null; penaltyS: number; dnf?: boolean }[];
  rivals: { code: string; name: string; points: number; position: number; pace: number; aggression: number }[];
  driver: { weakness: string; weakBand?: "slow" | "medium" | "fast"; corners?: Record<string, number>; consistency?: number; trials: number; trialsBeaten: number; nemesis?: string };
  /** The career's grid for the technical world (tech/store.ts); absent in the demo */
  grid?: import("./tech/store").GridInfo;
  /** Each rival's name by id, for the constructors' driver lists */
  rivalNames?: Record<string, string>;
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
      openWheel: series.family === "grandPrix" || series.family === "overlineFormula" || series.family === "overlineGrandPrix",
      // The track generator writes no pit lane (trackgen/generate.ts)
      pitLane: !info.generated,
    };
  }
  return {
    demo: false,
    grid: paddockGridOf(run) ?? undefined,
    rivalNames: Object.fromEntries(run.rivals.map((r) => [r.id, `${r.first} ${r.last}`])),
    careerId: run.id,
    team: "Overline Racing",
    series: series ? seriesLabel(series.family, series.region) : season.seriesId,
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
    rounds: season.rounds.map((r, i) => ({ circuit: getTrackInfo(circuits[i]).name, position: r?.position ?? null, penaltyS: r?.penaltyS ?? 0, dnf: r?.dnf || undefined })),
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
    nextRound: { trackId: next.id, circuit: next.name, laps: 14, stopsRequired: 1, lengthKm: Math.round(next.lengthM / 100) / 10, openWheel: false, pitLane: !next.generated },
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
  /** The race plans adopted, newest first; `plan` is the plan as the race runs it (race-plan.ts) */
  plans: { trackId: string; circuit: string; text: string; at: number; plan?: import("./race-plan").RacePlan }[];
  hearings: Hearing[];
  memos: Partial<Record<StaffId, { at: number; program: string; decided?: string }>>;
  roundsSeen: number;
  /** Engineer mode: in career rounds the AI driver has the car and the player runs the pit wall */
  engineerMode?: boolean;
  /** Per career round (by its index): the plays watched for on track and the ones the car used (play-watch.ts) */
  raceLog?: Record<string, { watched: string[]; used: { ref: string; evidence: string }[] }>;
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
    // The race writes its rounds' log straight to storage (paddock-race.ts): an open Paddock's older copy keeps it
    const stored = all[s.careerId];
    all[s.careerId] = stored?.raceLog ? { ...s, raceLog: { ...stored.raceLog, ...(s.raceLog ?? {}) } } : s;
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {}
}

export { updatePaddockSave } from "./paddock-save-io";

export function resetPaddock(careerId: string): void {
  try {
    const raw = localStorage.getItem(KEY);
    const all = raw ? (JSON.parse(raw) as Record<string, PaddockSave>) : {};
    delete all[careerId];
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {}
}

/** The plan adopted for a circuit, for the race briefing; null when none. The active career's own plans only (the
 * demo season's when no career is under way): another career's plan for the same circuit isn't this team's */
export function paddockPlanFor(trackId: string, careerId?: string | null): string | null {
  try {
    const raw = localStorage.getItem(KEY);
    const all = raw ? (JSON.parse(raw) as Record<string, PaddockSave>) : {};
    let id = careerId;
    if (id === undefined) {
      const career = loadCareerSave();
      const run = career.runs.find((r) => r.id === career.activeId && r.season);
      id = run ? run.id : "demo";
    }
    if (!id) return null;
    const plans = (all[id]?.plans ?? []).filter((p) => p.trackId === trackId);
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
      next.plans.unshift({ trackId: ctx.nextRound.trackId, circuit: ctx.nextRound.circuit, text: d.title, at: Date.now(), plan: parsePlan(d.title, ctx.nextRound.laps) ?? undefined });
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
  const raced = ctx.rounds.map((r, round) => ({ ...r, round })).filter((r) => r.position !== null);
  if (raced.length <= s.roundsSeen) return s;
  const next: PaddockSave = { ...s, hearings: [...s.hearings], ledger: [...s.ledger] };
  for (let i = s.roundsSeen; i < raced.length; i++) {
    const r = raced[i];
    const prize = r.position !== null && !r.dnf ? prizeK(r.position) : 0;
    if (prize) next.ledger.unshift({ at: Date.now(), who: "you", text: `Prize money, ${r.circuit}: P${r.position}`, amountK: prize });
    next.budgetK += prize;
    if (r.penaltyS > 0)
      next.hearings.unshift({ id: `h${Date.now().toString(36)}${i}`, at: Date.now(), title: `Review: +${r.penaltyS} s at ${r.circuit}`, by: "Race control", against: "you", status: "pending" });
    // A play is protested only if the car used it, as watched on track; a round raced before the watch (or outside the
    // game's career drive) falls back to the play's own risk
    const log = s.raceLog?.[String(r.round)];
    for (const p of s.plays) {
      const use = log?.used.find((u) => u.ref === p.ref);
      if (log && (!log.watched.includes(p.ref) || !use)) {
        if (log.watched.includes(p.ref)) next.ledger.unshift({ at: Date.now(), who: "you", text: `${p.ref} not used at ${r.circuit}: nothing to protest` });
        continue;
      }
      // Evidence on the table makes a protest likelier than the risk on paper
      const chance = Math.max(0, Math.min(0.9, p.risk * (use ? 1.5 : 1)) - (s.reputation - 50) / 250);
      if (seeded(`${s.careerId}:${r.round}:${p.ref}`) < chance) {
        const rival = ctx.rivals[Math.floor(seeded(`${p.ref}:${r.round}`) * Math.max(1, ctx.rivals.length))]?.code ?? "a rival";
        next.hearings.unshift({
          id: `h${Date.now().toString(36)}${p.ref}${i}`,
          at: Date.now(),
          title: `${rival} protests your ${p.ref} play at ${r.circuit}${use ? `: ${use.evidence}` : ""}`,
          by: rival,
          against: "you",
          ref: p.ref,
          status: "pending",
        });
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

/** Prize money for a finishing place (€k) */
export const prizeK = (position: number) => Math.max(0, 200 - (position - 1) * 25);

export const fmtK = (k: number) => (Math.abs(k) >= 1000 ? `€${(k / 1000).toFixed(2)}M` : `€${Math.round(k)}k`);
