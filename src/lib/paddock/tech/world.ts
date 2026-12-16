/**
 * The Paddock's technical world: the constructors, the rulebook and its directives, the hearings and their precedents,
 * the sponsors and the news, advanced one race weekend at a time.
 *
 * It is pure data and pure functions, so it runs the same on the page, in a worker and in Node (the verify suite runs
 * whole seasons headless). Nothing here decides an outcome with a language model: development is utility AI over the
 * simulation department's predictions, rival intelligence reads public timing, hearings are decided by rules
 * (hearing.ts). The AI writes words about it all, elsewhere.
 *
 * A round's inputs are what happened on track: each car's finishing place, best lap and speed trap, from the real
 * race (a career round, paddock-race.ts) or from `simulateRound` (a background round, the verify suite).
 */
import { NEUTRAL_SPEC, type CarPerformanceSpec } from "@/lib/sim/performance-spec";
import { buildConstructors, buildWeeks, crewOf, DRILL_KEPT, DRILL_MAX, DRILL_RUNS_PER_ROUND, DRILL_STEP, PERSONALITY, seeded, teamOfDriver, teamSpec, type Constructor } from "./constructors";
import { crewErrorText, planService, type CrewAttributes, type ServicePlan } from "@/lib/sim/pit/pit-crew";
import { decideHearing, raceable, reasonsText, verdictLabel, type Evidence, type HearingOutcome, type Precedent } from "./hearing";
import { partById, PART_CATALOGUE, type Department, type PartTemplate } from "./parts";
import { baseRulebook, clauseById, rulebookFor, type Rulebook } from "./regulations";
import { compliance } from "./scrutineering";
import { predictDelta, TYPICAL_CIRCUIT, type Prediction } from "./surrogate";
import type { CircuitFeatures } from "./circuit-features";

export const POINTS = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];
export const PROTEST_DEPOSIT_K = 25;
export const STAFF_HIRE_K = (level: number) => 120 + 110 * level;

export interface TechHearing {
  id: string;
  season: number;
  round: number;
  clauseId: string;
  partId: string;
  /** The team running the part, and the team that protested */
  team: string;
  accuser: string;
  evidence: Evidence[];
  status: "pending" | "ruled";
  /** The defending team's choice: argue the letter of the rule, or withdraw the part before the hearing */
  defence?: "letter" | "withdraw";
  outcome?: Pick<HearingOutcome, "verdict" | "score" | "factors" | "disqualified" | "fineK" | "partBanned" | "repDelta" | "depositLostK"> & { directiveId?: string };
  /** The ruling's reasons as the game writes them (the AI can rewrite them, never the verdict) */
  reasons?: string;
}

export interface Sponsor {
  id: string;
  name: string;
  /** performance: pays on points; technology: likes innovation that survives; conservative: hates controversy */
  kind: "performance" | "technology" | "conservative";
  paymentK: number;
  /** 0-100; under 20 the sponsor leaves at the end of the round */
  happiness: number;
  active: boolean;
}

export interface NewsItem {
  season: number;
  round: number;
  kind: "development" | "protest" | "ruling" | "directive" | "season" | "sponsor" | "finance" | "copy" | "scrutineering";
  text: string;
  team?: string;
}

export interface PublicTiming {
  season: number;
  round: number;
  circuit: string;
  cars: { code: string; team: string; position: number; bestLapMs: number | null; trapKmh: number | null; dnf: boolean }[];
}

export interface TechWorld {
  v: 1;
  seed: string;
  season: number;
  /** Rounds raced this season */
  round: number;
  roundsPerSeason: number;
  book: Rulebook;
  teams: Constructor[];
  hearings: TechHearing[];
  precedents: Precedent[];
  sponsors: Sponsor[];
  news: NewsItem[];
  /** 0-1: how readily the stewards rule on intent (they tighten as directives pile up) */
  strictness: number;
  timing: PublicTiming[];
  /** Past seasons' constructors' tables */
  champions: { season: number; team: string; points: number }[];
  /** Points each team scored per round this season (a disqualification takes a round's points back) */
  roundPoints: Record<string, Record<string, number>>;
}

export interface WorldSetup {
  seed: string;
  playerTeam: string;
  playerCode: string;
  rivalCodes: readonly string[];
  roundsPerSeason: number;
}

export function createWorld(setup: WorldSetup): TechWorld {
  return {
    v: 1,
    seed: setup.seed,
    season: 1,
    round: 0,
    roundsPerSeason: Math.max(2, setup.roundsPerSeason),
    book: baseRulebook(1),
    teams: buildConstructors(setup.seed, setup.playerTeam, setup.playerCode, setup.rivalCodes),
    hearings: [],
    precedents: [],
    sponsors: [
      { id: "meridian", name: "Meridian Bank", kind: "conservative", paymentK: 70, happiness: 70, active: true },
      { id: "kestrel", name: "Kestrel Systems", kind: "technology", paymentK: 50, happiness: 60, active: true },
      { id: "volta", name: "Volta Energy", kind: "performance", paymentK: 40, happiness: 60, active: true },
    ],
    news: [{ season: 1, round: 0, kind: "season", text: `Season 1 opens under technical regulations ${"S1.0"}. Ten constructors, six clauses, and somewhere in them a gap.` }],
    strictness: 0.5,
    timing: [],
    champions: [],
    roundPoints: {},
  };
}

/** "an aeroelastic rear wing", "a stall vent" */
const aOrAn = (name: string) => `${/^[aeiou]/i.test(name) ? "an" : "a"} ${name.toLowerCase()}`;
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;
const player = (w: TechWorld) => w.teams.find((t) => t.player)!;
const teamById = (w: TechWorld, id: string) => w.teams.find((t) => t.id === id);
/** The rulebook in force this season: the base clauses with every directive effective by now */
export const bookNow = (w: TechWorld): Rulebook => rulebookFor(w.book, w.season);
const say = (w: TechWorld, kind: NewsItem["kind"], text: string, team?: string) => w.news.unshift({ season: w.season, round: w.round, kind, text, team });

// ── What goes on track ──

/** Every car's spec for a race: the player's team's car, and each AI driver's constructor's car by driver code */
/** Every car's pit crew for a career round: the player's team's, and each rival's by driver id (sim/pit/pit-crew.ts) */
export function raceCrews(w: TechWorld): { playerCrew: CrewAttributes; crews: Record<string, CrewAttributes> } {
  const crews: Record<string, CrewAttributes> = {};
  for (const t of w.teams) {
    if (t.player) continue;
    const c = crewOf(t, w.seed);
    for (const code of t.drivers) crews[code] = c;
  }
  return { playerCrew: crewOf(player(w), w.seed), crews };
}

export function raceSpecs(w: TechWorld): { playerSpec: CarPerformanceSpec; specs: Record<string, CarPerformanceSpec> } {
  const specs: Record<string, CarPerformanceSpec> = {};
  for (const t of w.teams) {
    if (t.player) continue;
    const s = teamSpec(t);
    for (const code of t.drivers) specs[code] = s;
  }
  return { playerSpec: teamSpec(player(w)), specs };
}

// ── The Factory (the player's decisions) ──

export interface ActionResult {
  world: TechWorld;
  ok: boolean;
  message: string;
}

/** The simulation department's prediction for fitting a part (against the car as it is now), on a circuit */
export function predictPart(w: TechWorld, teamId: string, partId: string, features: CircuitFeatures = TYPICAL_CIRCUIT, lapS = 75): Prediction | null {
  const team = teamById(w, teamId);
  const part = partById(partId);
  if (!team || !part) return null;
  const now = teamSpec(team);
  const after = teamSpec({ ...team, fitted: [...team.fitted.filter((id) => partById(id)?.slot !== part.slot), part.id] });
  return predictDelta(now, after, features, lapS, team.staff.simulation);
}

export function commission(w0: TechWorld, partId: string): ActionResult {
  const w = clone(w0);
  const me = player(w);
  const part = partById(partId);
  if (!part) return { world: w0, ok: false, message: "No such part" };
  if (me.projects.some((p) => p.partId === partId) || me.shelf.includes(partId) || me.fitted.includes(partId)) return { world: w0, ok: false, message: `${part.name} is already built or under way` };
  if (me.projects.length >= 2) return { world: w0, ok: false, message: "The factory is running two projects already" };
  if (me.budgetK < part.costK) return { world: w0, ok: false, message: `Not enough budget for the ${part.name}` };
  const check = raceable(bookNow(w), part, me.banned);
  if (!check.ok) return { world: w0, ok: false, message: check.reason! };
  const pred = predictPart(w, me.id, partId);
  me.budgetK -= part.costK;
  me.projects.push({ partId, weeksLeft: buildWeeks(me, part.weeks, part.department), startedRound: w.round, predictedS: pred?.deltaS, predictedSigmaS: pred?.sigmaS });
  say(w, "development", `${me.name} commissions the ${part.name} (€${part.costK}k).`, me.id);
  return { world: w, ok: true, message: `${part.name} commissioned: ready in ${me.projects[me.projects.length - 1].weeksLeft} race weekend(s)` };
}

export function fitPart(w0: TechWorld, partId: string): ActionResult {
  const w = clone(w0);
  const me = player(w);
  const part = partById(partId);
  if (!part || !me.shelf.includes(partId)) return { world: w0, ok: false, message: "That part isn't on the shelf" };
  const check = raceable(bookNow(w), part, me.banned);
  if (!check.ok) return { world: w0, ok: false, message: check.reason! };
  const replaced = me.fitted.filter((id) => partById(id)?.slot === part.slot);
  me.fitted = [...me.fitted.filter((id) => !replaced.includes(id)), partId];
  me.shelf = [...me.shelf.filter((id) => id !== partId), ...replaced];
  const status = compliance(bookNow(w), part).status;
  return { world: w, ok: true, message: `${part.name} fitted to the race car${status === "grey" ? ". Scrutineering passes it; the rivals may not" : ""}` };
}

export function unfitPart(w0: TechWorld, partId: string): ActionResult {
  const w = clone(w0);
  const me = player(w);
  if (!me.fitted.includes(partId)) return { world: w0, ok: false, message: "Not fitted" };
  me.fitted = me.fitted.filter((id) => id !== partId);
  me.shelf.push(partId);
  return { world: w, ok: true, message: `${partById(partId)?.name ?? partId} back on the shelf` };
}

export function hireStaff(w0: TechWorld, dept: keyof Constructor["staff"]): ActionResult {
  const w = clone(w0);
  const me = player(w);
  const lv = me.staff[dept];
  if (lv >= 5) return { world: w0, ok: false, message: "Already the best in the paddock" };
  const cost = STAFF_HIRE_K(lv);
  if (me.budgetK < cost) return { world: w0, ok: false, message: `Hiring costs €${cost}k` };
  me.budgetK -= cost;
  me.staff[dept] = lv + 1;
  say(w, "finance", `${me.name} hires a level ${lv + 1} ${dept} lead (€${cost}k).`, me.id);
  return { world: w, ok: true, message: `New ${dept} lead hired: level ${lv + 1}` };
}

/**
 * A practice stop in the garage: the crew runs a four-tyre stop on the race car as it would in the race (the same plan,
 * from the same attributes the race will use), and the drill counts: each one, up to a few a weekend, adds to the
 * crew's drill until the next round. Returns the stop's plan for the garage to act out
 */
export function practiceStop(w0: TechWorld, salt: string): ActionResult & { plan?: ServicePlan } {
  const w = clone(w0);
  const me = player(w);
  const runs = me.drillRuns ?? 0;
  const crew = crewOf(me, w.seed);
  const rng = (() => {
    let i = 0;
    return () => seeded(`${w.seed}:${w.season}:${w.round}:practice:${runs}:${salt}:${i++}`);
  })();
  const plan = planService(crew, { tyres: true, repairS: 0 }, rng);
  const error = plan.error ? crewErrorText(plan.error) : null;
  me.practiceLog = [{ round: w.round, totalS: plan.releaseS, error }, ...(me.practiceLog ?? [])].slice(0, 8);
  if (runs >= DRILL_RUNS_PER_ROUND) {
    return { world: w, ok: true, plan, message: `Practice stop ${plan.releaseS.toFixed(2)} s${error ? ` (${error})` : ""}. The crew has drilled enough this weekend.` };
  }
  me.drillRuns = runs + 1;
  me.drill = Math.min(DRILL_MAX, (me.drill ?? 0) + DRILL_STEP);
  return { world: w, ok: true, plan, message: `Practice stop ${plan.releaseS.toFixed(2)} s${error ? ` (${error})` : ""}. Drill ${Math.round((me.drill / DRILL_MAX) * 100)}%` };
}

// ── Public timing and rival intelligence ──

/** What the paddock can see of a team's car: its fitted parts plain enough to a camera, and its speed-trap jump */
export function observed(w: TechWorld, teamId: string): { parts: PartTemplate[]; trapJumpKmh: number } {
  const t = teamById(w, teamId);
  if (!t) return { parts: [], trapJumpKmh: 0 };
  const parts = t.fitted.map((id) => partById(id)!).filter((p) => p && p.visibility >= 0.3);
  return { parts, trapJumpKmh: trapJump(t, w.season) };
}

/** A team's latest speed-trap margin over the field against its own average before (km/h) */
function trapJump(t: Constructor, season: number): number {
  const h = t.trapHistory.filter((x) => x.season === season);
  if (h.length < 2) return h.length === 1 ? Math.max(0, h[0].deltaKmh - 0) : 0;
  const last = h[h.length - 1].deltaKmh;
  const before = h.slice(0, -1).reduce((a, x) => a + x.deltaKmh, 0) / (h.length - 1);
  return last - before;
}

/** A team's latest lap margin over the field against its own average before (s; positive: it found time) */
function lapGain(t: Constructor, season: number): number {
  const h = (t.lapHistory ?? []).filter((x) => x.season === season);
  if (h.length < 2) return 0;
  const before = h.slice(0, -1).reduce((a, x) => a + x.deltaS, 0) / (h.length - 1);
  return before - h[h.length - 1].deltaS;
}

/** Whether a part shows on the straights (less drag, a wing that bends) or in the corners (load, grip) */
const showsOnStraights = (p: PartTemplate) => (p.effect.dragMult ?? 1) < 1 || !!p.effect.rearWingFlex || (p.effect.powerMult ?? 1) > 1;

function evidenceFor(w: TechWorld, target: Constructor, part: PartTemplate, accuser: Constructor): Evidence[] {
  const ev: Evidence[] = [];
  if (showsOnStraights(part)) {
    const jump = trapJump(target, w.season);
    if (jump > 0.8) ev.push({ kind: "speed-trap", strength: Math.min(1, (jump - 0.8) / 4), summary: `Public timing: ${target.name}'s speed trap is up ${jump.toFixed(1)} km/h on its own average while its corner speeds did not drop.` });
  } else {
    const gain = lapGain(target, w.season);
    if (gain > 0.08) ev.push({ kind: "sector-times", strength: Math.min(1, (gain - 0.08) / 0.4), summary: `Public timing: ${target.name} found ${gain.toFixed(2)} s a lap in the corners with no change at the speed trap.` });
  }
  const eye = part.visibility * (0.5 + 0.1 * accuser.staff.regulatory);
  if (eye > 0.2) ev.push({ kind: "photo", strength: Math.min(1, eye), summary: `Pit-lane photographs of the ${part.name.toLowerCase()}.` });
  return ev;
}

/** A protest the player lodges against a rival's part (a deposit; the evidence is what public timing and cameras show) */
export function protest(w0: TechWorld, targetTeamId: string, partId: string): ActionResult {
  const w = clone(w0);
  const me = player(w);
  const target = teamById(w, targetTeamId);
  const part = partById(partId);
  if (!target || !part || target.player) return { world: w0, ok: false, message: "Nothing to protest" };
  if (me.budgetK < PROTEST_DEPOSIT_K) return { world: w0, ok: false, message: `A protest needs a €${PROTEST_DEPOSIT_K}k deposit` };
  if (w.hearings.some((h) => h.team === target.id && h.partId === partId && h.season === w.season)) return { world: w0, ok: false, message: "That part has had its hearing this season" };
  me.budgetK -= PROTEST_DEPOSIT_K;
  const clauseId = part.concept?.clauseId ?? compliance(bookNow(w), part).clauseId ?? w.book.clauses[0].id;
  const runs = target.fitted.includes(partId);
  const h: TechHearing = {
    id: `H${w.season}-${w.round}-${target.id}-${part.id}`,
    season: w.season,
    round: w.round,
    clauseId,
    partId: part.id,
    team: target.id,
    accuser: me.id,
    evidence: runs ? evidenceFor(w, target, part, me) : [],
    status: "pending",
  };
  w.hearings.unshift(h);
  say(w, "protest", `${me.name} protests ${target.name}'s ${part.name} under ${clauseId}.`, me.id);
  if (!runs) {
    // The car doesn't run it: dismissed on sight
    h.status = "ruled";
    h.outcome = { verdict: "legal", score: 0, factors: [{ name: "Not on the car", weight: -1, detail: `${target.name} does not run ${aOrAn(part.name)}.` }], disqualified: false, fineK: 0, partBanned: false, repDelta: -3, depositLostK: PROTEST_DEPOSIT_K };
    h.reasons = `The Stewards find that ${target.name}'s car does not carry ${aOrAn(part.name)}. The protest is dismissed and the deposit kept.`;
    me.reputation = Math.max(0, me.reputation - 3);
    say(w, "ruling", `Stewards dismiss ${me.name}'s protest: ${target.name} runs no ${part.name.toLowerCase()}.`, me.id);
    return { world: w, ok: true, message: "Protest dismissed at once: they don't run it" };
  }
  ruleHearing(w, h, target.staff.regulatory / 5);
  return { world: w, ok: true, message: `Stewards' decision: ${verdictLabel(h.outcome!.verdict)}` };
}

/** The player's answer to a protest against their car: argue the letter of the rule, or withdraw the part */
export function defend(w0: TechWorld, hearingId: string, choice: "letter" | "withdraw"): ActionResult {
  const w = clone(w0);
  const h = w.hearings.find((x) => x.id === hearingId);
  const me = player(w);
  if (!h || h.status !== "pending" || h.team !== me.id) return { world: w0, ok: false, message: "No pending hearing of yours" };
  h.defence = choice;
  if (choice === "withdraw") {
    h.status = "ruled";
    me.fitted = me.fitted.filter((id) => id !== h.partId);
    me.shelf = me.shelf.filter((id) => id !== h.partId);
    me.reputation = Math.max(0, me.reputation - 1);
    const part = partById(h.partId)!;
    h.outcome = { verdict: "legal", score: 0, factors: [{ name: "Withdrawn", weight: 0, detail: `${me.name} withdrew the ${part.name.toLowerCase()} before the hearing.` }], disqualified: false, fineK: 0, partBanned: false, repDelta: -1, depositLostK: 0 };
    h.reasons = `${me.name} withdrew the ${part.name.toLowerCase()} before the hearing. No ruling; the protest's deposit is returned.`;
    const acc = teamById(w, h.accuser);
    if (acc) acc.budgetK += PROTEST_DEPOSIT_K;
    say(w, "ruling", `${me.name} withdraws the ${part.name} rather than defend it.`, me.id);
    return { world: w, ok: true, message: "Part withdrawn. No ruling" };
  }
  // The specialist's level, and arguing the letter: the team's best case
  ruleHearing(w, h, Math.min(1, me.staff.regulatory / 5 + 0.15));
  return { world: w, ok: true, message: `Stewards' decision: ${verdictLabel(h.outcome!.verdict)}` };
}

function ruleHearing(w: TechWorld, h: TechHearing, defence: number): void {
  const book = rulebookFor(w.book, w.season);
  const clause = clauseById(book, h.clauseId);
  const part = partById(h.partId);
  const team = teamById(w, h.team);
  const acc = teamById(w, h.accuser);
  if (!clause || !part || !team || !acc) return;
  const o = decideHearing(
    { id: h.id, season: w.season, round: w.round, clause, part, team: team.name, accuser: acc.name, evidence: h.evidence, precedents: w.precedents, strictness: w.strictness, defence },
    book
  );
  h.status = "ruled";
  h.outcome = { verdict: o.verdict, score: o.score, factors: o.factors, disqualified: o.disqualified, fineK: o.fineK, partBanned: o.partBanned, repDelta: o.repDelta, depositLostK: o.depositLostK, directiveId: o.directive?.id };
  h.reasons = reasonsText({ clause, part, team: team.name, accuser: acc.name }, o);
  team.budgetK -= o.fineK;
  team.reputation = Math.max(0, Math.min(100, team.reputation + o.repDelta));
  if (o.depositLostK === 0 && h.accuser) acc.budgetK += PROTEST_DEPOSIT_K;
  if (o.partBanned) {
    if (!team.banned.includes(part.id)) team.banned.push(part.id);
    team.fitted = team.fitted.filter((id) => id !== part.id);
    team.shelf = team.shelf.filter((id) => id !== part.id);
  }
  if (o.disqualified) {
    const pts = w.roundPoints[`${w.season}:${h.round}`]?.[team.id] ?? 0;
    team.points = Math.max(0, team.points - pts);
    if (pts) say(w, "ruling", `${team.name} loses its ${pts} points from round ${h.round}.`, team.id);
  }
  w.precedents.push({ hearingId: h.id, clauseId: clause.id, season: w.season, verdict: o.verdict, team: team.id, partId: part.id });
  say(w, "ruling", `Stewards on ${team.name}'s ${part.name} (${clause.id}): ${verdictLabel(o.verdict)}.`, team.id);
  if (o.directive) {
    w.book = { ...w.book, directives: [...w.book.directives, o.directive] };
    say(w, "directive", `Technical directive ${o.directive.id}: ${o.directive.title}. In force from season ${o.directive.effectiveSeason}. The paddock knows who opened the gap: ${team.name}.`, team.id);
    w.strictness = Math.min(0.9, w.strictness + 0.04);
  }
  // Sponsors read the ruling
  if (team.player) {
    for (const s of w.sponsors.filter((x) => x.active)) {
      if (s.kind === "conservative") s.happiness += o.verdict === "legal" ? 2 : o.verdict === "legal-until-directive" ? -6 : -15;
      if (s.kind === "technology") s.happiness += o.verdict === "legal-until-directive" ? 10 : o.partBanned ? -4 : 2;
    }
  }
}

// ── The race weekend ──

export interface RoundResult {
  circuit: string;
  features?: CircuitFeatures;
  cars: { code: string; position: number; bestLapMs: number | null; trapKmh: number | null; dnf: boolean }[];
}

/** One race weekend done: points and money, public timing, the AI teams' intelligence and protests, the factories' work */
export function advanceRound(w0: TechWorld, result: RoundResult): TechWorld {
  const w = clone(w0);
  w.round += 1;
  // The crew's drilling fades between weekends unless it practises again
  for (const t of w.teams) if (t.player) {
    t.drill = Math.max(0, (t.drill ?? 0) * DRILL_KEPT);
    t.drillRuns = 0;
  }
  const key = `${w.season}:${w.round}`;
  w.roundPoints[key] = {};
  // Points and prize money, per car to its constructor
  const timing: PublicTiming = { season: w.season, round: w.round, circuit: result.circuit, cars: [] };
  for (const c of [...result.cars].sort((a, b) => a.position - b.position)) {
    const t = teamOfDriver(w.teams, c.code);
    if (!t) continue;
    const pts = c.dnf ? 0 : (POINTS[c.position - 1] ?? 0);
    t.points += pts;
    w.roundPoints[key][t.id] = (w.roundPoints[key][t.id] ?? 0) + pts;
    // The player's prize money is the Paddock's own (paddock-state.ts catchUp): paid once, there
    if (!t.player) t.budgetK += c.dnf ? 0 : Math.max(0, 90 - 6 * (c.position - 1));
    timing.cars.push({ ...c, team: t.id });
  }
  w.timing = [timing, ...w.timing].slice(0, 30);
  // Speed traps: each team's best against the field's median
  const traps = timing.cars.map((c) => c.trapKmh).filter((x): x is number => x !== null && Number.isFinite(x));
  const median = traps.length ? [...traps].sort((a, b) => a - b)[Math.floor(traps.length / 2)] : 0;
  const bests = timing.cars.map((c) => c.bestLapMs).filter((x): x is number => x !== null && Number.isFinite(x) && x > 0);
  const lapMedian = bests.length ? [...bests].sort((a, b) => a - b)[Math.floor(bests.length / 2)] : 0;
  for (const t of w.teams) {
    const mine = timing.cars.filter((c) => c.team === t.id && c.trapKmh !== null).map((c) => c.trapKmh as number);
    if (mine.length && median) t.trapHistory.push({ round: w.round, season: w.season, deltaKmh: Math.round((Math.max(...mine) - median) * 10) / 10 });
    t.trapHistory = t.trapHistory.slice(-40);
    const laps = timing.cars.filter((c) => c.team === t.id && c.bestLapMs).map((c) => c.bestLapMs as number);
    if (laps.length && lapMedian) t.lapHistory = [...(t.lapHistory ?? []), { round: w.round, season: w.season, deltaS: Math.round((Math.min(...laps) - lapMedian) / 10) / 100 }].slice(-40);
  }
  // Sponsors pay, and react to the result
  const me = player(w);
  const myBest = Math.min(...timing.cars.filter((c) => c.team === me.id).map((c) => c.position), 99);
  for (const s of w.sponsors.filter((x) => x.active)) {
    me.budgetK += s.paymentK;
    if (s.kind === "performance") s.happiness += myBest <= 3 ? 6 : myBest <= 8 ? 1 : -4;
    s.happiness = Math.max(0, Math.min(100, s.happiness));
    if (s.happiness < 20) {
      s.active = false;
      say(w, "sponsor", `${s.name} ends its deal with ${me.name}.`, me.id);
    }
  }
  // Protests against the player left undefended for a round are argued on the letter of the rule
  for (const h of w.hearings.filter((x) => x.status === "pending" && x.team === me.id && x.round < w.round)) ruleHearing(w, h, Math.min(1, me.staff.regulatory / 5 + 0.15));
  rivalIntelligence(w);
  factories(w);
  if (w.round >= w.roundsPerSeason) endSeason(w);
  w.news = w.news.slice(0, 120);
  return w;
}

/** Every AI team reads public timing and the pit lane, and protests what it suspects, by its personality */
function rivalIntelligence(w: TechWorld): void {
  for (const target of w.teams) {
    for (const pid of target.fitted) {
      const part = partById(pid);
      if (!part?.concept) continue;
      if (w.hearings.some((h) => h.team === target.id && h.partId === pid && h.season === w.season)) continue;
      let filed = false;
      const accusers = w.teams.filter((a) => !a.player && a.id !== target.id).sort((a, b) => PERSONALITY[b.personality].protestEagerness - PERSONALITY[a.personality].protestEagerness);
      for (const a of accusers) {
        if (filed || a.budgetK < PROTEST_DEPOSIT_K + 100) continue;
        // A team running the same trick keeps quiet about it
        if (a.fitted.includes(pid)) continue;
        const ev = evidenceFor(w, target, part, a);
        const strength = ev.reduce((m, e) => Math.max(m, e.strength), 0);
        const eager = PERSONALITY[a.personality].protestEagerness;
        const roll = seeded(`${w.seed}:${w.season}:${w.round}:${a.id}:${target.id}:${pid}`);
        if (strength < 0.15 || strength * (0.6 + 0.8 * eager) < 0.35 + 0.3 * roll) continue;
        a.budgetK -= PROTEST_DEPOSIT_K;
        const h: TechHearing = {
          id: `H${w.season}-${w.round}-${target.id}-${pid}`,
          season: w.season,
          round: w.round,
          clauseId: part.concept.clauseId,
          partId: pid,
          team: target.id,
          accuser: a.id,
          evidence: ev,
          status: "pending",
        };
        w.hearings.unshift(h);
        say(w, "protest", `${a.name} protests ${target.name}'s ${part.name} under ${part.concept.clauseId}: ${ev.map((e) => e.summary).join(" ")}`, a.id);
        filed = true;
        // AI teams' hearings are heard at once; the player gets to choose a defence first
        if (!target.player) ruleHearing(w, h, (target.staff.regulatory / 5) * 0.85);
      }
    }
  }
}

/** The factories work a weekend: projects advance, finished parts are fitted (AI) or shelved (player), and AI teams
 * choose their next project by utility */
function factories(w: TechWorld): void {
  const book = rulebookFor(w.book, w.season);
  const nextBook = rulebookFor(w.book, w.season + 1);
  for (const t of w.teams) {
    for (const p of t.projects) p.weeksLeft -= 1;
    const done = t.projects.filter((p) => p.weeksLeft <= 0);
    t.projects = t.projects.filter((p) => p.weeksLeft > 0);
    for (const p of done) {
      const part = partById(p.partId);
      if (!part) continue;
      if (t.player) {
        t.shelf.push(part.id);
        say(w, "development", `${part.name} is built and on the shelf. Fit it in the Factory.`, t.id);
      } else if (raceable(book, part, t.banned).ok) {
        t.fitted = [...t.fitted.filter((id) => partById(id)?.slot !== part.slot), part.id];
        if (part.concept) say(w, "development", `${t.name} arrives with something new at the ${part.department === "aero" ? "rear of the car" : "garage"}. The paddock is looking.`, t.id);
      }
    }
    if (t.player || t.projects.length) continue;
    const choice = chooseProject(w, t, book, nextBook);
    // Nothing worth building, and money in the bank: a better lead for the weakest department
    if (!choice && t.budgetK > 2500) {
      const dept = (["aero", "chassis", "powertrain", "simulation", "regulatory", "pitcrew"] as const).reduce((a, b) => (t.staff[b] < t.staff[a] ? b : a));
      if (t.staff[dept] < 5) {
        t.budgetK -= STAFF_HIRE_K(t.staff[dept]);
        t.staff[dept] += 1;
      }
    }
    if (choice) {
      t.budgetK -= choice.costK;
      t.projects.push({ partId: choice.id, weeksLeft: buildWeeks(t, choice.weeks, choice.department as Department), startedRound: w.round });
      const copied = w.precedents.some((pr) => pr.partId === choice.id && (pr.verdict === "legal-until-directive" || pr.verdict === "legal") && pr.team !== t.id);
      if (copied) say(w, "copy", `${t.name} is building its own ${choice.name.toLowerCase()}, after the stewards let one race.`, t.id);
    }
  }
}

/** An AI team's next project: the best predicted gain per euro, through its personality, among parts it may race */
function chooseProject(w: TechWorld, t: Constructor, book: Rulebook, nextBook: Rulebook): PartTemplate | null {
  const pers = PERSONALITY[t.personality];
  const reserve = 250;
  let best: { part: PartTemplate; score: number } | null = null;
  for (const part of PART_CATALOGUE) {
    if (t.fitted.includes(part.id) || t.banned.includes(part.id)) continue;
    if (part.costK + reserve > t.budgetK) continue;
    if (!raceable(book, part, t.banned).ok) continue;
    const remaining = w.roundsPerSeason - w.round;
    // A concept the next season's rulebook closes is worth only the rounds left
    const closesNext = !raceable(nextBook, part, t.banned).ok;
    if (closesNext && remaining < 3) continue;
    const pred = predictPart(w, t.id, part.id);
    if (!pred || pred.deltaS >= 0) continue;
    let score = -pred.deltaS / part.costK;
    if (part.concept) {
      const survived = w.precedents.some((pr) => pr.partId === part.id && (pr.verdict === "legal-until-directive" || pr.verdict === "legal"));
      const appetite = Math.max(pers.conceptAppetite, survived ? pers.copyAppetite : 0);
      if (appetite <= 0.05) continue;
      score *= 0.6 + 1.6 * appetite;
      // A clause the stewards have already ruled against scares the cautious
      const ruledAgainst = w.precedents.some((pr) => pr.clauseId === part.concept!.clauseId && (pr.verdict === "banned-prospective" || pr.verdict === "illegal-disqualified"));
      if (ruledAgainst) score *= pers.riskTolerance;
      if (closesNext) score *= remaining / w.roundsPerSeason;
    }
    // A little of each team's own taste, seeded: two teams with the same numbers still choose differently
    score *= 0.85 + 0.3 * seeded(`${w.seed}:${t.id}:${part.id}`);
    if (!best || score > best.score) best = { part, score };
  }
  return best?.part ?? null;
}

function endSeason(w: TechWorld): void {
  const table = [...w.teams].sort((a, b) => b.points - a.points);
  w.champions.push({ season: w.season, team: table[0].id, points: table[0].points });
  say(w, "season", `${table[0].name} are constructors' champions of season ${w.season} with ${table[0].points} points.`, table[0].id);
  // The Federation's prize fund, by the table
  table.forEach((t, i) => (t.budgetK += Math.max(300, 1600 - 140 * i)));
  w.season += 1;
  w.round = 0;
  const book = rulebookFor(w.book, w.season);
  w.book = { ...w.book, season: w.season, version: book.version };
  const newly = w.book.directives.filter((d) => d.effectiveSeason === w.season);
  say(w, "season", `Season ${w.season} opens under regulations ${book.version}.${newly.length ? ` New this year: ${newly.map((d) => d.title).join("; ")}.` : ""}`);
  // Parts the new rulebook makes illegal come off every car
  for (const t of w.teams) {
    t.points = 0;
    for (const id of [...t.fitted]) {
      const part = partById(id)!;
      if (!raceable(book, part, t.banned).ok) {
        t.fitted = t.fitted.filter((x) => x !== id);
        say(w, "scrutineering", `${t.name}'s ${part.name} fails the new ${part.concept?.clauseId ?? ""} test and comes off the car.`, t.id);
      }
    }
    t.trapHistory = [];
    t.lapHistory = [];
  }
  w.roundPoints = {};
}

// ── A background round (headless seasons, the demo, the verify suite) ──

/**
 * A race weekend without the physics: each car's lap from its constructor's spec through the simulation department's
 * model, its driver's pace and a seeded spread; the speed trap from power, drag and the wing's flex. For seasons run
 * in the background and the checks, never for a career round (those come from the real race)
 */
export function simulateRound(w: TechWorld, circuit: string, features: CircuitFeatures, lapS: number, drivers: readonly { code: string; pace: number }[]): RoundResult {
  const rows = drivers.map((d) => {
    const t = teamOfDriver(w.teams, d.code);
    const spec = t ? teamSpec(t) : { ...NEUTRAL_SPEC };
    const delta = predictDelta(NEUTRAL_SPEC, spec, features, lapS).deltaS;
    const noise = (seeded(`${w.seed}:${w.season}:${w.round}:${d.code}`) - 0.5) * 0.6;
    const lap = lapS + delta + (1 - d.pace) * lapS * 0.4 + noise;
    const flexKmh = spec.rearWingFlex ? spec.rearWingFlex.aoaDeltaDeg * 0.7 * (features.longestStraightM / 600) : 0;
    const trap = 300 * Math.cbrt(spec.powerMult / spec.dragMult) + flexKmh + (seeded(`${w.seed}:${w.round}:${d.code}:trap`) - 0.5) * 0.4;
    return { code: d.code, lap, trap };
  });
  rows.sort((a, b) => a.lap - b.lap);
  return {
    circuit,
    features,
    cars: rows.map((r, i) => ({ code: r.code, position: i + 1, bestLapMs: Math.round(r.lap * 1000), trapKmh: Math.round(r.trap * 10) / 10, dnf: false })),
  };
}

/** The constructors' table now */
export function table(w: TechWorld): Constructor[] {
  return [...w.teams].sort((a, b) => b.points - a.points);
}
