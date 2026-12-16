/**
 * The Paddock in the race: the team's plan run lap by lap, the team principal's decisions at the pit wall, and the team's
 * side of the pit wall's state. Narrow inputs (the race status, the pit telemetry, the brief) and narrow outputs (a
 * strategy patch, a line for the engineer), so the race session only wires it. Moved out of drive-session.ts.
 *
 * - The plan: the Paddock's stints (`brief.racePlan`), or its title read for this race's laps (race-plan.ts). A lap
 *   before a planned stop the engineer warns; on the lap, the car is called in with the planned tyres.
 * - Orders: move the next stop (`planStop`), a new front wing paid from the one account (`newWing`), a grey-area play
 *   stood down (`standDown`). Each is kept in the Paddock as it is taken (pit-wall-link.ts).
 * - A damaged nose (15 % or more): the team's panel comes up once, with the new wing on offer.
 */
import type { PitStrategyState, PitTelemetry, RaceStatus, TireCompound } from "@/types/f1";
import type { PitWallTeam } from "@/lib/ai/pit-wall/pit-wall";
import type { PaddockBrief } from "./paddock-race";
import { raceStops } from "./pit-log";
import { paddockBudgetNow, pitWallPlan, pitWallSpend, pitWallStandDown, WING_COST_K } from "./pit-wall-link";
import type { PlayWatch } from "./play-watch";
import { movePlannedStop, nextPlannedStop, parsePlan, type PlanCompound, type RacePlan } from "./race-plan";

export type PaddockOrder = { type: "planStop"; lap: number; compound: string } | { type: "newWing" } | { type: "standDown"; ref: string };

export interface PaddockRaceLinkDeps {
  brief: () => PaddockBrief | null | undefined;
  trackId: string;
  trackName: () => string;
  playWatch: () => PlayWatch | null;
  setStrategy: (patch: Partial<PitStrategyState>) => void;
  /** The engineer says it on the radio */
  say: (text: string) => void;
  /** The team's panel asked for on the pit wall, as if the driver asked */
  ask: (question: string) => void;
}

export class PaddockRaceLink {
  private plan: RacePlan | null = null;
  private read = false;
  private called = new Set<number>();
  private warned = new Set<number>();
  private wingAsked = false;

  constructor(private readonly d: PaddockRaceLinkDeps) {}

  /** A new run (a restart): the plan is read again, nothing called yet */
  reset(): void {
    this.plan = null;
    this.read = false;
    this.called.clear();
    this.warned.clear();
    this.wingAsked = false;
  }

  /** The plan as the race runs it (null outside a career round, or with no plan adopted) */
  racePlan(laps: number): RacePlan | null {
    if (this.plan || this.read || laps <= 0) return this.plan;
    const pb = this.d.brief();
    this.read = true;
    this.plan = pb?.racePlan ?? (pb?.plan ? parsePlan(pb.plan, laps) : null);
    return this.plan;
  }

  /** One frame: the plan's calls, and the front wing's panel */
  frame(race: RaceStatus | undefined, pit: PitTelemetry, pitEnabled: boolean): void {
    if (!pitEnabled || race?.phase !== "racing" || !race.totalLaps) return;
    const next = nextPlannedStop(this.racePlan(race.totalLaps), pit.stopsMade);
    if (next && !pit.strategy.boxRequested) {
      if (race.lap === next.lap - 1 && !this.warned.has(next.index)) {
        this.warned.add(next.index);
        this.d.say(`Box next lap, as planned. ${next.compound}s.`);
      } else if (race.lap >= next.lap && !this.called.has(next.index)) {
        this.called.add(next.index);
        this.d.setStrategy({ boxRequested: true, nextCompound: next.compound as TireCompound });
        this.d.say(`Box this lap, box this lap. The plan: ${next.compound}s.`);
      }
    }
    if (!this.wingAsked && (race.damage?.front ?? 0) >= 0.15 && this.d.brief()) {
      this.wingAsked = true;
      this.d.ask("front wing damage: new nose?");
    }
  }

  /** A team principal's order from the pit wall; the line for the panel, or null when it can't be given */
  order(o: PaddockOrder, race: RaceStatus | undefined, pit: PitTelemetry | undefined, compounds: readonly string[], pitEnabled: boolean): string | null {
    const pb = this.d.brief();
    if (o.type === "planStop") {
      const plan = this.racePlan(race?.totalLaps ?? 0);
      if (!plan || !race || !compounds.includes(o.compound)) return null;
      const stopsMade = pit?.stopsMade ?? 0;
      const lap = Math.max(race.lap, Math.round(o.lap));
      this.plan = movePlannedStop(plan, stopsMade, lap, o.compound as PlanCompound, race.lap, race.totalLaps ?? lap + 1);
      this.called.delete(stopsMade);
      pitWallPlan(pb?.careerId, this.d.trackId, this.d.trackName(), this.plan);
      if (lap <= race.lap) {
        this.d.setStrategy({ boxRequested: true, nextCompound: o.compound as TireCompound });
        this.called.add(stopsMade);
        this.d.say(`Copy, bringing it forward. Box this lap, ${o.compound}s.`);
        return `Plan: box this lap · ${o.compound}`;
      }
      this.d.say(`Plan updated. We box lap ${lap}, ${o.compound}s.`);
      return `Plan: box lap ${lap} · ${o.compound}`;
    }
    if (o.type === "newWing") {
      if (!pitEnabled) return null;
      const paid = pitWallSpend(pb?.careerId, WING_COST_K, `New front wing at the pit wall, lap ${race?.lap ?? 0}`);
      if (!paid.ok) {
        this.d.say("We can't afford a new wing. We'll run it as it is.");
        return "Not in the budget";
      }
      this.d.setStrategy({ newWing: true, repairDamage: true });
      this.d.say("New nose ready. Box when you can, the crew is on it.");
      return `New front wing · €${WING_COST_K}k`;
    }
    const play = pb?.plays.find((p) => p.ref === o.ref);
    const watch = this.d.playWatch();
    if (!play || !watch) return null;
    const used = watch.standDown(o.ref);
    pitWallStandDown(pb?.careerId, play.ref, play.title, used);
    this.d.say(used ? `Understood, we stop it now. ${play.ref} was already on the record.` : `Understood. No more ${play.ref} today.`);
    return `${play.ref} stood down`;
  }

  /** The team's side of the pit wall's state: the plan, money, crew, plays, the nose */
  team(race: RaceStatus | undefined, pit: PitTelemetry | undefined): PitWallTeam | undefined {
    const pb = this.d.brief();
    if (!pb) return undefined;
    const plan = this.racePlan(race?.totalLaps ?? 0);
    const next = nextPlannedStop(plan, pit?.stopsMade ?? 0);
    const last = raceStops(pb.careerId)[0];
    const watch = this.d.playWatch();
    return {
      name: pb.team?.name ?? "The team",
      plan: plan ? { title: plan.title, source: plan.source, startCompound: plan.startCompound, stops: plan.stops, next: next ? { lap: next.lap, compound: next.compound } : undefined } : undefined,
      budgetK: paddockBudgetNow(pb.careerId) ?? pb.budgetK,
      crew: pb.crewInfo ? { level: pb.crewInfo.level, drillPct: Math.round(pb.crewInfo.drill * 100), lastStopS: last && Date.now() - last.at < 3 * 3600_000 ? last.stationaryS : undefined } : undefined,
      plays: pb.plays.filter((p) => watch?.refs.includes(p.ref)).map((p) => ({ ...p, used: !!watch?.hasUsed(p.ref) })),
      wingCostK: WING_COST_K,
      frontDamagePct: Math.round((race?.damage?.front ?? 0) * 100),
      newWingOrdered: !!pit?.strategy.newWing,
    };
  }
}
