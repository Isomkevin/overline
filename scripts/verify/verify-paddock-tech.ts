/**
 * Checks the Paddock's technical world (src/lib/paddock/tech) and the per-car spec it puts in the physics:
 * - the spec: a neutral spec changes nothing; multipliers are clamped; the flex is a smoothstep between its speeds
 * - in the physics, headless on a generated circuit: more power and less drag are quicker and faster at the trap; an
 *   aeroelastic wing is faster at the trap; a neutral spec laps exactly as the car with none; every car stays clean
 * - the rulebook: directives come into force in their season and add their test; scrutineering passes a legal part,
 *   finds the grey area in a concept (tests passed, intent broken) and fails it once the directive is in force
 * - hearings are decided by rules: the same input gives the same verdict; a failed test excludes; a part that breaks
 *   nothing is dismissed; stronger evidence and a stricter panel ban; a precedent against makes it an exclusion; a
 *   directive is drafted once per clause
 * - the simulation department: predictions have the sign of the physics, and a better department reports a narrower
 *   error bar
 * - the world: commission, build, fit; protests and defences; AI teams develop by personality (the Conservative never
 *   builds a concept); rival intelligence protests a concept on public evidence; a season's directives take the
 *   closed concepts off every car; a seed replays the same world exactly; every spec stays inside its limits
 * - the career round's specs: by rival id, the player's car with development and parts combined
 * Run: npx tsx scripts/verify/verify-paddock-tech.ts
 */
import { readFileSync } from "node:fs";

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
  const { NEUTRAL_SPEC, sanitizeSpec, flexAoaLossDeg, isNeutralSpec, SPEC_LIMITS } = await import("../../src/lib/sim/performance-spec");
  const { baseRulebook, rulebookFor, clauseById } = await import("../../src/lib/paddock/tech/regulations");
  const { compliance, scrutinise } = await import("../../src/lib/paddock/tech/scrutineering");
  const { decideHearing, BAN_SCORE } = await import("../../src/lib/paddock/tech/hearing");
  const { partById, PART_CATALOGUE } = await import("../../src/lib/paddock/tech/parts");
  const { predictDelta, TYPICAL_CIRCUIT } = await import("../../src/lib/paddock/tech/surrogate");
  const world = await import("../../src/lib/paddock/tech/world");
  const { teamSpec } = await import("../../src/lib/paddock/tech/constructors");
  const techStore = await import("../../src/lib/paddock/tech/store");

  // ── The spec ──
  check("neutral spec is neutral", isNeutralSpec(sanitizeSpec(null)) && isNeutralSpec({ ...NEUTRAL_SPEC }));
  const wild = sanitizeSpec({ dragMult: 0.2, powerMult: 9, gripMult: Number.NaN, rearWingFlex: { onsetKmh: 200, fullKmh: 150, aoaDeltaDeg: 4 } });
  check("multipliers clamped", wild.dragMult === SPEC_LIMITS.dragMult[0] && wild.powerMult === SPEC_LIMITS.powerMult[1] && wild.gripMult === 1, JSON.stringify(wild));
  check("a flex with an upside-down range is dropped", wild.rearWingFlex === null);
  const flex = { onsetKmh: 180, fullKmh: 290, aoaDeltaDeg: 5 };
  check("flex: nothing below its onset", flexAoaLossDeg(flex, 150 / 3.6) === 0);
  check("flex: all of it past full", flexAoaLossDeg(flex, 300 / 3.6) === 5);
  check("flex: half way at the middle", Math.abs(flexAoaLossDeg(flex, 235 / 3.6) - 2.5) < 1e-9);

  // ── In the physics ──
  {
    const { getActiveTrackData, setActiveTrack } = await import("../../src/lib/track-data");
    const { F12026CarSim } = await import("../../src/lib/sim/f12026-car/F12026CarSim");
    const { AI_DRIVERS, AiOpponentField } = await import("../../src/lib/sim/ai-opponents");
    const { TrackEnvironment } = await import("../../src/lib/sim/track-environment");
    const { DEFAULT_SESSION_CONDITIONS } = await import("../../src/lib/sim/weather");
    const id = "gen_1rmm9wq";
    setActiveTrack(id, JSON.parse(readFileSync(`public/tracks/${id}/track_data.json`, "utf8")));
    const track = getActiveTrackData(1200);
    const lap = (spec: object | null, withSpecs = true) => {
      const env = new TrackEnvironment(track, { ...DEFAULT_SESSION_CONDITIONS, weather: "clear" });
      const d = AI_DRIVERS[0];
      const field = new AiOpponentField(track, new F12026CarSim(track, null), [d], env, { skill: 90, seed: 3, learning: false, spectate: true, trackId: id, damage: "off", specs: withSpecs && spec ? { [d.code]: spec } : undefined });
      field.raceLaps = 2;
      field.startRace(true);
      let t = 0;
      while (field.phase !== "finished" && t < 400) {
        env.update(1 / 120, field.sims());
        field.update(1 / 120);
        t += 1 / 120;
      }
      const c = field.report().cars[0];
      return { lapMs: c.stats.lapTimesMs[1] ?? NaN, trap: c.stats.speedTrapKmh, clean: c.stats.offTracks + c.stats.spins + c.stats.wallHits === 0 };
    };
    const none = lap(null, false);
    const neutral = lap({ ...NEUTRAL_SPEC });
    check("neutral spec laps exactly as no spec", none.lapMs === neutral.lapMs && none.trap === neutral.trap, `${none.lapMs} ${neutral.lapMs}`);
    const quick = lap({ powerMult: 1.03, dragMult: 0.97 });
    check("more power, less drag: quicker", quick.lapMs < none.lapMs - 200, `${quick.lapMs} vs ${none.lapMs}`);
    check("more power, less drag: faster at the trap", quick.trap > none.trap + 2, `${quick.trap} vs ${none.trap}`);
    const bend = lap({ rearWingFlex: flex });
    check("aeroelastic wing: faster at the trap", bend.trap > none.trap + 2, `${bend.trap} vs ${none.trap}`);
    check("aeroelastic wing: quicker on a fast circuit", bend.lapMs < none.lapMs, `${bend.lapMs} vs ${none.lapMs}`);
    check("every modified car stays clean", none.clean && quick.clean && bend.clean);
  }

  // ── The rulebook and scrutineering ──
  const book1 = baseRulebook(1);
  const wing = partById("rw-aeroelastic")!;
  const legal = partById("rw-low-drag")!;
  check("a legal part is legal", compliance(book1, legal).status === "legal");
  const c1 = compliance(book1, wing);
  check("the aeroelastic wing passes the static test", c1.results.every((r) => r.passed) && c1.results.some((r) => r.kind === "static-load"));
  check("…and is a grey area under T3.4", c1.status === "grey" && c1.clauseId === "T3.4");
  for (const p of PART_CATALOGUE.filter((x) => x.concept)) check(`concept ${p.id}: grey under its clause in season 1`, compliance(book1, p).status === "grey" && compliance(book1, p).clauseId === p.concept!.clauseId);

  // ── Hearings ──
  const clause = clauseById(book1, "T3.4")!;
  const base = {
    id: "H1",
    season: 1,
    round: 3,
    clause,
    part: wing,
    team: "Ardent",
    accuser: "Vireo",
    evidence: [{ kind: "speed-trap" as const, strength: 0.4, summary: "trap +2.4" }],
    precedents: [],
    strictness: 0.5,
    defence: 0.6,
  };
  const h1 = decideHearing(base, book1);
  const h1b = decideHearing(base, book1);
  check("hearing: the same input, the same verdict", JSON.stringify(h1) === JSON.stringify(h1b));
  check("hearing: grey area with weak evidence stays legal until a directive", h1.verdict === "legal-until-directive" && !!h1.directive && h1.directive.effectiveSeason === 2, `${h1.verdict} ${h1.score}`);
  const strong = decideHearing({ ...base, evidence: [{ kind: "speed-trap", strength: 1, summary: "trap +5" }], strictness: 0.8, defence: 0.3 }, book1);
  check("hearing: strong evidence and a strict panel ban it", strong.verdict === "banned-prospective" && strong.partBanned && strong.score >= BAN_SCORE, `${strong.verdict} ${strong.score}`);
  const dq = decideHearing(
    { ...base, evidence: [{ kind: "speed-trap", strength: 1, summary: "" }], strictness: 0.9, defence: 0.1, precedents: [{ hearingId: "H0", clauseId: "T3.4", season: 1, verdict: "banned-prospective", team: "x", partId: wing.id }] },
    book1
  );
  check("hearing: with a precedent against, an exclusion", dq.verdict === "illegal-disqualified" && dq.disqualified, `${dq.verdict} ${dq.score}`);
  check("hearing: a legal part is dismissed, the deposit kept", decideHearing({ ...base, part: legal }, book1).verdict === "legal" && decideHearing({ ...base, part: legal }, book1).depositLostK > 0);
  const book2 = rulebookFor({ ...book1, directives: [h1.directive!] }, 2);
  check("directive in force next season: T3.4 has a moving-load test", clauseById(book2, "T3.4")!.tests.some((t) => t.kind === "moving-load") && book2.version === "S2.1");
  check("…not in the season it was drafted", !clauseById(rulebookFor({ ...book1, directives: [h1.directive!] }, 1), "T3.4")!.tests.some((t) => t.kind === "moving-load"));
  check("the aeroelastic wing fails scrutineering under the directive", compliance(book2, wing).status === "illegal");
  check("a failed test excludes at a hearing", decideHearing({ ...base, clause: clauseById(book2, "T3.4")!, season: 2 }, book2).verdict === "illegal-test");
  check("no second directive for a clause with one pending", decideHearing(base, { ...book1, directives: [h1.directive!] }).directive === null);
  for (const p of PART_CATALOGUE.filter((x) => x.concept)) {
    const o = decideHearing({ ...base, clause: clauseById(book1, p.concept!.clauseId)!, part: p }, book1);
    const closed = rulebookFor({ ...book1, directives: [o.directive!] }, 2);
    check(`concept ${p.id}: its directive closes it`, !!o.directive && compliance(closed, p).status === "illegal");
  }
  check("scrutinise names the clause and numbers", scrutinise(book1, wing)[0].line.startsWith("T3.4 static-load: 4.6 mm against 5 allowed"));

  // ── The simulation department ──
  const pPower = predictDelta(NEUTRAL_SPEC, { powerMult: 1.02 }, TYPICAL_CIRCUIT, 75, 1);
  const pDrag = predictDelta(NEUTRAL_SPEC, { dragMult: 1.03 }, TYPICAL_CIRCUIT, 75, 1);
  check("prediction: more power is quicker", pPower.deltaS < -0.1, String(pPower.deltaS));
  check("prediction: more drag is slower", pDrag.deltaS > 0, String(pDrag.deltaS));
  check("prediction: a better department, a narrower error bar", predictDelta(NEUTRAL_SPEC, { powerMult: 1.02 }, TYPICAL_CIRCUIT, 75, 5).sigmaS < pPower.sigmaS);
  check("prediction: no change, no delta", predictDelta(NEUTRAL_SPEC, NEUTRAL_SPEC, TYPICAL_CIRCUIT, 75).deltaS === 0);

  // ── The world ──
  const grid = Array.from({ length: 18 }, (_, i) => `r${i}`);
  const mk = () => world.createWorld({ seed: "verify", playerTeam: "Overline Racing", playerCode: "ME", rivalCodes: grid, roundsPerSeason: 6 });
  let w = mk();
  check("ten constructors, two drivers each for the AI", w.teams.length === 10 && w.teams.filter((t) => !t.player).every((t) => t.drivers.length === 2));
  const tooMuch = world.commission(w, "nope");
  check("commission: an unknown part is refused", !tooMuch.ok);
  let r = world.commission(w, "pu-calibration");
  check("commission: a project starts and is paid for", r.ok && player(r.world).projects.length === 1 && player(r.world).budgetK === player(w).budgetK - partById("pu-calibration")!.costK);
  w = r.world;
  check("commission: the same part twice is refused", !world.commission(w, "pu-calibration").ok);
  r = world.commission(w, "rw-aeroelastic");
  w = r.world;
  check("commission: two projects at once, not three", r.ok && !world.commission(w, "fw-outwash").ok);
  const drivers = [{ code: "ME", pace: 0.97 }, ...grid.map((code, i) => ({ code, pace: 0.976 - i * 0.0025 }))];
  const round = (x: typeof w, i: number) => world.advanceRound(x, world.simulateRound(x, `C${i}`, { ...TYPICAL_CIRCUIT, longestStraightM: 500 + 40 * (i % 4) }, 75, drivers));
  for (let i = 0; i < 3; i++) w = round(w, i);
  check("built parts land on the player's shelf", player(w).shelf.includes("pu-calibration") && player(w).shelf.includes("rw-aeroelastic"), JSON.stringify(player(w).shelf));
  const before = teamSpec(player(w));
  w = world.fitPart(w, "pu-calibration").world;
  w = world.fitPart(w, "rw-aeroelastic").world;
  const after = teamSpec(player(w));
  check("fitted parts change the player's spec", after.powerMult > before.powerMult && !!after.rearWingFlex);
  const specs = world.raceSpecs(w);
  check("race specs: every AI driver has its constructor's car", grid.every((c) => !!specs.specs[c]) && !!specs.playerSpec.rearWingFlex);
  // Rounds until someone protests the player's wing (the trap jump is public)
  let protested = false;
  for (let i = 3; i < 6 && !protested; i++) {
    w = round(w, i);
    protested = w.hearings.some((h) => h.team === "player" && h.partId === "rw-aeroelastic");
  }
  // A world whose rivals stayed quiet: the player protests itself? No: lodge one against a rival concept instead below
  if (protested) {
    const h = w.hearings.find((x) => x.team === "player")!;
    check("a protest against the player waits for a defence", h.status === "pending" || h.status === "ruled");
    if (h.status === "pending") {
      const d = world.defend(w, h.id, "letter");
      check("defence on the letter: a ruling with its reasons", d.ok && d.world.hearings.find((x) => x.id === h.id)!.status === "ruled" && /The Stewards, having heard/.test(d.world.hearings.find((x) => x.id === h.id)!.reasons ?? ""));
      w = d.world;
    }
  } else {
    check("no protest yet: the wing still races", player(w).fitted.includes("rw-aeroelastic"));
  }

  // Several seasons in the background
  let a = mk();
  let b = mk();
  for (let i = 0; i < 18; i++) {
    a = round(a, i);
    b = round(b, i);
  }
  check("a seed replays the same world", JSON.stringify(a) === JSON.stringify(b));
  check("three seasons played", a.season === 4 && a.champions.length === 3, `${a.season}`);
  const conservatives = a.teams.filter((t) => t.personality === "conservative");
  const builtConcept = (id: string) => a.news.some((n) => n.team === id && n.kind === "copy") || a.precedents.some((p) => p.team === id);
  check("the Conservatives never build a concept", conservatives.every((t) => !builtConcept(t.id) && t.fitted.every((p) => !partById(p)?.concept)));
  check("rival intelligence protested concepts on public evidence", a.hearings.some((h) => h.accuser !== "player" && h.evidence.length > 0));
  check("hearings made directives, and the rulebook moved on", a.book.directives.length > 0 && world.bookNow(a).version !== "S4.0");
  const nowBook = world.bookNow(a);
  check("no car races a part its season's rulebook fails", a.teams.every((t) => t.fitted.every((p) => compliance(nowBook, partById(p)!).status !== "illegal")));
  check("every car's spec inside its limits", a.teams.every((t) => JSON.stringify(sanitizeSpec(teamSpec(t))) === JSON.stringify(teamSpec(t))));
  check("money is never NaN", a.teams.every((t) => Number.isFinite(t.budgetK)));

  // The player protests a rival
  const target = a.teams.find((t) => !t.player && t.fitted.some((p) => partById(p)?.concept));
  if (target) {
    const pid = target.fitted.find((p) => partById(p)?.concept)!;
    const res = world.protest(a, target.id, pid);
    check("the player's protest is heard at once", res.ok && res.world.hearings[0].status === "ruled" && res.world.hearings[0].accuser === "player");
  }
  const notThere = a.teams.find((t) => !t.player && !t.fitted.includes("stall-vent"))!;
  const res2 = world.protest(a, notThere.id, "stall-vent");
  check("a protest against a part the car doesn't run is dismissed, the deposit kept", res2.ok && res2.world.hearings[0].outcome?.verdict === "legal" && player(res2.world).budgetK === player(a).budgetK - world.PROTEST_DEPOSIT_K);

  // ── The career round's store ──
  const info = { careerId: "car1", grid: ["x1", "x2", "x3"], gridKey: "s1", roundsPerSeason: 4, teamName: "Overline Racing" };
  const sw = techStore.loadTech(info);
  check("store: a world per career, dealt the grid", sw.teams.find((t) => !t.player)!.drivers.join() === "x1,x2");
  const rs = techStore.specsForRound(sw);
  check("store: specs by rival id", Object.keys(rs.specsById).sort().join() === "x1,x2,x3");
  const after1 = techStore.recordTechRound(info, 0, { circuit: "A", cars: [{ code: techStore.PLAYER_KEY, position: 1, bestLapMs: 70000, trapKmh: 300, dnf: false }, { code: "x1", position: 2, bestLapMs: 70500, trapKmh: 298, dnf: false }] });
  check("store: a round recorded once", after1.round === 1 && techStore.recordTechRound(info, 0, { circuit: "A", cars: [] }).round === 1);
  check("store: the player's points", after1.teams.find((t) => t.player)!.points === 25);
  const moved = techStore.loadTech({ ...info, grid: ["y1", "y2"], gridKey: "s2" });
  check("store: a new season's grid is dealt again, the cars kept", moved.teams.find((t) => !t.player)!.drivers.join() === "y1,y2" && moved.round === 1);

  // ── The race's brief: development and the Factory together, every rival's car, engineer mode ──
  {
    const { paddockBrief, devSpec } = await import("../../src/lib/paddock/paddock-race");
    store.set("overline.paddock", JSON.stringify({ car1: { v: 1, careerId: "car1", budgetK: 1000, reputation: 60, dev: { aero: 2, mechanical: 1, power: 2, reliability: 1 }, ledger: [], plays: [], plans: [], hearings: [], memos: {}, roundsSeen: 0, engineerMode: true } }));
    const g = techStore.loadTech(info);
    const me = g.teams.find((t) => t.player)!;
    me.fitted = ["pu-calibration", "rw-aeroelastic"];
    techStore.saveTech("car1", g);
    const b = paddockBrief("spa", "car1", { ...info, grid: ["y1", "y2"], gridKey: "s2" })!;
    const dev = devSpec({ aero: 2, mechanical: 1, power: 2, reliability: 1 });
    check("brief: the player's car carries development and the Factory's parts", Math.abs(b.playerSpec.powerMult - dev.powerMult * teamSpec(me).powerMult) < 1e-9 && !!b.playerSpec.rearWingFlex, JSON.stringify(b.playerSpec));
    check("brief: every rival's car by id", !!b.specsById.y1 && !!b.specsById.y2);
    check("brief: the grey area named for the briefing", b.parts.some((p) => p.grey && /Aeroelastic/.test(p.name)));
    check("brief: engineer mode carried", b.engineerMode === true);
  }

  console.log(`\n${passed} checks passed`);
}

const player = (w: { teams: { player: boolean; budgetK: number; projects: unknown[]; shelf: string[]; fitted: string[] }[] }) => w.teams.find((t) => t.player)! as never as import("../../src/lib/paddock/tech/constructors").Constructor;

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
