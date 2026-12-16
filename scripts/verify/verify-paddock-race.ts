/**
 * Checks that the Paddock and the car on track stay in sync (src/lib/paddock/paddock-race.ts, play-watch.ts and the
 * Paddock's catch-up):
 * - development reaches the race: each upgrade level above the base is downforce, grip or power on the player's car (the
 *   field's skill untouched); reliability takes
 *   a step off damage; nothing changes outside a career or with no save
 * - the plan is the active career's own (another career's plan for the same circuit is not)
 * - the plays watched on track: each counts only when the car did it (grid creep short of a jump, pit lane over the
 *   limit without a call, free track-limit cuts, strikes without a penalty, the two-compound waiver, a skipped stop)
 * - back in the Paddock: prize money and protests from the round; a play watched and not used draws no protest, a play
 *   used names its evidence; the round's log survives an open Paddock saving its older copy
 * - the briefing and debrief graphics carry the Paddock's lines and still parse against the broadcast library
 * Run: npx tsx scripts/verify/verify-paddock-race.ts
 */
import { createParser } from "@openuidev/react-lang";

// localStorage for the saves
const store = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, String(v)),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
  key: (i: number) => [...store.keys()][i] ?? null,
  get length() {
    return store.size;
  },
} as Storage;
(globalThis as unknown as { window: unknown }).window = globalThis;

let passed = 0;
function check(name: string, cond: boolean, detail = ""): void {
  if (!cond) {
    console.error(`FAIL ${name} ${detail}`);
    process.exit(1);
  }
  passed++;
  console.log(`  ok  ${name}`);
}

async function main() {
  const { devEffect, devEffectLine, withPaddock, paddockBrief, recordPaddockRound, briefingPaddockLines, debriefPaddockLines, DEV_LEVEL_EFFECT } = await import("../../src/lib/paddock/paddock-race");
  const { PlayWatch } = await import("../../src/lib/paddock/play-watch");
  const { catchUp, savePaddock, loadPaddock, paddockPlanFor, prizeK } = await import("../../src/lib/paddock/paddock-state");
  const { JUMP_DISTANCE_M, JumpStartWatch } = await import("../../src/lib/sim/race-start");
  const { gameBriefing, gameDebrief } = await import("../../src/lib/ai/pit-wall/broadcast");
  const { broadcastLibrary } = await import("../../src/lib/ai/pit-wall/broadcast-library");
  type Ctx = Parameters<typeof catchUp>[1];
  type Tele = Parameters<InstanceType<typeof PlayWatch>["update"]>[0];

  // ── Development on track ──
  const base = { aero: 1, mechanical: 1, power: 1, reliability: 1 };
  const { isNeutralSpec } = await import("../../src/lib/sim/performance-spec");
  check("base car: no effect", isNeutralSpec(devEffect(base).spec) && devEffect(base).damageSteps === 0);
  const dev = { aero: 3, mechanical: 2, power: 2, reliability: 3 };
  const near = (a: number, b: number) => Math.abs(a - b) < 1e-9;
  const sp = devEffect(dev).spec;
  check(
    "upgrades go on the car: two aero levels, one of grip, one of power",
    near(sp.frontDownforceMult, DEV_LEVEL_EFFECT.aero.frontDownforceMult! ** 2) && near(sp.gripMult, DEV_LEVEL_EFFECT.mechanical.gripMult!) && near(sp.powerMult, DEV_LEVEL_EFFECT.power.powerMult!),
    JSON.stringify(sp)
  );
  check("reliability 3: one damage step", devEffect(dev).damageSteps === 1);
  check("reliability 5: two steps", devEffect({ ...base, reliability: 5 }).damageSteps === 2);
  check("levels are capped at 5", near(devEffect({ aero: 99, mechanical: 1, power: 1, reliability: 1 }).spec.rearDownforceMult, DEV_LEVEL_EFFECT.aero.rearDownforceMult! ** 4));
  check("the line names the effect", /downforce \+3\.0%/.test(devEffectLine(dev)) && /less damage/.test(devEffectLine(dev)), devEffectLine(dev));
  check("no upgrades: the line says so", /No upgrades yet/.test(devEffectLine(base)));
  const plan: { aiSkill: number; damage: "off" | "reduced" | "full"; laps: number } = { aiSkill: 70, damage: "full", laps: 10 };
  check("no brief: the plan as it was", withPaddock(plan, null) === plan);

  // ── The active career's own save ──
  // A real career, its season started, as the game saves it
  const { newCareer, startSeason, storeCareerSave, loadCareerSave } = await import("../../src/lib/career/career-state");
  const { CAREER_SERIES } = await import("../../src/lib/career/ladder");
  const { readFileSync } = await import("node:fs");
  const index = JSON.parse(readFileSync("public/tracks/index.json", "utf8")) as { id: string }[];
  const content = { tracks: new Set(index.map((x) => x.id)), cars: new Set(CAREER_SERIES.flatMap((x) => x.cars)) };
  const run = startSeason({ ...newCareer("road", "clubCup_europe", content, 42)!, id: "runA" });
  storeCareerSave({ v: 1, runs: [run], activeId: "runA" });
  check("career saved and read back", loadCareerSave().activeId === "runA" && !!loadCareerSave().runs[0]?.season);
  const ctxA = {
    demo: false,
    careerId: "runA",
    team: "T",
    series: "S",
    car: "c",
    season: { round: 1, of: 3, attempt: 1 },
    championship: { position: 1, of: 3, points: 0, leaderPoints: 0, promotionTop: 1 },
    rounds: [
      { circuit: "One", position: null, penaltyS: 0 },
      { circuit: "Two", position: null, penaltyS: 0 },
    ],
    rivals: [{ code: "ROU", name: "R", points: 0, position: 2, pace: 80, aggression: 0 }],
    driver: {},
  } as unknown as Ctx;
  const sA = loadPaddock(ctxA);
  savePaddock({
    ...sA,
    dev,
    plans: [{ trackId: "spa", circuit: "Spa", text: "One stop, softs late", at: 2 }],
    plays: [
      { ref: "START-1", title: "Creep", at: 1, round: 0, risk: 0.3 },
      { ref: "PIT-1", title: "Lane", at: 1, round: 0, risk: 0.15 },
    ],
  });
  const sB = loadPaddock({ ...ctxA, careerId: "runB" } as Ctx);
  savePaddock({ ...sB, plans: [{ trackId: "spa", circuit: "Spa", text: "ANOTHER CAREER", at: 9 }] });
  check("plan: the active career's", paddockPlanFor("spa") === "One stop, softs late", String(paddockPlanFor("spa")));
  check("plan: none for another circuit", paddockPlanFor("monza") === null);
  const brief = paddockBrief("spa", "runA");
  check("brief for the round", !!brief && brief.plan === "One stop, softs late" && brief.plays.length === 2 && near(brief.playerSpec.powerMult, sp.powerMult));
  check("no brief outside a career", paddockBrief("spa", null) === null);
  const tuned = withPaddock(plan, brief);
  check("the field's skill is the career's: the speed is in the car", tuned.aiSkill === 70, String(tuned.aiSkill));
  check("damage: one step less", tuned.damage === "reduced");
  check("damage off stays off", withPaddock({ ...plan, damage: "off" as const }, brief).damage === "off");
  check("briefing lines: upgrades and plays", briefingPaddockLines(brief!).some((l) => /START-1, PIT-1/.test(l)));

  // ── The start's creep ──
  const jw = new JumpStartWatch();
  for (let i = 0; i < 30; i++) jw.update(1 / 60, true, 0.6, 5, 1000 + i * 0.01, 4000);
  check("creep read while held", Math.abs(jw.creepM - 0.29) < 0.02, String(jw.creepM));
  jw.update(1 / 60, false, 10, 5, 1001, 4000);
  check("creep kept after the lights", jw.creepM > 0.28 && !jw.jumped);
  jw.reset();
  check("creep cleared for the next start", jw.creepM === 0);

  // ── Plays watched on track ──
  const t = (o: Partial<Tele>): Tele => ({ speedKmh: 100, race: { phase: "racing" }, ...o }) as unknown as Tele;
  let w = new PlayWatch(["START-1"]);
  w.start(0.3, false);
  check("START-1: creep short of a jump is used", w.used[0]?.ref === "START-1");
  w = new PlayWatch(["START-1"]);
  w.start(JUMP_DISTANCE_M + 0.1, true);
  check("START-1: a jump start is not the play", w.used.length === 0);
  w = new PlayWatch(["START-1"]);
  w.start(0.05, false);
  check("START-1: settling on the springs is not the play", w.used.length === 0);

  const lane = (phase: string, speedKmh: number, speedingCount: number) => t({ speedKmh, pit: { phase, limitKmh: 80, speedingCount, stopsMade: 0, stopsRequired: 0 } as never });
  w = new PlayWatch(["PIT-1"]);
  [lane("lane", 81.5, 0), lane("box", 20, 0), lane("lane", 82, 0), lane("track", 200, 0)].forEach((x) => w.update(x));
  check("PIT-1: over the limit, no call: used", w.used[0]?.ref === "PIT-1", JSON.stringify(w.used));
  w = new PlayWatch(["PIT-1"]);
  [lane("lane", 86, 0), lane("lane", 86, 1), lane("track", 200, 1)].forEach((x) => w.update(x));
  check("PIT-1: called for speeding: not the play", w.used.length === 0);
  w = new PlayWatch(["PIT-1"]);
  [lane("lane", 79, 0), lane("track", 200, 0)].forEach((x) => w.update(x));
  check("PIT-1: at the limit: not the play", w.used.length === 0);

  const weighted = (points: number, pending: unknown) =>
    t({ trackLimits: { warnings: 0, strikesPerPenalty: 3, totalStrikes: 0, penaltyS: 0, ladder: { scoring: "weighted_pts", points, pointsAllowed: 5, blackWhite: false, disqualified: false }, pending } as never });
  w = new PlayWatch(["TL-2"]);
  [weighted(0, { stage: "off", gainS: 0.05 }), weighted(0, { stage: "judging", gainS: 0.09 }), weighted(0, null)].forEach((x) => w.update(x));
  check("TL-2: a free cut is used", w.used[0]?.ref === "TL-2" && /0\.09/.test(w.used[0].evidence));
  w = new PlayWatch(["TL-2"]);
  [weighted(0, { stage: "off", gainS: 0.3 }), weighted(0.5, null)].forEach((x) => w.update(x));
  check("TL-2: a cut that scored points is not the play", w.used.length === 0);

  const fin = (o: Partial<Tele>) => t({ race: { phase: "finished" } as never, ...o });
  w = new PlayWatch(["TL-1"]);
  w.update(fin({ trackLimits: { totalStrikes: 2, penaltyS: 0, ladder: { scoring: "four_strike", points: 2 } } as never }));
  check("TL-1: strikes without a penalty: used", w.used[0]?.ref === "TL-1");
  w = new PlayWatch(["TL-1"]);
  w.update(fin({ trackLimits: { totalStrikes: 4, penaltyS: 5, ladder: { scoring: "four_strike", points: 4 } } as never }));
  check("TL-1: penalised: not the play", w.used.length === 0);

  const pitFin = (compoundsUsed: string[], stopsMade: number, stopsRequired: number) => fin({ pit: { phase: "track", compoundsUsed, stopsMade, stopsRequired } as never });
  w = new PlayWatch(["TYRE-1", "PIT-2"]);
  w.update(pitFin(["intermediate", "medium"], 1, 1));
  check("TYRE-1: inters and one dry compound: used", w.used.map((u) => u.ref).join() === "TYRE-1");
  w = new PlayWatch(["TYRE-1", "PIT-2"]);
  w.update(pitFin(["soft", "medium"], 0, 1));
  check("PIT-2: a skipped stop: used; TYRE-1 not", w.used.map((u) => u.ref).join() === "PIT-2");
  w = new PlayWatch(["PIT-2"]);
  w.update(t({ race: { phase: "lights" } as never, pit: { stopsMade: 0, stopsRequired: 1, phase: "track" } as never }));
  check("nothing read under the lights", w.used.length === 0);
  w = new PlayWatch(["TL-1"]);
  w.update(fin({ pit: { phase: "track", compoundsUsed: ["soft"], stopsMade: 0, stopsRequired: 1 } as never }));
  check("only the plays adopted are watched", w.used.length === 0);

  // ── Back in the Paddock ──
  recordPaddockRound("runA", 0, ["START-1", "PIT-1"], [{ ref: "START-1", evidence: "Crept 0.31 m on the grid" }]);
  // the Paddock, open in another tab, saves its older copy: the round's log must survive
  const older = loadPaddock(ctxA);
  savePaddock({ ...older, raceLog: undefined });
  const kept = loadPaddock(ctxA);
  check("the round's log survives the Paddock saving", !!kept.raceLog?.["0"] && kept.raceLog["0"].used.length === 1);
  const raced = { ...ctxA, rounds: [{ circuit: "One", position: 3, penaltyS: 5 }, { circuit: "Two", position: null, penaltyS: 0 }] } as Ctx;
  // Try reputations until START-1's protest lands (it is drawn from a seed); PIT-1 must never be protested
  let caught = false;
  for (const reputation of [0, 10, 20, 30, 50]) {
    const after = catchUp({ ...kept, reputation }, raced);
    check(`rep ${reputation}: prize money for P3`, after.budgetK === kept.budgetK + prizeK(3));
    check(`rep ${reputation}: the penalty goes to a hearing`, after.hearings.some((h) => h.by === "Race control" && /\+5 s/.test(h.title)));
    check(`rep ${reputation}: an unused play draws no protest`, !after.hearings.some((h) => h.ref === "PIT-1"));
    check(`rep ${reputation}: the ledger says why`, after.ledger.some((l) => /PIT-1 not used/.test(l.text)));
    const p = after.hearings.find((h) => h.ref === "START-1");
    if (p) {
      caught = true;
      check("a protest names the evidence", /Crept 0\.31 m/.test(p.title), p.title);
    }
    check(`rep ${reputation}: caught up once`, catchUp(after, raced) === after);
  }
  check("a used play can be protested", caught);
  const dnf = catchUp({ ...kept }, { ...ctxA, rounds: [{ circuit: "One", position: 12, penaltyS: 0, dnf: true }] } as Ctx);
  check("no prize money for a retirement", dnf.budgetK === kept.budgetK);

  // ── The graphics ──
  const parser = createParser(broadcastLibrary.toJSONSchema(), broadcastLibrary.root);
  const okParse = (p: string) => {
    const r = parser.parse(p);
    return r.meta.errors.length === 0 && r.meta.unresolved.length === 0 ? "" : JSON.stringify(r.meta);
  };
  const bp = gameBriefing({
    kind: "briefing",
    circuit: "Spa",
    laps: 10,
    grid: { position: 6, of: 12 },
    conditions: { weather: "clear", timeOfDay: "noon" },
    rivals: [],
    paddockPlan: "One stop, softs late",
    paddockNotes: briefingPaddockLines(brief!),
  });
  check("briefing: the plan and the Paddock's lines", /Plan from the Paddock/.test(bp) && /Upgrades on/.test(bp) && /pn = Note/.test(bp));
  check("briefing parses", okParse(bp) === "", okParse(bp));
  const lines = debriefPaddockLines(brief!, 3, 5, false, [{ ref: "START-1", evidence: "Crept 0.31 m" }]);
  check("debrief lines: prize, hearing, plays used and unused", lines.length === 4 && /PIT-1/.test(lines[3]), JSON.stringify(lines));
  const dp = gameDebrief({ kind: "debrief", circuit: "Spa", result: { position: 3, of: 12, gapToWinnerS: 4.2, gapToCarAheadS: 1 }, bestLapS: 101, fieldBestLapS: 100.5, lapsS: [102, 101], sectorLossS: null, battles: [], paddockNotes: lines });
  check("debrief: for the Paddock", /For the Paddock/.test(dp));
  check("debrief parses", okParse(dp) === "", okParse(dp));
  check("briefing without the Paddock: unchanged note", /n = Note/.test(gameBriefing({ kind: "briefing", circuit: "X", conditions: { weather: "clear", timeOfDay: "noon" }, rivals: [] })));

  // ── A circuit with no pit lane (Overline's generated ones): no pit play offered ──
  const { gameMemo } = await import("../../src/lib/paddock/paddock-brain");
  const noPit = { ...ctxA, nextRound: { trackId: "gen_1rmm9wq", circuit: "Elderhill", laps: 6, stopsRequired: 0, lengthKm: 5.2, openWheel: false, pitLane: false } } as Ctx;
  const withPit = { ...ctxA, nextRound: { trackId: "spa", circuit: "Spa", laps: 6, stopsRequired: 0, lengthKm: 7, openWheel: false, pitLane: true } } as Ctx;
  const memoNoPit = gameMemo("loophole", noPit, loadPaddock(ctxA));
  check("no pit lane: no pit or tyre play offered", !/AdoptPlay\("(PIT|TYRE)-/.test(memoNoPit) && /AdoptPlay\("(TL-2|START-1)"/.test(memoNoPit), memoNoPit.slice(0, 200));
  check("a pit lane: the pit play is offered", /AdoptPlay\("PIT-1"/.test(gameMemo("loophole", withPit, loadPaddock(ctxA))));

  console.log(`\n${passed} checks passed`);
}

void main();
