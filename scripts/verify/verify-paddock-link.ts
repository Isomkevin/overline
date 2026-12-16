/**
 * The Paddock and the race as one team (paddock/*): the plan the race runs, the pit wall's decisions kept in the
 * Paddock, one budget.
 *
 *   npx tsx scripts/verify/verify-paddock-link.ts
 */
const store = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
  key: () => null,
  length: 0,
} as Storage;

import { movePlannedStop, nextPlannedStop, parsePlan, planTitle } from "@/lib/paddock/race-plan";
import { PaddockRaceLink } from "@/lib/paddock/paddock-race-link";
import { PADDOCK_KEY } from "@/lib/paddock/paddock-save-io";
import { PlayWatch } from "@/lib/paddock/play-watch";
import type { PaddockBrief } from "@/lib/paddock/paddock-race";
import type { PitTelemetry, RaceStatus } from "@/types/f1";
import { saveTech, loadTech } from "@/lib/paddock/tech/store";
import { demoWorld } from "@/lib/paddock/tech/store";

let fails = 0;
const check = (ok: boolean, what: string) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) fails++;
};

// ── The plan read from the strategist's titles ──
const p1 = parsePlan("One stop, soft → medium, box lap 12", 30)!;
check(p1.startCompound === "soft" && p1.stops.length === 1 && p1.stops[0].lap === 12 && p1.stops[0].compound === "medium", "one stop, soft to medium, lap 12");
const p2 = parsePlan("Two stops, softs throughout", 30)!;
check(p2.stops.length === 2 && p2.stops.every((s) => s.compound === "soft") && p2.stops[0].lap === 10 && p2.stops[1].lap === 20, "two stops on softs, shared out evenly");
const p3 = parsePlan("No stop, mediums to the flag", 20)!;
check(p3.stops.length === 0 && p3.startCompound === "medium", "no stop, mediums");
check(parsePlan("Attack from the start", 20) === null, "a plan with nothing to run reads as none");
const moved = movePlannedStop(p1, 0, 15, "hard", 9, 30);
check(moved.stops[0].lap === 15 && moved.stops[0].compound === "hard" && moved.source === "pit-wall" && moved.changedOnLap === 9, "the pit wall moves the stop and says so");
check(planTitle(moved) === "One stop, soft → hard, box lap 15", `the moved plan titled as the Paddock writes it ("${planTitle(moved)}")`);
check(nextPlannedStop(moved, 1) === null, "no stop left after it is made");

// ── A career's Paddock save, and the race link ──
const careerId = "c-test";
store.set(
  PADDOCK_KEY,
  JSON.stringify({
    [careerId]: { v: 1, careerId, budgetK: 500, reputation: 60, dev: { aero: 1, mechanical: 1, power: 1, reliability: 1 }, ledger: [], plays: [{ ref: "PIT-1", title: "Pit lane margin", at: 0, round: 0, risk: 0.3 }], plans: [], hearings: [], memos: {}, roundsSeen: 0 },
  })
);
const brief = { careerId, plan: "One stop, soft → medium, box lap 6", plays: [{ ref: "PIT-1", title: "Pit lane margin", risk: 0.3 }], budgetK: 500, team: { name: "Overline Racing", colour: "#ccff00", number: "01" }, crewInfo: { level: 3, drill: 0.4 } } as unknown as PaddockBrief;
const said: string[] = [];
const asked: string[] = [];
const strategy: Record<string, unknown> = {};
const watch = new PlayWatch(["PIT-1"]);
const link = new PaddockRaceLink({ brief: () => brief, trackId: "gen_test", trackName: () => "Test Ring", playWatch: () => watch, setStrategy: (p) => Object.assign(strategy, p), say: (t) => said.push(t), ask: (q) => asked.push(q) });
const race = (lap: number, front = 0) => ({ phase: "racing", lap, totalLaps: 12, position: 3, fieldSize: 10, standings: [], damage: { front, rear: 0, left: 0, right: 0, suspension: [0, 0, 0, 0], punctured: [false, false, false, false], overall: front, terminal: false } }) as unknown as RaceStatus;
const pit = (stopsMade = 0) => ({ stopsMade, strategy: { boxRequested: !!strategy.boxRequested, nextCompound: "soft", repairDamage: true, newWing: !!strategy.newWing } }) as unknown as PitTelemetry;
for (let lap = 1; lap <= 5; lap++) link.frame(race(lap), pit(), true);
check(said.some((t) => /Box next lap, as planned\. mediums/.test(t)) && !strategy.boxRequested, "a lap before the planned stop the engineer warns, and does not call it yet");
link.frame(race(6), pit(), true);
check(strategy.boxRequested === true && strategy.nextCompound === "medium", "on the planned lap the car is called in, on the planned tyres");

// the pit wall moves the stop: kept in the Paddock's save
const r = link.order({ type: "planStop", lap: 9, compound: "hard" }, race(6), pit(), ["soft", "medium", "hard"], true);
const saved = JSON.parse(store.get(PADDOCK_KEY)!)[careerId];
check(r === "Plan: box lap 9 · hard" && saved.plans[0]?.plan?.stops[0]?.lap === 9 && saved.plans[0].plan.source === "pit-wall", "the pit wall's plan change is kept in the Paddock as the circuit's plan");
check(saved.ledger.some((l: { text: string }) => /Plan changed at the pit wall, lap 6/.test(l.text)), "and noted in its ledger");

// a new front wing from the one account
link.frame(race(7, 0.3), pit(), true);
check(asked.some((q) => /front wing/.test(q)), "a damaged nose brings the team's panel up, once");
const w = link.order({ type: "newWing" }, race(7, 0.3), pit(), ["soft"], true);
const afterWing = JSON.parse(store.get(PADDOCK_KEY)!)[careerId];
check(w === "New front wing · €120k" && afterWing.budgetK === 380 && strategy.newWing === true, "a new wing costs €120k from the Paddock's budget and is set for the next stop");
afterWing.budgetK = 50;
store.set(PADDOCK_KEY, JSON.stringify({ [careerId]: afterWing }));
check(link.order({ type: "newWing" }, race(8, 0.3), pit(), ["soft"], true) === "Not in the budget", "no wing the budget can't pay for");

// a play stood down
const sd = link.order({ type: "standDown", ref: "PIT-1" }, race(8), pit(), ["soft"], true);
check(sd === "PIT-1 stood down" && !watch.refs.includes("PIT-1"), "a grey-area play stood down is watched no more");

// the team's side of the pit wall
const team = link.team(race(8, 0.3), pit())!;
check(team.plan?.next?.lap === 9 && team.crew?.level === 3 && team.budgetK === 50 && team.frontDamagePct === 30, "the pit wall sees the plan, crew, budget and nose as the Paddock has them");

// ── One budget: the world's money booked in the ledger as it is saved ──
const world = demoWorld("Overline Racing", 1);
const me = world.teams.find((t) => t.player)!;
me.syncedK = 50;
me.budgetK = 50 + 75; // the world earned 75k (prize money)
saveTech(careerId, { ...world, gridKey: "k", roundsRecorded: [] } as never);
const ledger = JSON.parse(store.get(PADDOCK_KEY)!)[careerId];
check(ledger.budgetK === 125 && ledger.ledger[0].amountK === 75, "what the world earned is booked in the Paddock's ledger when it is saved");
const back = loadTech({ careerId, grid: [], gridKey: "k", roundsPerSeason: 7, teamName: "Overline Racing" } as never);
check(back.teams.find((t) => t.player)!.budgetK === 125, "and the world reads its budget back from the ledger");

console.log(fails ? `\n${fails} check(s) failed` : "\nAll Paddock-race link checks passed.");
process.exit(fails ? 1 : 0);
