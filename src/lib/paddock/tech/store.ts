/**
 * The technical world's save, one per career (`overline.paddock.tech`), beside the Paddock's own save: what the race
 * needs from it (every car's spec), and what a career round gives back to it (the classification and the speed traps).
 *
 * A career's drivers are its rivals' ids (stable across the codes a player's own code can change); the race maps them
 * to the codes on track. The player's car is `PLAYER_KEY`.
 */
import { updatePaddockSave } from "../paddock-save-io";
import type { CarPerformanceSpec } from "@/lib/sim/performance-spec";
import type { CareerRun } from "@/lib/career/career-state";
import { advanceRound, createWorld, raceCrews, raceSpecs, simulateRound, type RoundResult, type TechWorld } from "./world";
import type { CrewAttributes } from "@/lib/sim/pit/pit-crew";
import type { CircuitFeatures } from "./circuit-features";
import { TYPICAL_CIRCUIT } from "./surrogate";

export const TECH_KEY = "overline.paddock.tech";
/** The player's car in the world's driver lists */
export const PLAYER_KEY = "ME";

type Saved = Record<string, TechWorld & { gridKey?: string; roundsRecorded?: number[] }>;

function readAll(): Saved {
  try {
    const raw = localStorage.getItem(TECH_KEY);
    return raw ? (JSON.parse(raw) as Saved) : {};
  } catch {
    return {};
  }
}

function writeAll(all: Saved): void {
  try {
    localStorage.setItem(TECH_KEY, JSON.stringify(all));
  } catch {}
}

export interface GridInfo {
  careerId: string;
  /** The season's grid, rivals' ids in the career's order */
  grid: readonly string[];
  /** Changes when the career moves to a new season or series: the grid is dealt to the constructors again */
  gridKey: string;
  roundsPerSeason: number;
  teamName: string;
}

export type SavedWorld = Saved[string];

/** The career's grid as the technical world deals it to the constructors (null: no season under way) */
export function paddockGridOf(run: Pick<CareerRun, "id" | "season">): GridInfo | null {
  const season = run.season;
  if (!season) return null;
  return {
    careerId: run.id,
    grid: season.grid,
    gridKey: `${season.seriesId}:${season.attempt}:${season.grid.join(",")}`,
    roundsPerSeason: season.settings.circuits.length,
    teamName: "Overline Racing",
  };
}

/** The career's technical world, made on first use and kept in step with the career's grid */
export function loadTech(info: GridInfo): SavedWorld {
  const all = readAll();
  let w = all[info.careerId];
  if (!w || w.v !== 1) {
    w = { ...createWorld({ seed: info.careerId, playerTeam: info.teamName, playerCode: PLAYER_KEY, rivalCodes: info.grid, roundsPerSeason: info.roundsPerSeason }), gridKey: info.gridKey, roundsRecorded: [] };
    all[info.careerId] = w;
    writeAll(all);
    return w;
  }
  // A world saved before the pit-crew department: every team gets one (the player's at 2, a rival's at its engineers' level)
  if (w.teams.some((t) => t.staff.pitcrew === undefined)) {
    for (const t of w.teams) {
      if (t.staff.pitcrew === undefined) t.staff.pitcrew = t.player ? 2 : Math.max(1, Math.min(5, Math.round((t.staff.chassis + t.staff.powertrain) / 2)));
    }
    all[info.careerId] = w;
    writeAll(all);
  }
  if (w.gridKey !== info.gridKey) {
    w = { ...dealGrid(w, info.grid), gridKey: info.gridKey, roundsPerSeason: Math.max(2, info.roundsPerSeason), roundsRecorded: [] };
    all[info.careerId] = w;
    writeAll(all);
  }
  // the money as the one account has it
  const b = ledgerBudget(info.careerId);
  if (b !== null) w = { ...w, teams: w.teams.map((t) => (t.player ? { ...t, budgetK: b, syncedK: b } : t)) };
  return w;
}

/**
 * One account: the Paddock's ledger (paddock-state.ts) holds the team's money; the world keeps a mirror. Whatever the
 * world earned or spent since the two last agreed (its prize fund, sponsors, fines, deposits, a decision taken in the
 * world) is booked in the ledger as it is saved, and the mirror set to the ledger's budget. Where the career has no
 * Paddock save yet, the world's figure stands until it has one.
 */
function bookInLedger(careerId: string, w: SavedWorld, label = "Federation: prize fund, sponsors, fines"): SavedWorld {
  const me = w.teams.find((t) => t.player);
  if (!me) return w;
  const delta = Math.round(me.budgetK - (me.syncedK ?? me.budgetK));
  let budgetK: number | null = null;
  updatePaddockSave(careerId, (s) => {
    if (delta) {
      s.budgetK += delta;
      s.ledger.unshift({ at: Date.now(), who: "you", text: label, amountK: delta });
    }
    budgetK = s.budgetK;
    return delta ? s : null;
  });
  if (budgetK === null) {
    // no change to write: the ledger's budget as it stands
    budgetK = ledgerBudget(careerId);
  }
  if (budgetK === null) return w;
  const b = budgetK;
  return { ...w, teams: w.teams.map((t) => (t.player ? { ...t, budgetK: b, syncedK: b } : t)) };
}

/** The ledger's budget for a career, or null when it has no Paddock save */
function ledgerBudget(careerId: string): number | null {
  let b: number | null = null;
  updatePaddockSave(careerId, (s) => {
    b = s.budgetK;
    return null;
  });
  return b;
}

export function saveTech(careerId: string, w: SavedWorld): void {
  const all = readAll();
  all[careerId] = bookInLedger(careerId, w);
  writeAll(all);
}

export function resetTech(careerId: string): void {
  const all = readAll();
  delete all[careerId];
  writeAll(all);
}

/** A new grid dealt to the AI constructors, two each in order; the teams keep their cars, staff and money */
function dealGrid<T extends TechWorld>(w: T, grid: readonly string[]): T {
  const teams = w.teams.map((t) => ({ ...t, drivers: t.player ? t.drivers : [] }));
  const ai = teams.filter((t) => !t.player);
  grid.forEach((id, i) => {
    const t = ai[Math.floor(i / 2) % ai.length];
    t.drivers.push(id);
  });
  return { ...w, teams };
}

/** Every car's pit crew for a career round: the player's, and each rival's by id */
export function crewsForRound(w: TechWorld): { playerCrew: CrewAttributes; crewsById: Record<string, CrewAttributes> } {
  const { playerCrew, crews } = raceCrews(w);
  return { playerCrew, crewsById: crews };
}

/** Every car's spec for a career round: the player's, and each rival's by id */
export function specsForRound(w: TechWorld): { playerSpec: CarPerformanceSpec; specsById: Record<string, CarPerformanceSpec> } {
  const { playerSpec, specs } = raceSpecs(w);
  return { playerSpec, specsById: specs };
}

/**
 * A career round raced: its classification (rivals by id, the player as `PLAYER_KEY`) goes into the world once, and
 * the world advances a weekend. Returns the world after it
 */
export function recordTechRound(info: GridInfo, roundIndex: number, result: RoundResult): SavedWorld {
  const w = loadTech(info);
  if (w.roundsRecorded?.includes(roundIndex)) return w;
  const next: SavedWorld = { ...advanceRound(w, result), gridKey: w.gridKey, roundsRecorded: [...(w.roundsRecorded ?? []), roundIndex] };
  saveTech(info.careerId, next);
  return loadTech(info);
}

/**
 * The demo's world, for the Paddock shown with no career under way: a few rounds already run in the background so
 * there is a grid, a rumour and a ruling to look at
 */
export function loadDemoTech(teamName: string): SavedWorld {
  const all = readAll();
  const saved = all.demo;
  if (saved?.v === 1) return saved;
  const w: SavedWorld = { ...demoWorld(teamName), gridKey: "demo", roundsRecorded: [] };
  all.demo = w;
  writeAll(all);
  return w;
}

const DEMO_GRID = Array.from({ length: 18 }, (_, i) => `demo${i}`);
const DEMO_DRIVERS = [{ code: PLAYER_KEY, pace: 0.955 }, ...DEMO_GRID.map((code, i) => ({ code, pace: 0.976 - i * 0.0025 }))];
const DEMO_CIRCUITS: [string, CircuitFeatures][] = [
  ["Okayama", { ...TYPICAL_CIRCUIT, straightShare: 0.72, longestStraightM: 520 }],
  ["Spielberg", { ...TYPICAL_CIRCUIT, straightShare: 0.8, longestStraightM: 690 }],
  ["Watkins Glen", { ...TYPICAL_CIRCUIT, straightShare: 0.77, longestStraightM: 640 }],
  ["Rwanda", { ...TYPICAL_CIRCUIT }],
];

/** One demo round raced in the background (the demo has no career to race it) */
export function demoRound<T extends TechWorld>(w: T): T {
  const [name, f] = DEMO_CIRCUITS[(w.season * 8 + w.round) % DEMO_CIRCUITS.length];
  return { ...w, ...advanceRound(w, simulateRound(w, name, f, 75, DEMO_DRIVERS)) };
}

/** A demo world seven rounds in: a season's first rumours, protests, rulings and a directive to look at */
export function demoWorld(teamName: string, rounds = 7): TechWorld {
  let w = createWorld({ seed: "demo", playerTeam: teamName, playerCode: PLAYER_KEY, rivalCodes: DEMO_GRID, roundsPerSeason: 8 });
  for (let i = 0; i < rounds; i++) w = demoRound(w);
  return w;
}
