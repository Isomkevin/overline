/**
 * The Paddock's rulebook: Overline's sporting regulations, read from the game's own code, so every number the
 * Loophole Specialist quotes is the number race control actually judges by. Change a constant in the simulator and
 * the rulebook (and the loopholes found in it) change with it.
 *
 * Each clause carries what it says, where it lives in the source, and the grey area in it: what a team could do that
 * the rule, as written, does not punish, with how likely a rival is to protest it.
 */
import { FOUR_STRIKE_POINTS_ALLOWED, WEIGHTED_POINTS_ALLOWED, requiresTwoDryCompounds, twoDryCompoundRuleSatisfied } from "@/lib/sim/race-rules";
import { IMMEDIATE_GAIN_S, IMMEDIATE_SHORTCUT_M, LADDER_PENALTIES_S, PASS_MONITOR_S, POSITION_GIVE_BACK_S, weightedCutPoints } from "@/lib/sim/track-limits";
import { SPEEDING_MARGIN_KMH, SPEEDING_S, repairS } from "@/lib/sim/pit/pit-stop";
import { PIT_LIMIT_KMH_DEFAULT } from "@/lib/sim/pit/pit-lane";
import { BIG_JUMP_M, BIG_JUMP_START_PENALTY_S, JUMP_DISTANCE_M, JUMP_START_PENALTY_S } from "@/lib/sim/race-start";

export interface Clause {
  /** Short reference, e.g. "PIT-1" */
  ref: string;
  title: string;
  /** What the rule says, with its real numbers */
  text: string;
  /** Where race control's code for it lives */
  source: string;
  /** The grey area, when there is one */
  loophole?: { play: string; edge: string; protestRisk: number };
}

/** The biggest time an excursion can gain and still score nothing on the weighted ladder (lifting, under 1.5 m cut) */
function freeCutGainS(): number {
  let lo = 0;
  let hi = 2;
  for (let i = 0; i < 30; i++) {
    const mid = (lo + hi) / 2;
    const pts = weightedCutPoints({ gainS: mid, shortcutM: 1.4, offThrottleAvg: 0, brakingZone: false, speedGainMs: 0, curvatureRad: 0, wallRiding: false, wallContactS: 0 });
    if (pts === 0) lo = mid;
    else hi = mid;
  }
  return Math.floor(lo * 100) / 100;
}

export function rulebook(): Clause[] {
  const free = freeCutGainS();
  const fourLadder = `${FOUR_STRIKE_POINTS_ALLOWED - 1} strikes: black-and-white flag. ${FOUR_STRIKE_POINTS_ALLOWED}: +${LADDER_PENALTIES_S[0]} s. ${FOUR_STRIKE_POINTS_ALLOWED * 2}: +${LADDER_PENALTIES_S[1]} s. ${FOUR_STRIKE_POINTS_ALLOWED * 3}: disqualified`;
  return [
    {
      ref: "PIT-1",
      title: "Pit lane speed",
      text: `The pit lane limit is ${PIT_LIMIT_KMH_DEFAULT} km/h unless the circuit sets its own. A breach is called only when a car is more than ${SPEEDING_MARGIN_KMH} km/h over for ${SPEEDING_S} s; the penalty is +5 s.`,
      source: "src/lib/sim/pit/pit-stop.ts",
      loophole: {
        play: `Run the lane at ${PIT_LIMIT_KMH_DEFAULT + SPEEDING_MARGIN_KMH - 0.2} km/h, or spike above the margin for under ${SPEEDING_S} s at the lane exit`,
        edge: `About 0.3 s a stop on a 300 m lane`,
        protestRisk: 0.15,
      },
    },
    {
      ref: "START-1",
      title: "Jump start",
      text: `A car that moves ${JUMP_DISTANCE_M} m or more off its grid spot before the lights go out takes +${JUMP_START_PENALTY_S} s; more than ${BIG_JUMP_M} m, or past a car that started ahead, +${BIG_JUMP_START_PENALTY_S} s.`,
      source: "src/lib/sim/race-start.ts",
      loophole: { play: `Creep up to ${(JUMP_DISTANCE_M - 0.05).toFixed(2)} m on the clutch before the lights go out`, edge: "A rolling launch: a tenth or two to the first corner", protestRisk: 0.3 },
    },
    {
      ref: "TL-1",
      title: "Track limits, open-wheel ladder",
      text: `Each excursion is a strike, one point each. ${fourLadder}. A position gained off the track is watched for ${PASS_MONITOR_S} s, then must be handed back within ${POSITION_GIVE_BACK_S} s or it is +5 s.`,
      source: "src/lib/sim/track-limits.ts, src/lib/sim/race-rules.ts",
      loophole: { play: `Spend ${FOUR_STRIKE_POINTS_ALLOWED - 2} strikes on purpose at the corner where running wide pays most, and keep one in hand`, edge: "Two exits taken flat, without the flag", protestRisk: 0.1 },
    },
    {
      ref: "TL-2",
      title: "Track limits, weighted ladder",
      text: `Excursions score weighted points in quarters: the time gained, the distance cut past the first 1.5 m, halved for lifting off. Under 0.15 points scores nothing. ${WEIGHTED_POINTS_ALLOWED} points to the first penalty; a single cut over ${IMMEDIATE_SHORTCUT_M} m or ${IMMEDIATE_GAIN_S} s gained is penalised at once.`,
      source: "src/lib/sim/track-limits.ts (weightedCutPoints)",
      loophole: { play: `Cut less than 1.5 m with a lift: race control's own formula scores any gain under ${free.toFixed(2)} s as zero, every lap`, edge: `Up to ${free.toFixed(2)} s a lap, free`, protestRisk: 0.35 },
    },
    {
      ref: "TYRE-1",
      title: "Two dry compounds",
      text: `In open-wheel races with at least one mandatory stop, a car must run two different dry compounds, or take +30 s. The rule is waived if the car runs intermediates or wets at any point, and does not apply when no stop is required.`,
      source: "src/lib/sim/race-rules.ts (requiresTwoDryCompounds, twoDryCompoundRuleSatisfied)",
      loophole: {
        play: requiresTwoDryCompounds(true, 0) === false && twoDryCompoundRuleSatisfied(["soft", "intermediate"])
          ? "On a damp opening lap, start on intermediates: the rule is waived for the whole race, and you can run one dry compound to the flag"
          : "Start on intermediates when it is damp",
        edge: "A one-stop on your best compound while rivals must use two",
        protestRisk: 0.25,
      },
    },
    {
      ref: "PIT-2",
      title: "Mandatory stops",
      text: "A car that misses a mandatory stop takes +30 s for each one missed at the flag.",
      source: "src/lib/drive-session.ts (pit_stop_missed)",
      loophole: { play: "Where the pit lane costs more than 30 s with the stop, skipping the stop is quicker than making it", edge: "Rare: long pit lanes, slow crews", protestRisk: 0.05 },
    },
    {
      ref: "PIT-3",
      title: "Repairs",
      text: `The crew repairs damage of 3% or more at a stop: 1.5 s plus 9 s per unit of damage, at most 14 s (e.g. ${repairS(0.2, 0)} s for 20% damage).`,
      source: "src/lib/sim/pit/pit-stop.ts (repairS)",
    },
  ];
}
