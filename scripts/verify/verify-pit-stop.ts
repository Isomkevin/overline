/**
 * The pit stop, end to end (the master plan's pit-stop acceptance test, single player):
 *
 *  1. The state machine: its legal moves, its illegal ones refused, the shortest way between two states.
 *  2. The crew: a stop's plan is ordered (jacks up, every corner's four jobs in turn, jacks down, release), a better crew
 *     is faster and makes fewer mistakes, and what the figures act out (`serviceStateAt`) follows the plan.
 *  3. The generated circuits: every one has a pit lane off the road, with at least ten boxes, the garages' wall behind
 *     them, and a lane the game's own pit-lane model builds.
 *  4. A race on a generated circuit: every AI car makes its required stop through every state in order, each stop as
 *     long as its crew's plan, and a top crew's cars stand still for less time than a poor crew's.
 *  5. The player's car on its autopilot (engineer mode) with a stop called on the radio: the field drives it into its
 *     box, the page's crew (pit-stop.ts) services it with the team's crew, and it is driven out and back to racing.
 *
 *   npx tsx scripts/verify/verify-pit-stop.ts
 */
import { readFileSync, readdirSync } from "node:fs";
import { getActiveTrackData, setActiveTrack, type RawTrackJson } from "../../src/lib/track-data";
import { F12026CarSim } from "../../src/lib/sim/f12026-car/F12026CarSim";
import { AI_DRIVERS, AiOpponentField } from "../../src/lib/sim/ai-opponents";
import { TrackEnvironment } from "../../src/lib/sim/track-environment";
import { DEFAULT_SESSION_CONDITIONS } from "../../src/lib/sim/weather";
import { IllegalPitTransition, PitMachine, shortestPath, type PitState } from "../../src/lib/sim/pit/pit-machine";
import { AVERAGE_CREW, CORNERS, crewOfQuality, planService, serviceStateAt } from "../../src/lib/sim/pit/pit-crew";
import { PitStopManager } from "../../src/lib/sim/pit/pit-stop";
import { pitBoxIndex } from "../../src/lib/sim/pit/ai-pit";

const failures: string[] = [];
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name.padEnd(78)} ${detail}`);
  if (!ok) failures.push(name);
};
const seededRng = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 2 ** 32;
};
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);

// ── 1. The state machine ──
{
  const m = new PitMachine();
  const path: PitState[] = ["called", "entry", "lane", "boxing", "service", "release", "exit", "racing"];
  let ok = true;
  path.forEach((s, i) => {
    try {
      m.to(s, i);
    } catch {
      ok = false;
    }
  });
  check("a full stop goes through every state in order", ok && m.state === "racing" && m.stops === 1, `stops ${m.stops}`);
  const bad: [PitState, PitState][] = [
    ["racing", "service"],
    ["lane", "release"],
    ["service", "racing"],
    ["release", "racing"],
    ["entry", "racing"],
  ];
  const refused = bad.every(([a, b]) => {
    const x = new PitMachine();
    try {
      if (a !== "racing") x.walk(shortestPath("racing", a)!.slice(1), 0);
      x.to(b, 1);
      return false;
    } catch (e) {
      return e instanceof IllegalPitTransition;
    }
  });
  check("illegal moves throw (no service from the road, no leaving the box unreleased)", refused);
  const c = new PitMachine();
  c.to("called", 0);
  c.to("racing", 1);
  check("a call can be cancelled before the turn-off", c.state === "racing" && c.stops === 0);
  const d = new PitMachine();
  d.advanceTo("exit", 0);
  check("a drive-through: racing → entry → exit, no stop counted", d.history.map((h) => h.state).join(">") === "racing>entry>exit" && d.stops === 0, d.history.map((h) => h.state).join(">"));
}

// ── 2. The crew ──
{
  const plan = planService(AVERAGE_CREW, { tyres: true, repairS: 0 }, seededRng(7));
  const ordered =
    plan.corners.length === 4 &&
    plan.corners.every((c) => plan.jackUpS * 0.5 <= c.gunOffS && c.gunOffS < c.wheelOffS && c.wheelOffS < c.wheelOnS && c.wheelOnS < c.doneS && c.doneS <= plan.jackDownS) &&
    plan.jackDownS < plan.releaseS &&
    plan.totalS === plan.releaseS;
  check("a stop's plan is in order: jacks, four jobs at each corner, jacks down, release", ordered, `${plan.totalS.toFixed(2)} s`);
  const stats = (q: number) => {
    const rng = seededRng(1000 + Math.round(q * 100));
    const totals: number[] = [];
    let errors = 0;
    for (let i = 0; i < 3000; i++) {
      const crew = crewOfQuality(q, rng);
      const p = planService(crew, { tyres: true, repairS: 0 }, rng);
      totals.push(p.totalS);
      if (p.error && p.error.kind !== "unsafe-release") errors++;
    }
    totals.sort((a, b) => a - b);
    return { mean: mean(totals), median: totals[1500], errRate: errors / 3000 };
  };
  const top = stats(0.9);
  const avg = stats(0.55);
  const poor = stats(0.2);
  console.log(`      crews: top ${top.median.toFixed(2)} s (errors ${(top.errRate * 100).toFixed(1)}%), average ${avg.median.toFixed(2)} s (${(avg.errRate * 100).toFixed(1)}%), poor ${poor.median.toFixed(2)} s (${(poor.errRate * 100).toFixed(1)}%)`);
  check("an average crew's clean stop is 2.2–3.0 s (as before the crew)", avg.median >= 2.2 && avg.median <= 3.0, `${avg.median.toFixed(2)} s`);
  check("a better crew is faster", top.median < avg.median - 0.2 && avg.median < poor.median - 0.2);
  check("a better crew makes fewer mistakes", top.errRate < avg.errRate && avg.errRate < poor.errRate);
  const withRepair = planService(AVERAGE_CREW, { tyres: true, repairS: 8 }, seededRng(3));
  check("repairs go on with the tyres: the longer job sets the stop", withRepair.totalS >= 8 + withRepair.jackUpS && withRepair.totalS < 8 + withRepair.jackUpS + 1.5, `${withRepair.totalS} s`);
  const mid = serviceStateAt(plan, (plan.corners[0].wheelOffS + plan.corners[0].wheelOnS) / 2);
  const before = serviceStateAt(plan, 0);
  const after = serviceStateAt(plan, plan.totalS + 0.01);
  check(
    "what the figures act out follows the plan",
    !before.jacked && before.corners.every((s) => s === "waiting") && mid.jacked && mid.corners[0] === "wheel-off" && after.released && !after.jacked && after.corners.every((s) => s === "done"),
    CORNERS.join(" ")
  );
}

// ── 3. The generated circuits ──
const gens = readdirSync("public/tracks").filter((d) => d.startsWith("gen_"));
{
  let all = true;
  const notes: string[] = [];
  for (const id of gens) {
    const raw = JSON.parse(readFileSync(`public/tracks/${id}/track_data.json`, "utf8")) as RawTrackJson & { samples: { wL: number; wR: number }[] };
    setActiveTrack(id, raw);
    const t = getActiveTrackData(1200);
    const lane = t.pitLane;
    if (!lane) {
      all = false;
      notes.push(`${id}: no lane`);
      continue;
    }
    const half = t.getSampleAtDistance(0).width / 2;
    // The boxes are off the road and clear of each other
    // Every box's distance from the nearest point of the road's centreline (every 2 m of the lap)
    const pts: [number, number][] = [];
    for (let s = 0; s < t.totalLengthM; s += 2) {
      const p = t.getSampleAtDistance(s).position;
      pts.push([p.x, p.z]);
    }
    const minOff = Math.min(...lane.boxes.map((b) => Math.min(...pts.map(([x, z]) => Math.hypot(b.x - x, b.z - z)))));
    let spacing = Infinity;
    for (let i = 1; i < lane.boxes.length; i++) spacing = Math.min(spacing, lane.boxes[i].laneM - lane.boxes[i - 1].laneM);
    const ok = lane.boxes.length >= 10 && spacing >= 6.5 && lane.lengthM > 250 && minOff > half + 6;
    if (!ok) all = false;
    notes.push(`${id} ${lane.boxes.length} boxes, ${Math.round(lane.lengthM)} m, boxes ${minOff.toFixed(1)} m off the centreline`);
  }
  check(`every generated circuit (${gens.length}) has a pit lane with ten boxes or more`, all, "");
  for (const n of notes) console.log(`      ${n}`);
}

// ── 4. A race on a generated circuit: the AI field's stops ──
const TRACK = "gen_04zkdax";
setActiveTrack(TRACK, JSON.parse(readFileSync(`public/tracks/${TRACK}/track_data.json`, "utf8")) as RawTrackJson);
const track = getActiveTrackData(1200);
{
  const env = new TrackEnvironment(track, { ...DEFAULT_SESSION_CONDITIONS, weather: "clear" });
  const drivers = AI_DRIVERS.slice(0, 6);
  const crews: Record<string, ReturnType<typeof crewOfQuality>> = {};
  drivers.forEach((d, i) => (crews[d.code] = crewOfQuality(i < 3 ? 0.92 : 0.15, seededRng(50 + i))));
  const field = new AiOpponentField(track, new F12026CarSim(track, null), drivers, env, {
    skill: 85,
    seed: 4,
    learning: false,
    spectate: true,
    trackId: TRACK,
    damage: "off",
    crews,
  });
  field.raceLaps = 4;
  field.pitStopsRequired = 1;
  field.startRace(true);
  const f = field as unknown as { cars: { code: string; ai: unknown; pitRun: { machine: PitMachine; plan: { totalS: number } | null; serviceTotalS: number } | null }[] };
  const seen = new Map<string, PitState[]>();
  const stood = new Map<string, number>();
  const planned = new Map<string, number>();
  let t = 0;
  while (field.phase !== "finished" && t < 900) {
    env.update(1 / 120, field.sims());
    field.update(1 / 120);
    t += 1 / 120;
    for (const c of f.cars) {
      const run = c.pitRun;
      if (!run) continue;
      const states = seen.get(c.code) ?? [];
      const st = run.machine.state;
      if (states[states.length - 1] !== st) states.push(st);
      seen.set(c.code, states);
      if (st === "service") stood.set(c.code, (stood.get(c.code) ?? 0) + 1 / 120);
      if (run.plan) planned.set(c.code, run.plan.totalS);
    }
  }
  const full = ["entry", "lane", "boxing", "service", "release", "exit"];
  const everyOne = drivers.every((d) => {
    const s = seen.get(d.code) ?? [];
    return full.every((x) => s.includes(x as PitState)) && s.indexOf("service") > s.indexOf("boxing") && s.indexOf("exit") > s.indexOf("release");
  });
  check("every AI car made its stop through every state, in order", everyOne, [...seen.entries()].map(([k, v]) => `${k}:${v.length}`).join(" "));
  const matches = drivers.every((d) => Math.abs((stood.get(d.code) ?? 0) - (planned.get(d.code) ?? -9)) < 0.05);
  check("each car stood in its box for its crew's plan", matches, drivers.map((d) => `${d.code} ${(stood.get(d.code) ?? 0).toFixed(2)}/${(planned.get(d.code) ?? 0).toFixed(2)}`).join(" "));
  const topS = mean(drivers.slice(0, 3).map((d) => stood.get(d.code) ?? 0));
  const poorS = mean(drivers.slice(3).map((d) => stood.get(d.code) ?? 0));
  check("a top crew's cars stood still for less time than a poor crew's", topS < poorS, `${topS.toFixed(2)} s against ${poorS.toFixed(2)} s`);
  const status = field.status();
  check("the race finished with every car's stop counted", status.standings.filter((r) => !r.isPlayer).every((r) => (r.pitStops ?? 0) >= 1), "");
}

// ── 5. The player's car on its autopilot, a stop called on the radio ──
{
  const env = new TrackEnvironment(track, { ...DEFAULT_SESSION_CONDITIONS, weather: "clear" });
  const player = new F12026CarSim(track, null);
  const field = new AiOpponentField(track, player, AI_DRIVERS.slice(0, 3), env, { skill: 85, seed: 9, learning: false, trackId: TRACK, damage: "off" });
  field.raceLaps = 4;
  field.startRace(true);
  const lane = track.pitLane!;
  const pit = new PitStopManager(lane, player.tireCompound);
  pit.crew = crewOfQuality(0.9, seededRng(77));
  pit.boxIndex = pitBoxIndex(lane, 0, 4);
  player.aiAutopilot = true;
  let t = 0;
  let calledAt = -1;
  let servicedAt = -1;
  let rejoinedAt = -1;
  let compoundAfter = "";
  const states: PitState[] = [];
  while (t < 420 && rejoinedAt < 0) {
    player.aiAutopilot = true;
    player.step(1 / 120, {});
    env.update(1 / 120, field.sims());
    field.update(1 / 120);
    t += 1 / 120;
    const tel = player.telemetry;
    const step = pit.update({
      dtS: 1 / 120,
      lane: tel.pitLane,
      trackS: player.sMeters,
      speedMs: Math.abs(player.vxMs),
      damage: 0,
      punctures: 0,
      canService: field.phase === "racing",
    });
    if (step.serviced) {
      servicedAt = t;
      compoundAfter = step.serviced.compound;
      // What the page does (drive-session.ts `servicePitStop`): the new tyres on the car
      player.tireCompound = step.serviced.compound;
      field.playerCrewDone();
    }
    // On the second lap the pit wall calls it in on the radio
    if (calledAt < 0 && field.phase === "racing" && (field.status().standings.find((r) => r.isPlayer)?.lap ?? 0) >= 2) {
      calledAt = t;
      pit.setStrategy({ boxRequested: true, nextCompound: "hard" });
    }
    field.setPlayerPitCall(pit.limiterOn || step.telemetry.strategy.boxRequested ? { compound: step.telemetry.strategy.nextCompound } : null);
    const st = step.telemetry.state;
    if (st && states[states.length - 1] !== st) states.push(st);
    if (servicedAt > 0 && st === "racing") rejoinedAt = t;
  }
  const order = states.join(">");
  check("the radio call took the autopilot's car into its box", calledAt > 0 && servicedAt > calledAt, `called ${calledAt.toFixed(0)} s, serviced ${servicedAt.toFixed(0)} s`);
  check("the crew fitted the tyres the pit wall asked for", compoundAfter === "hard" && player.tireCompound === "hard", `${compoundAfter} → ${player.tireCompound}`);
  check("its stop went through every state, and back to racing", order === "racing>called>entry>lane>boxing>service>release>exit>racing", order);
  check("it rejoined and raced on", rejoinedAt > servicedAt && player.vxMs > 15, `${player.vxMs.toFixed(1)} m/s`);
  check("one stop counted", pit.machine.stops === 1, `${pit.machine.stops}`);
}

console.log(failures.length ? `\n${failures.length} check(s) failed: ${failures.join(", ")}` : "\nAll pit-stop checks passed.");
if (failures.length) process.exit(1);
