/**
 * A pit stop as an explicit state machine, one per car: the same states and the same rules for the player's car and the
 * AI field's, so a stop can be followed (the HUD, the crew's figures, the pit cameras) and checked (verify-pit-stop.ts)
 * step by step.
 *
 *   racing ─call→ called ─turn-off→ entry ─limit line→ lane ─box run→ boxing ─stopped→ service ─lollipop→ release
 *      ▲            │                                     │                                               │
 *      └─cancel─────┘                                     └───── (drive-through: no stop) ─────→ exit ◄───┘
 *      └──────────────────────────────── rejoined ◄──────────────────────────────────────────── exit
 *
 * A call can be cancelled only before the car turns off the road; once in the lane it goes through to the exit. A car
 * that takes the lane without stopping (a drive-through, or a driver who missed the box) goes from `lane` or `boxing`
 * straight to `exit`. A restart puts every car back to `racing` (`reset`). Anything else is an illegal move and throws,
 * so a broken stop fails loudly in a check instead of drawing nonsense.
 */

export type PitState = "racing" | "called" | "entry" | "lane" | "boxing" | "service" | "release" | "exit";

export const PIT_TRANSITIONS: Readonly<Record<PitState, readonly PitState[]>> = {
  racing: ["called", "entry"],
  called: ["racing", "entry"],
  entry: ["lane", "exit"],
  lane: ["boxing", "exit"],
  boxing: ["service", "lane", "exit"],
  service: ["release"],
  release: ["exit"],
  exit: ["racing"],
};

export class IllegalPitTransition extends Error {
  constructor(
    readonly from: PitState,
    readonly to: PitState
  ) {
    super(`pit stop: ${from} → ${to} is not a legal move`);
    this.name = "IllegalPitTransition";
  }
}

export interface PitStep {
  state: PitState;
  /** Race time it was entered at (s) */
  atS: number;
  note?: string;
}

/** The states from `from` to `to` by legal moves, both ends included; null when there is no way */
export function shortestPath(from: PitState, to: PitState): PitState[] | null {
  const prev = new Map<PitState, PitState | null>([[from, null]]);
  const queue: PitState[] = [from];
  while (queue.length) {
    const s = queue.shift()!;
    if (s === to) {
      const out: PitState[] = [];
      for (let c: PitState | null = s; c; c = prev.get(c) ?? null) out.unshift(c);
      return out;
    }
    for (const n of PIT_TRANSITIONS[s]) if (!prev.has(n)) (prev.set(n, s), queue.push(n));
  }
  return null;
}

export class PitMachine {
  private current: PitState = "racing";
  private readonly log: PitStep[] = [{ state: "racing", atS: 0 }];
  /** Stops made: services finished */
  stops = 0;

  get state(): PitState {
    return this.current;
  }

  /** Every state entered since the last reset, oldest first (the last 64) */
  get history(): readonly PitStep[] {
    return this.log;
  }

  can(to: PitState): boolean {
    return PIT_TRANSITIONS[this.current].includes(to);
  }

  /** Into `to`; throws `IllegalPitTransition` if the rules do not allow it. A move to the state it is in does nothing */
  to(to: PitState, atS: number, note?: string): void {
    if (to === this.current) return;
    if (!this.can(to)) throw new IllegalPitTransition(this.current, to);
    if (this.current === "service" && to === "release") this.stops++;
    this.current = to;
    this.log.push(note ? { state: to, atS, note } : { state: to, atS });
    if (this.log.length > 64) this.log.splice(0, this.log.length - 64);
  }

  /** Into `to` through the states that must come between, in order (a frame that covered several of them) */
  walk(path: readonly PitState[], atS: number): void {
    for (const s of path) this.to(s, atS);
  }

  /**
   * Into `target` by the shortest legal path from where it is (a driver's own stop, watched frame by frame, may cover
   * several states in one frame or skip the box). With no legal path the stop is over and it starts again from `racing`
   */
  advanceTo(target: PitState, atS: number): void {
    if (target === this.current) return;
    const path = shortestPath(this.current, target) ?? (target === "racing" ? null : shortestPath("racing", target));
    if (!path) {
      this.log.push({ state: "racing", atS, note: "stop abandoned" });
      this.current = "racing";
      return;
    }
    if (path[0] !== this.current) {
      this.log.push({ state: "racing", atS, note: "stop abandoned" });
      this.current = "racing";
    }
    this.walk(path.slice(1), atS);
  }

  /** A restart: back on the road, the stop forgotten (the stops made are kept unless `clearStops`) */
  reset(clearStops = false): void {
    this.current = "racing";
    this.log.length = 0;
    this.log.push({ state: "racing", atS: 0 });
    if (clearStops) this.stops = 0;
  }
}
