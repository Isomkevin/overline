/**
 * The Paddock and the car on track, in sync: what the team principal decided reaches the next career round, and what
 * happened in that round comes back to the Paddock.
 *
 * Into the race (career rounds only, the active career's own save):
 * - Development: each level of aero, mechanical grip and power above the base takes 2 skill points off the field's
 *   pace (about 0.15-0.2% of a lap each, `aiSkillModifiers`), so the gap to the rivals on track is the gap the
 *   Technical Director bought. Reliability 3 and up makes the car stand contact better: one step less damage.
 * - The race plan adopted for the circuit, the grey-area plays in use and the hearings still pending: read out in the
 *   pit wall's briefing.
 *
 * Back from the race: the round's result is the career's (`catchUp` turns it into prize money, a hearing for a penalty
 * and rivals' protests against plays that were in use for that round); the debrief says what the Paddock will see.
 */
import type { DamageLevel } from "@/lib/sim/car-damage";
import { loadCareerSave } from "@/lib/career/career-state";
import { fmtK, prizeK, type PaddockSave } from "./paddock-state";
import type { PlayUse } from "./play-watch";

export { prizeK };

const KEY = "overline.paddock";
export const DEV_AREAS = ["aero", "mechanical", "power", "reliability"] as const;
export type DevArea = (typeof DEV_AREAS)[number];

/** Skill points off the field per development level above the base (areas that make the car faster) */
export const SKILL_PER_LEVEL = 2;

export interface PaddockBrief {
  careerId: string;
  plan: string | null;
  dev: Record<DevArea, number>;
  /** Skill points taken off the field's pace */
  skillDelta: number;
  /** Damage steps the car's reliability takes off (0-2) */
  damageSteps: number;
  plays: { ref: string; title: string; risk: number }[];
  pendingHearings: number;
  budgetK: number;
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

/** What car development is worth on track */
export function devEffect(dev: Record<DevArea, number>): { skillDelta: number; damageSteps: number } {
  const above = (k: DevArea) => Math.max(0, Math.min(5, Math.round(dev[k] ?? 1)) - 1);
  return {
    skillDelta: -SKILL_PER_LEVEL * (above("aero") + above("mechanical") + above("power")),
    damageSteps: (dev.reliability ?? 1) >= 5 ? 2 : (dev.reliability ?? 1) >= 3 ? 1 : 0,
  };
}

/** A line for the Paddock and the briefing: what the upgrades do in the race */
export function devEffectLine(dev: Record<DevArea, number>): string {
  const { skillDelta, damageSteps } = devEffect(dev);
  const parts: string[] = [];
  if (skillDelta) parts.push(`the field ${Math.abs(skillDelta)} skill points slower against you (about ${(Math.abs(skillDelta) * 0.08).toFixed(1)}% a lap)`);
  if (damageSteps) parts.push(`${damageSteps === 2 ? "contact does far less damage" : "contact does less damage"}`);
  return parts.length ? `Upgrades on: ${parts.join("; ")}.` : "No upgrades yet: the car is as the series built it.";
}

/** The Paddock's part in the coming career round on `trackId`, or null when there's nothing for it */
export function paddockBrief(trackId: string, careerId = activeCareerId()): PaddockBrief | null {
  if (!careerId) return null;
  const s = readSave(careerId);
  if (!s) return null;
  const plan = s.plans.find((p) => p.trackId === trackId)?.text ?? null;
  const { skillDelta, damageSteps } = devEffect(s.dev);
  return {
    careerId,
    plan,
    dev: { ...s.dev },
    skillDelta,
    damageSteps,
    plays: s.plays.map((p) => ({ ref: p.ref, title: p.title, risk: p.risk })),
    pendingHearings: s.hearings.filter((h) => h.status === "pending").length,
    budgetK: s.budgetK,
  };
}

const DAMAGE_ORDER: DamageLevel[] = ["off", "reduced", "full"];

/** A career round's skill and damage with the Paddock's development applied */
export function withPaddock<T extends { aiSkill: number; damage: DamageLevel }>(plan: T, brief: PaddockBrief | null): T {
  if (!brief) return plan;
  const di = DAMAGE_ORDER.indexOf(plan.damage);
  return {
    ...plan,
    aiSkill: Math.max(0, Math.min(100, plan.aiSkill + brief.skillDelta)),
    damage: di > 0 ? DAMAGE_ORDER[Math.max(0, di - brief.damageSteps)] : plan.damage,
  };
}

/** The briefing's lines from the Paddock (the plan has its own headline) */
export function briefingPaddockLines(b: PaddockBrief): string[] {
  const lines = [devEffectLine(b.dev)];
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
