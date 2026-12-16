/**
 * The Paddock and the car on track, in sync: what the team principal decided reaches the next career round, and what
 * happened in that round comes back to the Paddock.
 *
 * Into the race (career rounds only, the active career's own save):
 * - Development is in the car's physics (performance-spec.ts): each level of aero, mechanical grip and power above
 *   the base is downforce, grip or engine torque on the player's car (`devSpec`), and the Factory's parts and every
 *   rival constructor's car come from the technical world (tech/world.ts), each AI driver's car built to its own
 *   team's spec. The field's skill is the career's, untouched: the gap on track is the gap the engineering made.
 *   Reliability 3 and up makes the car stand contact better: one step less damage.
 * - The race plan adopted for the circuit, the grey-area plays in use and the hearings still pending: read out in the
 *   pit wall's briefing.
 *
 * Back from the race: the round's result is the career's (`catchUp` turns it into prize money, a hearing for a penalty
 * and rivals' protests against plays that were in use for that round); the debrief says what the Paddock will see.
 */
import type { DamageLevel } from "@/lib/sim/car-damage";
import { loadCareerSave } from "@/lib/career/career-state";
import { combineSpecs, NEUTRAL_SPEC, type CarPerformanceSpec } from "@/lib/sim/performance-spec";
import { crewsForRound, loadTech, specsForRound, type GridInfo } from "./tech/store";
import { bookNow } from "./tech/world";
import { compliance } from "./tech/scrutineering";
import { partById } from "./tech/parts";
import { fmtK, prizeK, type PaddockSave } from "./paddock-state";
import type { PlayUse } from "./play-watch";

export { prizeK };

const KEY = "overline.paddock";
export const DEV_AREAS = ["aero", "mechanical", "power", "reliability"] as const;
export type DevArea = (typeof DEV_AREAS)[number];

/** What one development level above the base puts on the car (performance-spec.ts multipliers) */
export const DEV_LEVEL_EFFECT: Record<Exclude<DevArea, "reliability">, Partial<CarPerformanceSpec>> = {
  aero: { frontDownforceMult: 1.015, rearDownforceMult: 1.015 },
  mechanical: { gripMult: 1.005 },
  power: { powerMult: 1.01 },
};

export interface PaddockBrief {
  careerId: string;
  plan: string | null;
  dev: Record<DevArea, number>;
  /** Damage steps the car's reliability takes off (0-2) */
  damageSteps: number;
  plays: { ref: string; title: string; risk: number }[];
  pendingHearings: number;
  budgetK: number;
  /** The player's car: the development levels and the Factory's fitted parts, in the physics */
  playerSpec: CarPerformanceSpec;
  /** Each rival's car by the rival's id (its constructor's spec); the race turns ids into codes (`specs`) */
  specsById: Record<string, CarPerformanceSpec>;
  /** The same by the code each rival races under, set by the career round that knows the codes */
  specs?: Record<string, CarPerformanceSpec>;
  /** The pit crews (sim/pit/pit-crew.ts): the player's team's, each rival's by id, and by race code once the round knows them */
  playerCrew?: import("@/lib/sim/pit/pit-crew").CrewAttributes;
  crewsById?: Record<string, import("@/lib/sim/pit/pit-crew").CrewAttributes>;
  crews?: Record<string, import("@/lib/sim/pit/pit-crew").CrewAttributes>;
  /** The Factory's parts on the car, and the grey areas among them, for the briefing */
  parts: { name: string; grey: boolean }[];
  /** Engineer mode: the AI driver has the car from the lights; the player watches and calls the pit wall */
  engineerMode: boolean;
  /** The player's team as the Paddock has it: its name, colour and number, for the crew's kit and the race's garage */
  team?: { name: string; colour: string; number: string };
  /** The plan as the race runs it, when the Paddock kept one (else the race reads `plan`'s text for its laps) */
  racePlan?: import("./race-plan").RacePlan;
  /** The pit crew as the Paddock keeps it: its level and drill (0-1 of the most it can carry) */
  crewInfo?: { level: number; drill: number };
  /** The circuit as the Paddock names it */
  trackId?: string;
}

/** The active career's id, or null (no career: the race isn't a career round) */
export function activeCareerId(): string | null {
  try {
    const save = loadCareerSave();
    const run = save.runs.find((r) => r.id === save.activeId) ?? save.runs.find((r) => r.status === "active") ?? null;
    return run?.season ? run.id : null;
  } catch {
    return null;
  }
}

function readSave(careerId: string): PaddockSave | null {
  try {
    const raw = localStorage.getItem(KEY);
    const all = raw ? (JSON.parse(raw) as Record<string, PaddockSave>) : {};
    const s = all[careerId];
    return s?.v === 1 ? s : null;
  } catch {
    return null;
  }
}

const levelsAbove = (dev: Record<DevArea, number>, k: DevArea) => Math.max(0, Math.min(5, Math.round(dev[k] ?? 1)) - 1);

/** The development levels as the car's spec: each level above the base, its area's effect again */
export function devSpec(dev: Record<DevArea, number>): CarPerformanceSpec {
  let spec: CarPerformanceSpec = { ...NEUTRAL_SPEC };
  for (const area of ["aero", "mechanical", "power"] as const) {
    for (let i = 0; i < levelsAbove(dev, area); i++) spec = combineSpecs(spec, DEV_LEVEL_EFFECT[area]);
  }
  return spec;
}

/** What car development is worth on track: the spec on the car and the damage steps reliability takes off */
export function devEffect(dev: Record<DevArea, number>): { spec: CarPerformanceSpec; damageSteps: number } {
  return {
    spec: devSpec(dev),
    damageSteps: (dev.reliability ?? 1) >= 5 ? 2 : (dev.reliability ?? 1) >= 3 ? 1 : 0,
  };
}

const pct = (m: number) => `${m >= 1 ? "+" : "−"}${(Math.abs(m - 1) * 100).toFixed(1)}%`;

/** A line for the Paddock and the briefing: what the upgrades do in the race */
export function devEffectLine(dev: Record<DevArea, number>): string {
  const { spec, damageSteps } = devEffect(dev);
  const parts: string[] = [];
  if (spec.frontDownforceMult !== 1) parts.push(`downforce ${pct(spec.frontDownforceMult)}`);
  if (spec.gripMult !== 1) parts.push(`mechanical grip ${pct(spec.gripMult)}`);
  if (spec.powerMult !== 1) parts.push(`engine power ${pct(spec.powerMult)}`);
  if (damageSteps) parts.push(`${damageSteps === 2 ? "contact does far less damage" : "contact does less damage"}`);
  return parts.length ? `Upgrades on the car: ${parts.join("; ")}.` : "No upgrades yet: the car is as the series built it.";
}

/**
 * The Paddock's part in the coming career round on `trackId`, or null when there's nothing for it. With the career's
 * grid (`grid`) the technical world's cars come too: the Factory's parts on the player's car, each rival's
 * constructor's on theirs; without it, only the development levels
 */
export function paddockBrief(trackId: string, careerId = activeCareerId(), grid?: GridInfo): PaddockBrief | null {
  if (!careerId) return null;
  const s = readSave(careerId);
  const world = grid ? loadTech(grid) : null;
  if (!s && !world) return null;
  const dev = s?.dev ?? { aero: 1, mechanical: 1, power: 1, reliability: 1 };
  const plan = s?.plans.find((p) => p.trackId === trackId)?.text ?? null;
  const { spec, damageSteps } = devEffect(dev);
  const tech = world ? specsForRound(world) : null;
  const crews = world ? crewsForRound(world) : null;
  const me = world?.teams.find((t) => t.player);
  const book = world ? bookNow(world) : null;
  return {
    careerId,
    plan,
    dev: { ...dev },
    damageSteps,
    plays: (s?.plays ?? []).map((p) => ({ ref: p.ref, title: p.title, risk: p.risk })),
    pendingHearings: (s?.hearings.filter((h) => h.status === "pending").length ?? 0) + (world?.hearings.filter((h) => h.status === "pending" && h.team === "player").length ?? 0),
    budgetK: s?.budgetK ?? 0,
    playerSpec: tech ? combineSpecs(tech.playerSpec, spec) : spec,
    specsById: tech?.specsById ?? {},
    playerCrew: crews?.playerCrew,
    crewsById: crews?.crewsById,
    parts: (me?.fitted ?? []).map((id) => partById(id)).filter((p) => !!p).map((p) => ({ name: p!.name, grey: compliance(book!, p!).status === "grey" })),
    engineerMode: s?.engineerMode === true,
    team: me ? { name: me.name, colour: me.colour, number: "01" } : undefined,
    racePlan: s?.plans.find((p) => p.trackId === trackId)?.plan,
    crewInfo: me ? { level: me.staff.pitcrew, drill: (me.drill ?? 0) / 0.25 } : undefined,
    trackId,
  };
}

const DAMAGE_ORDER: DamageLevel[] = ["off", "reduced", "full"];

/** A career round's damage with the car's reliability applied (the field's skill is the career's: speed is in the cars) */
export function withPaddock<T extends { aiSkill: number; damage: DamageLevel }>(plan: T, brief: PaddockBrief | null): T {
  if (!brief) return plan;
  const di = DAMAGE_ORDER.indexOf(plan.damage);
  return {
    ...plan,
    damage: di > 0 ? DAMAGE_ORDER[Math.max(0, di - brief.damageSteps)] : plan.damage,
  };
}

/** The briefing's lines from the Paddock (the plan has its own headline) */
export function briefingPaddockLines(b: PaddockBrief): string[] {
  const lines = [devEffectLine(b.dev)];
  if (b.engineerMode) lines.push("Engineer mode: the driver has the car from the lights. You run the pit wall; the autopilot key takes the wheel.");
  if (b.parts.length) {
    const grey = b.parts.filter((p) => p.grey);
    lines.push(`From the Factory: ${b.parts.map((p) => p.name).join(", ")}.${grey.length ? ` Scrutineering passed the ${grey.map((p) => p.name.toLowerCase()).join(" and ")}; the rivals' speed traps will be watching.` : ""}`);
  }
  if (b.plays.length) lines.push(`Plays on: ${b.plays.map((p) => p.ref).join(", ")}. Race control and the rivals will be watching.`);
  if (b.pendingHearings) lines.push(`${b.pendingHearings} hearing${b.pendingHearings === 1 ? "" : "s"} pending in the stewards' room.`);
  return lines;
}

/** The debrief's lines about what the Paddock will see from this round */
export function debriefPaddockLines(b: PaddockBrief, position: number, penaltyS: number, out: boolean, used: readonly PlayUse[]): string[] {
  const lines: string[] = [];
  const prize = out ? 0 : prizeK(position);
  lines.push(prize ? `${fmtK(prize)} prize money for P${position} goes to the team's budget.` : "No prize money this time.");
  if (penaltyS > 0) lines.push(`The stewards will review your +${penaltyS} s in the Paddock.`);
  if (b.plays.length) {
    const unused = b.plays.filter((p) => !used.some((u) => u.ref === p.ref)).map((p) => p.ref);
    if (used.length) lines.push(`Plays used: ${used.map((u) => `${u.ref} (${u.evidence})`).join("; ")}. Expect a protest.`);
    if (unused.length) lines.push(`Not used this race, so nothing to protest: ${unused.join(", ")}.`);
  }
  return lines;
}

/**
 * Keeps what the car did with the team's plays in a career round, for the Paddock's catch-up (a protest needs a play
 * that was used). Written straight to the Paddock's save, which the Paddock (another tab, or the next visit) reads
 */
export function recordPaddockRound(careerId: string, roundIndex: number, watched: readonly string[], used: readonly PlayUse[]): void {
  try {
    const raw = localStorage.getItem(KEY);
    const all = raw ? (JSON.parse(raw) as Record<string, PaddockSave>) : {};
    const s = all[careerId];
    if (s?.v !== 1) return;
    all[careerId] = { ...s, raceLog: { ...(s.raceLog ?? {}), [String(roundIndex)]: { watched: [...watched], used: used.map((u) => ({ ...u })) } } };
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {}
}
