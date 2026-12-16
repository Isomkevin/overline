/**
 * The race plan as the race can run it: the strategist's plan (a title such as "One stop, soft → medium, box lap 12",
 * the game's own or an AI's) read into stints the pit wall can follow, and written back when the pit wall changes it.
 *
 * Laps count from 1. A stop "on lap N" is made at the end of lap N: the car is called in during lap N.
 */
export type PlanCompound = "soft" | "medium" | "hard" | "intermediate" | "wet";

export interface RacePlan {
  title: string;
  startCompound: PlanCompound;
  stops: { lap: number; compound: PlanCompound }[];
  /** Where it came from: adopted in the Paddock, or changed at the pit wall (and on which lap) */
  source: "paddock" | "pit-wall";
  changedOnLap?: number;
}

const COMPOUND_WORDS: [RegExp, PlanCompound][] = [
  [/\bsoft(s)?\b/g, "soft"],
  [/\bmedium(s)?\b/g, "medium"],
  [/\bhard(s)?\b/g, "hard"],
  [/\binter(mediate)?s?\b/g, "intermediate"],
  [/\bwet(s)?\b/g, "wet"],
];

const NUMBER: Record<string, number> = { no: 0, zero: 0, one: 1, two: 2, three: 3, four: 4 };

/** The compounds a plan's text names, in the order it names them */
function compoundsIn(text: string): PlanCompound[] {
  const hits: { at: number; c: PlanCompound }[] = [];
  for (const [re, c] of COMPOUND_WORDS) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) hits.push({ at: m.index, c });
  }
  return hits.sort((a, b) => a.at - b.at).map((h) => h.c);
}

/** A plan's text read into stints for a race of `laps` laps; null when it says nothing a race could follow */
export function parsePlan(title: string, laps: number): RacePlan | null {
  const t = title.toLowerCase();
  const named = compoundsIn(t);
  const boxLaps = [...t.matchAll(/\blaps? (\d{1,3})\b/g)].map((m) => Number(m[1])).filter((n) => n >= 1 && n < laps);
  const countWord = t.match(/\b(no|zero|one|two|three|four|\d)[- ]stops?\b/);
  let stops = countWord ? (NUMBER[countWord[1]] ?? Number(countWord[1])) : boxLaps.length || Math.max(0, named.length - 1);
  if (!Number.isFinite(stops)) stops = 0;
  if (!named.length && !stops) return null;
  const throughout = /\bthroughout\b|\ball race\b|\bto the flag\b/.test(t) && named.length <= 1;
  const stintCompounds: PlanCompound[] = [];
  for (let i = 0; i <= stops; i++) {
    stintCompounds.push(throughout ? (named[0] ?? "medium") : (named[i] ?? named[named.length - 1] ?? (i === 0 ? "medium" : "soft")));
  }
  // where each stop falls: the laps the plan names, the rest shared out evenly
  const at: number[] = [];
  for (let i = 0; i < stops; i++) at.push(boxLaps[i] ?? Math.max(1, Math.round(((i + 1) * laps) / (stops + 1))));
  at.sort((a, b) => a - b);
  return {
    title,
    startCompound: stintCompounds[0],
    stops: at.map((lap, i) => ({ lap: Math.min(laps - 1, Math.max(1, lap)), compound: stintCompounds[i + 1] })),
    source: "paddock",
  };
}

/** The plan in a few words, as the Paddock writes it: "One stop, soft → medium, box lap 12" */
export function planTitle(p: Pick<RacePlan, "startCompound" | "stops">): string {
  const n = p.stops.length;
  if (!n) return `No stop, ${p.startCompound}s to the flag`;
  const count = ["No stop", "One stop", "Two stops", "Three stops", "Four stops"][n] ?? `${n} stops`;
  const chain = [p.startCompound, ...p.stops.map((s) => s.compound)].join(" → ");
  return `${count}, ${chain}, box lap${n > 1 ? "s" : ""} ${p.stops.map((s) => s.lap).join(", ")}`;
}

/** The stop the plan still has to make, given the stops made so far */
export function nextPlannedStop(p: RacePlan | null | undefined, stopsMade: number): { lap: number; compound: PlanCompound; index: number } | null {
  if (!p) return null;
  const s = p.stops[stopsMade];
  return s ? { ...s, index: stopsMade } : null;
}

/** The plan with its next stop moved to `lap` (and its tyre set to `compound`), as the pit wall changed it */
export function movePlannedStop(p: RacePlan, stopsMade: number, lap: number, compound: PlanCompound, onLap: number, laps: number): RacePlan {
  const stops = p.stops.map((s) => ({ ...s }));
  const i = Math.min(stopsMade, stops.length);
  const l = Math.max(onLap, Math.min(laps - 1, Math.round(lap)));
  if (i < stops.length) stops[i] = { lap: l, compound };
  else stops.push({ lap: l, compound });
  // later stops keep their order behind the one moved
  for (let k = i + 1; k < stops.length; k++) stops[k].lap = Math.max(stops[k].lap, stops[k - 1].lap + 2);
  const next = { ...p, stops: stops.filter((s) => s.lap < laps), source: "pit-wall" as const, changedOnLap: onLap };
  return { ...next, title: planTitle(next) };
}
