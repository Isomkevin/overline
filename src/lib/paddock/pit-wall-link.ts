/**
 * The Paddock's decisions taken at the pit wall, during a career round. The race reads the team's plan, money, crew and
 * plays from the Paddock (paddock-race.ts `paddockBrief`); these write the pit wall's decisions back, so the Paddock
 * finds them as if they had been taken there:
 *
 * - the race plan changed (the next stop moved, its tyres changed): the plan the Paddock keeps for that circuit, marked
 *   as changed at the pit wall and on which lap;
 * - money spent from the one account (a new front wing at a stop): a line in the Paddock's ledger, the budget down;
 * - a grey-area play stood down for the race: a ledger note, and the race stops watching for it.
 *
 * All local, like the rest of the Paddock's save. Outside a career round (no career id) they change nothing.
 */
import { updatePaddockSave } from "./paddock-save-io";
import type { RacePlan } from "./race-plan";

/** The plan the pit wall changed, kept as the circuit's plan */
export function pitWallPlan(careerId: string | null | undefined, trackId: string, circuit: string, plan: RacePlan): boolean {
  if (!careerId) return false;
  return !!updatePaddockSave(careerId, (s) => {
    s.plans = s.plans.filter((p) => p.trackId !== trackId);
    s.plans.unshift({ trackId, circuit, text: plan.title, at: Date.now(), plan });
    s.ledger.unshift({ at: Date.now(), who: "strategist", text: `Plan changed at the pit wall${plan.changedOnLap ? `, lap ${plan.changedOnLap}` : ""}: ${plan.title}` });
    return s;
  });
}

/** Money spent at the pit wall from the one account: false (and nothing spent) when the budget can't cover it */
export function pitWallSpend(careerId: string | null | undefined, costK: number, text: string): { ok: boolean; budgetK: number | null } {
  if (!careerId) return { ok: true, budgetK: null };
  let ok = false;
  const s = updatePaddockSave(careerId, (save) => {
    if (save.budgetK < costK) return null;
    ok = true;
    save.budgetK -= costK;
    save.ledger.unshift({ at: Date.now(), who: "td", text, amountK: -costK });
    return save;
  });
  return { ok, budgetK: s?.budgetK ?? null };
}

/** A grey-area play stood down for the rest of the race */
export function pitWallStandDown(careerId: string | null | undefined, ref: string, title: string, used: boolean): void {
  if (!careerId) return;
  updatePaddockSave(careerId, (s) => {
    s.ledger.unshift({ at: Date.now(), who: "loophole", text: `${ref} (${title}) stood down at the pit wall${used ? ", after it had been used: a rival can still protest it" : ": nothing on track to protest"}` });
    return s;
  });
}

/** The team's budget as the one account has it now, or null outside a career */
export function paddockBudgetNow(careerId: string | null | undefined): number | null {
  if (!careerId) return null;
  let b: number | null = null;
  updatePaddockSave(careerId, (s) => {
    b = s.budgetK;
    return null;
  });
  return b;
}

/** A new front wing's price at the pit wall (€k) */
export const WING_COST_K = 120;
