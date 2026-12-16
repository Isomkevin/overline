/**
 * Watches a career round for the grey-area plays the team adopted in the Paddock (rulebook.ts), from the car's own
 * telemetry: a play counts as used only when the car on track actually did it. A rival can then only protest a play that
 * was used, and with the evidence in hand (paddock-state.ts `catchUp`).
 *
 * - START-1: crept forward on the grid while held, short of a jump start (at least 0.15 m, under `JUMP_DISTANCE_M`)
 * - PIT-1: ran the pit lane over the limit without a speeding call by the lane exit
 * - TL-1: took track-limit strikes on the strike ladder and finished without a track-limits penalty
 * - TL-2: gained time through an excursion on the weighted ladder that scored no points
 * - TYRE-1: ran intermediates or wets in a race that requires stops, and one dry compound at most
 * - PIT-2: took the flag with a mandatory stop missed
 */
import type { CarTelemetry } from "@/types/f1";
import { JUMP_DISTANCE_M } from "@/lib/sim/race-start";

export interface PlayUse {
  ref: string;
  /** What the car did, for the hearing */
  evidence: string;
}

const DRY = new Set(["supersoft", "soft", "medium", "hard"]);
/** Creep below this is the car settling on its springs, not a play */
const MIN_CREEP_M = 0.15;

export class PlayWatch {
  private readonly watching: Set<string>;
  private readonly found = new Map<string, string>();
  private laneSpeeding: number | null = null;
  private laneOverBy = 0;
  private excursion: { points: number; gainS: number } | null = null;
  private finished = false;

  constructor(refs: readonly string[]) {
    this.watching = new Set(refs);
  }

  get refs(): readonly string[] {
    return [...this.watching];
  }

  private mark(ref: string, evidence: string) {
    if (this.watching.has(ref) && !this.found.has(ref)) this.found.set(ref, evidence);
  }

  /** The start's creep (m), read once the lights are out, and whether it was a jump start */
  start(creepM: number, jumped: boolean) {
    if (!jumped && creepM >= MIN_CREEP_M && creepM < JUMP_DISTANCE_M) this.mark("START-1", `Crept ${creepM.toFixed(2)} m on the grid before the lights went out`);
  }

  /** One frame of the race */
  update(t: CarTelemetry) {
    const race = t.race;
    if (!race || race.phase === "lights") return;
    const pit = t.pit;
    // PIT-1: over the limit in the lane, and the lane left without a speeding call
    if (pit) {
      const inLane = pit.phase === "lane" || pit.phase === "box" || pit.phase === "servicing" || pit.phase === "released";
      if (inLane) {
        this.laneSpeeding ??= pit.speedingCount;
        if (pit.phase !== "servicing") this.laneOverBy = Math.max(this.laneOverBy, t.speedKmh - pit.limitKmh);
      } else if (this.laneSpeeding !== null) {
        if (this.laneOverBy > 0.5 && pit.speedingCount === this.laneSpeeding) this.mark("PIT-1", `Ran the pit lane ${this.laneOverBy.toFixed(1)} km/h over the limit, no call`);
        this.laneSpeeding = null;
        this.laneOverBy = 0;
      }
    }
    // TL-2: an excursion on the weighted ladder that gained time and scored nothing
    const tl = t.trackLimits;
    const ladder = tl?.ladder;
    if (tl && ladder?.scoring === "weighted_pts") {
      if (tl.pending) {
        const g = tl.pending.gainS ?? 0;
        if (!this.excursion) this.excursion = { points: ladder.points, gainS: g };
        else this.excursion.gainS = Math.max(this.excursion.gainS, g);
      } else if (this.excursion) {
        if (this.excursion.gainS > 0.01 && ladder.points <= this.excursion.points) this.mark("TL-2", `Gained ${this.excursion.gainS.toFixed(2)} s off the track, scored no points`);
        this.excursion = null;
      }
    }
    if (race.phase === "finished" && !this.finished) {
      this.finished = true;
      if (ladder?.scoring === "four_strike" && tl && tl.totalStrikes > 0 && tl.penaltyS === 0)
        this.mark("TL-1", `${tl.totalStrikes} track-limit strike${tl.totalStrikes === 1 ? "" : "s"} taken, no penalty`);
      if (pit && pit.stopsRequired > 0) {
        const used = pit.compoundsUsed ?? [];
        const wet = used.some((c) => !DRY.has(c));
        const dry = new Set(used.filter((c) => DRY.has(c)));
        if (wet && dry.size <= 1) this.mark("TYRE-1", `Ran ${used.join(", ")}: the two-compound rule waived`);
        if (pit.stopsMade < pit.stopsRequired) this.mark("PIT-2", `${pit.stopsRequired - pit.stopsMade} mandatory stop${pit.stopsRequired - pit.stopsMade === 1 ? "" : "s"} skipped`);
      }
    }
  }

  /** A play stood down at the pit wall: watched no more (what the car already did stays on the record) */
  standDown(ref: string): boolean {
    const used = this.found.has(ref);
    this.watching.delete(ref);
    return used;
  }

  /** Whether the car has already done this play in the race */
  hasUsed(ref: string): boolean {
    return this.found.has(ref);
  }

  get used(): PlayUse[] {
    return [...this.found].map(([ref, evidence]) => ({ ref, evidence }));
  }
}
