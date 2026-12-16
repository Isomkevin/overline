/**
 * The championship's constructors: the player's team and nine AI teams, each with a personality that decides how it
 * develops, spends, copies and protests. A personality is a set of numbers the utility AI reads (`decideDevelopment`,
 * `protestThreshold`), not a description: two teams with the same budget and staff still behave differently.
 *
 * - **Conservative**: conventional parts only, protests when the evidence is strong
 * - **Innovator**: chases concepts in the grey areas, rarely protests
 * - **Political Operator**: protests readily, lobbies the stewards, builds little of its own
 * - **Copycat**: copies what survived a hearing, never opens a gap itself
 * - **Aggressor**: concepts and risk, and protests rivals' concepts to keep them off its ground
 */
import { combineSpecs, NEUTRAL_SPEC, type CarPerformanceSpec } from "@/lib/sim/performance-spec";
import { partById, type Department } from "./parts";

export type Personality = "conservative" | "innovator" | "political" | "copycat" | "aggressor";

export const PERSONALITY: Record<Personality, { label: string; blurb: string; conceptAppetite: number; protestEagerness: number; copyAppetite: number; riskTolerance: number }> = {
  conservative: { label: "The Conservative", blurb: "Follows the rules to the letter and avoids controversy", conceptAppetite: 0, protestEagerness: 0.45, copyAppetite: 0, riskTolerance: 0.1 },
  innovator: { label: "The Innovator", blurb: "Constantly experiments with unconventional engineering", conceptAppetite: 0.8, protestEagerness: 0.2, copyAppetite: 0.1, riskTolerance: 0.6 },
  political: { label: "The Political Operator", blurb: "Uses protests and the stewards' room to win off the track", conceptAppetite: 0.15, protestEagerness: 0.9, copyAppetite: 0.4, riskTolerance: 0.3 },
  copycat: { label: "The Copycat", blurb: "Reverse-engineers whatever survives a hearing", conceptAppetite: 0.05, protestEagerness: 0.3, copyAppetite: 1, riskTolerance: 0.4 },
  aggressor: { label: "The Aggressor", blurb: "Pushes the boundaries and accepts the regulatory risk", conceptAppetite: 1, protestEagerness: 0.6, copyAppetite: 0.5, riskTolerance: 0.9 },
};

export interface Staff {
  aero: number;
  chassis: number;
  powertrain: number;
  /** The simulation department: how narrow its predictions' error bars are */
  simulation: number;
  /** The regulatory specialist: the defence in a hearing, the eye for a rival's trick */
  regulatory: number;
  /** The pit crew: how fast and how clean its stops are (sim/pit/pit-crew.ts) */
  pitcrew: number;
}

export interface Project {
  partId: string;
  /** Race weekends left */
  weeksLeft: number;
  startedRound: number;
  /** The simulation department's prediction when it was commissioned (s on a typical circuit, ±1σ) */
  predictedS?: number;
  predictedSigmaS?: number;
}

export interface Constructor {
  id: string;
  name: string;
  colour: string;
  personality: Personality;
  /** The player's team */
  player: boolean;
  budgetK: number;
  staff: Staff;
  /** The car's spec before any part (the team's starting strength) */
  baseSpec: CarPerformanceSpec;
  /** Parts fitted to the race car, one per slot */
  fitted: string[];
  /** Parts built and on the shelf, not fitted */
  shelf: string[];
  projects: Project[];
  /** Parts the stewards banned for this team */
  banned: string[];
  /** Its drivers' codes in the career's field */
  drivers: string[];
  points: number;
  /** 0-100: the stewards' trust (a team that keeps losing hearings gets less benefit of the doubt) */
  reputation: number;
  /** Public timing, per round raced: the team's best speed trap against the field's median (km/h) */
  trapHistory: { round: number; season: number; deltaKmh: number }[];
  /** The pit crew's drilling this round and its carry-over (0-0.25): practice stops in the garage add to it, a
   * round without practice lets it fade. Added to the crew's drill and, half of it, to its consistency */
  drill?: number;
  /** Practice stops run since the last round (the crew can be drilled a few times a weekend) */
  drillRuns?: number;
  /** The last practice stops, newest first */
  practiceLog?: { round: number; totalS: number; error: string | null }[];
  /** The player's team: its budget as last agreed with the Paddock's own ledger (the difference since is the world's income or costs) */
  syncedK?: number;
  /** Public timing, per round raced: the team's best lap against the field's median best (s, negative is quicker) */
  lapHistory?: { round: number; season: number; deltaS: number }[];
}

const TEAMS: { name: string; colour: string; personality: Personality }[] = [
  { name: "Halden Motorsport", colour: "#2b6cff", personality: "conservative" },
  { name: "Ardent Racing", colour: "#ff7a1a", personality: "innovator" },
  { name: "Vireo Grand Prix", colour: "#1fd1a0", personality: "political" },
  { name: "Kessler Werks", colour: "#c8c8c8", personality: "copycat" },
  { name: "Strata Corse", colour: "#e0213a", personality: "aggressor" },
  { name: "Novaline", colour: "#a66bff", personality: "conservative" },
  { name: "Brightwater Racing", colour: "#ffd21f", personality: "innovator" },
  { name: "Mistral Équipe", colour: "#5ad1ff", personality: "political" },
  { name: "Tamarind Racing", colour: "#ff5fa2", personality: "copycat" },
];

/** A seeded random number in 0..1 from a key */
export function seeded(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  h ^= h >>> 13;
  h = Math.imul(h, 0x5bd1e995);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

/**
 * The grid's constructors for a career: the player's team, then the AI teams, each given two of the field's drivers
 * in their order (the career's rivals); a field with fewer drivers leaves the last teams with one or none
 */
export function buildConstructors(seed: string, playerTeam: string, playerCode: string, rivalCodes: readonly string[]): Constructor[] {
  const rnd = (k: string) => seeded(`${seed}:${k}`);
  const staffOf = (k: string, base: number): Staff => {
    const lv = (d: string) => Math.max(1, Math.min(5, Math.round(base + (rnd(`${k}:${d}`) - 0.5) * 2)));
    return { aero: lv("aero"), chassis: lv("chassis"), powertrain: lv("pt"), simulation: lv("sim"), regulatory: lv("reg"), pitcrew: lv("pit") };
  };
  const strength = (k: string, s: number): CarPerformanceSpec => ({
    ...NEUTRAL_SPEC,
    // A stronger team starts with a slightly better car: up to 1.5% power, 2% drag, 2% downforce, 0.5% grip
    powerMult: 1 + 0.015 * s * rnd(`${k}:p`),
    dragMult: 1 - 0.02 * s * rnd(`${k}:d`),
    frontDownforceMult: 1 + 0.02 * s * rnd(`${k}:f`),
    rearDownforceMult: 1 + 0.02 * s * rnd(`${k}:r`),
    gripMult: 1 + 0.005 * s * rnd(`${k}:g`),
  });
  const out: Constructor[] = [
    {
      id: "player",
      name: playerTeam,
      colour: "#ccff00",
      personality: "innovator",
      player: true,
      budgetK: 2400,
      staff: { aero: 2, chassis: 2, powertrain: 2, simulation: 2, regulatory: 3, pitcrew: 2 },
      baseSpec: strength("player", 0.4),
      fitted: [],
      shelf: [],
      projects: [],
      banned: [],
      drivers: [playerCode],
      points: 0,
      reputation: 62,
      trapHistory: [],
    },
  ];
  TEAMS.forEach((t, i) => {
    const s = 1 - i / TEAMS.length; // the order of the list is the grid's pecking order at the start
    out.push({
      id: `t${i + 1}`,
      name: t.name,
      colour: t.colour,
      personality: t.personality,
      player: false,
      budgetK: Math.round(1800 + 1600 * s + 400 * rnd(`${t.name}:b`)),
      staff: staffOf(t.name, 1.5 + 2.5 * s),
      baseSpec: strength(t.name, s),
      fitted: [],
      shelf: [],
      projects: [],
      banned: [],
      drivers: rivalCodes.slice(i * 2, i * 2 + 2) as string[],
      points: 0,
      reputation: 55 + Math.round(20 * rnd(`${t.name}:rep`)),
      trapHistory: [],
    });
  });
  // Drivers beyond eighteen go to the teams in turn
  for (let i = TEAMS.length * 2; i < rivalCodes.length; i++) out[1 + ((i - TEAMS.length * 2) % TEAMS.length)].drivers.push(rivalCodes[i]);
  return out;
}

/** The car a team races: its base, then every fitted part's effect */
export function teamSpec(team: Constructor): CarPerformanceSpec {
  let spec = { ...team.baseSpec };
  for (const id of team.fitted) {
    const p = partById(id);
    if (p) spec = combineSpecs(spec, p.effect);
  }
  return spec;
}

/** Race weekends a part takes this team to build: its template's weeks, fewer with a strong department */
export function buildWeeks(team: Constructor, weeks: number, department: Department): number {
  const lv = department === "simulation" ? team.staff.simulation : team.staff[department];
  return Math.max(1, Math.round(weeks * (1.25 - 0.125 * lv)));
}

export function teamOfDriver(teams: readonly Constructor[], code: string): Constructor | undefined {
  return teams.find((t) => t.drivers.includes(code));
}

/**
 * A team's pit crew (sim/pit/pit-crew.ts): its pit-crew department's level (1-5) sets how good, the team's own seed how
 * the five skills spread around that. The same team and level give the same crew every round.
 */
/** The most drilling a crew carries, what one practice stop adds, how many a weekend, what a round keeps of it */
export const DRILL_MAX = 0.25;
export const DRILL_STEP = 0.05;
export const DRILL_RUNS_PER_ROUND = 3;
export const DRILL_KEPT = 0.6;

export function crewOf(team: Pick<Constructor, "id" | "staff" | "drill">, seed = ""): import("@/lib/sim/pit/pit-crew").CrewAttributes {
  const level = team.staff.pitcrew ?? 2;
  const quality = 0.12 + 0.17 * (Math.max(1, Math.min(5, level)) - 1) + 0.06;
  const r = (k: string) => seeded(`${seed}:${team.id}:crew:${k}`);
  const one = (k: string) => Math.max(0, Math.min(1, quality + (r(k) - 0.5) * 0.2));
  const drill = Math.max(0, Math.min(DRILL_MAX, team.drill ?? 0));
  const cap = (x: number) => Math.max(0, Math.min(1, x));
  return { wheels: one("w"), jacks: one("j"), consistency: cap(one("c") + drill / 2), release: one("r"), drilled: cap(one("d") + drill) };
}
