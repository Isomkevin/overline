/**
 * The Paddock's save in storage, for changes made from outside the Paddock page (the race's pit wall, the technical
 * world's bookings): no other import, so the world's store and the race can use it without a cycle.
 */
import type { PaddockSave } from "./paddock-state";

export const PADDOCK_KEY = "overline.paddock";

/**
 * A change to a career's Paddock save made from outside the Paddock page (the race's pit wall): read, changed, written
 * back in one step. Returns the new save, or null when the career has none (nothing is written)
 */
export function updatePaddockSave(careerId: string, f: (s: PaddockSave) => PaddockSave | null): PaddockSave | null {
  try {
    const raw = localStorage.getItem(PADDOCK_KEY);
    const all = raw ? (JSON.parse(raw) as Record<string, PaddockSave>) : {};
    const s = all[careerId];
    if (s?.v !== 1) return null;
    const next = f(structuredClone(s));
    if (!next) return null;
    all[careerId] = next;
    localStorage.setItem(PADDOCK_KEY, JSON.stringify(all));
    return next;
  } catch {
    return null;
  }
}

