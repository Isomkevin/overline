/**
 * The Paddock's technical regulations: every clause as data, in three parts.
 *
 * - **Intent**: what the rule is trying to prevent, in words.
 * - **Test**: what scrutineering actually measures (a static load on the wing, the floor's step against the reference
 *   plane...), as a kind and its parameters. `scrutineering.ts` runs it on a part's design, deterministically.
 * - **Tolerance**: how much the test allows.
 *
 * A loophole is a design that passes the test while breaking the intent, or that sits where the clause says nothing.
 * The rulebook is versioned: a hearing's technical directive adds a new test or closes a gap from the next season
 * (`amend`), and a clause never changes under a race already run.
 *
 * Everything is fictional: the championship, its governing body (the Federation) and its clause numbers. The grey
 * areas are inspired by real ones from motorsport history (flexible wings, double diffusers, the stall duct, mass
 * dampers, off-throttle exhaust blowing, dual-axis steering), never named.
 */

export type TestKind =
  /** A load hung on the wing tip with the car at rest; deflection measured */
  | "static-load"
  /** The same load applied while the wing is buffeted at speed (a moving-load rig): what a directive adds */
  | "moving-load"
  /** The floor's surfaces measured against the reference plane; a step under the plane is only defined at the exit */
  | "reference-plane"
  /** Movable aerodynamic devices: any part that moves relative to the car while it is running */
  | "moving-aero"
  /** Ballast: its mass is fixed to the survival cell, and declared */
  | "ballast"
  /** Engine maps: the throttle-to-torque maps homologated for the race */
  | "engine-map"
  /** The steering: it may act on the front wheels' steering angle only */
  | "steering"
  /** A technical directive's check: the design does what the directive now names and forbids */
  | "directive-check";

export interface ClauseTest {
  kind: TestKind;
  /** The test's parameters (the load, the measuring points...), shown to the player */
  params: Record<string, number | string | boolean>;
  /** What the test allows (in the test's own unit) */
  tolerance: number;
  unit: string;
}

export interface TechClause {
  id: string;
  title: string;
  /** What the clause says, as the rulebook prints it */
  text: string;
  intent: string;
  tests: ClauseTest[];
  /**
   * How explicitly the wording covers what it means to prevent, 0-1: 1 leaves no room. A hearing weighs it against a
   * design that passes the tests but breaks the intent
   */
  clarity: number;
  /** The season it came in, and the directives that amended it */
  since: number;
  amendedBy: string[];
}

/** A technical directive: the Federation's answer to an exploit, effective from a season */
export interface TechDirective {
  id: string;
  clauseId: string;
  title: string;
  text: string;
  /** Drafted after this hearing */
  fromHearing: string;
  issuedSeason: number;
  effectiveSeason: number;
  /** What it changes: a test added to the clause, and the clause's clarity raised */
  addsTest?: ClauseTest;
  clarityTo?: number;
  /** Who opened the gap it closes: the world remembers */
  openedBy: string;
}

export interface Rulebook {
  /** e.g. "S1.0", "S2.3": the season and the directives in force */
  version: string;
  season: number;
  clauses: TechClause[];
  directives: TechDirective[];
}

/** The first season's technical regulations */
export function baseRulebook(season = 1): Rulebook {
  const clauses: TechClause[] = [
    {
      id: "T3.4",
      title: "Rear wing rigidity",
      text: "The rear wing assembly must be rigidly secured to the car and may not deflect more than 5 mm under a 500 N load applied vertically at the tip of each endplate.",
      intent: "No part of the rear wing may bend or move to change its aerodynamic behaviour while the car is running.",
      tests: [{ kind: "static-load", params: { loadN: 500, point: "endplate tip", car: "at rest" }, tolerance: 5, unit: "mm" }],
      clarity: 0.45,
      since: 1,
      amendedBy: [],
    },
    {
      id: "T3.7",
      title: "Floor and reference plane",
      text: "All parts of the floor lying more than 50 mm from the car's centreline must be above the reference plane. Between the rear wheel centreline and the rear of the car, no bodywork may be below the reference plane except the diffuser.",
      intent: "One single diffuser, its expansion limited by the reference plane, sets the floor's downforce.",
      tests: [{ kind: "reference-plane", params: { offsetFromCentreMm: 50, zone: "rear axle to car end" }, tolerance: 0, unit: "mm below plane" }],
      clarity: 0.4,
      since: 1,
      amendedBy: [],
    },
    {
      id: "T3.15",
      title: "Movable aerodynamic devices",
      text: "Any specific part of the car influencing its aerodynamic performance must be rigidly secured and remain immobile with respect to the sprung part of the car. The overtaking flap is the only exception.",
      intent: "The driver may not change the car's aerodynamics while it runs, except through the overtaking flap.",
      tests: [{ kind: "moving-aero", params: { inspect: "moving parts in contact with the airflow" }, tolerance: 0, unit: "moving parts" }],
      clarity: 0.55,
      since: 1,
      amendedBy: [],
    },
    {
      id: "T4.2",
      title: "Ballast",
      text: "Ballast may be used provided it is secured in such a way that tools are required for its removal. It must be declared at scrutineering.",
      intent: "Ballast is dead weight that sets the car's mass and balance, nothing more.",
      tests: [{ kind: "ballast", params: { check: "secured, declared" }, tolerance: 0, unit: "undeclared kg" }],
      clarity: 0.35,
      since: 1,
      amendedBy: [],
    },
    {
      id: "T5.9",
      title: "Engine maps",
      text: "Only the engine maps homologated before the season may be used in the race. The torque demand must follow the driver's throttle pedal.",
      intent: "The engine makes power when the driver asks for it, and is not used to blow the bodywork.",
      tests: [{ kind: "engine-map", params: { check: "torque follows pedal on homologated maps" }, tolerance: 0.05, unit: "torque fraction off-throttle" }],
      clarity: 0.5,
      since: 1,
      amendedBy: [],
    },
    {
      id: "T10.3",
      title: "Steering",
      text: "The steering system may only act on the steering angle of the front wheels. It must be operated by the driver's steering wheel.",
      intent: "The steering steers. It does not set the suspension's alignment while the car runs.",
      tests: [{ kind: "steering", params: { check: "only the steering angle changes with the wheel's rotation" }, tolerance: 0, unit: "deg of toe from the column" }],
      clarity: 0.5,
      since: 1,
      amendedBy: [],
    },
  ];
  return { version: `S${season}.0`, season, clauses, directives: [] };
}

/** The rulebook in force for a season: directives effective by then applied, in the order they were issued */
export function rulebookFor(book: Rulebook, season: number): Rulebook {
  const clauses = book.clauses.map((c) => ({ ...c, tests: [...c.tests], amendedBy: [...c.amendedBy] }));
  const inForce = book.directives.filter((d) => d.effectiveSeason <= season).sort((a, b) => a.issuedSeason - b.issuedSeason || a.id.localeCompare(b.id));
  for (const d of inForce) {
    const c = clauses.find((x) => x.id === d.clauseId);
    if (!c) continue;
    if (d.addsTest && !c.tests.some((t) => t.kind === d.addsTest!.kind)) c.tests.push(d.addsTest);
    if (d.clarityTo !== undefined) c.clarity = Math.max(c.clarity, d.clarityTo);
    if (!c.amendedBy.includes(d.id)) c.amendedBy.push(d.id);
  }
  return { ...book, season, clauses, version: `S${season}.${inForce.length}` };
}

export function clauseById(book: Rulebook, id: string): TechClause | undefined {
  return book.clauses.find((c) => c.id === id);
}

/** A directive drafted to close what a design exposed (the regulator's answer; its words can be rewritten by the AI) */
export function draftDirective(
  clause: TechClause,
  opts: { hearingId: string; season: number; openedBy: string; designLabel: string }
): TechDirective {
  const id = `TD-${opts.season}-${clause.id.replace(/\W/g, "")}`;
  const base = { id, clauseId: clause.id, fromHearing: opts.hearingId, issuedSeason: opts.season, effectiveSeason: opts.season + 1, openedBy: opts.openedBy };
  switch (clause.tests[0]?.kind) {
    case "static-load":
      return {
        ...base,
        title: `${clause.id}: moving-load test for rear wings`,
        text: `From next season the rear wing is also loaded on a moving rig: its angle may not change by more than 0.5° under the load it carries at 300 km/h. Prompted by the ${opts.designLabel}.`,
        addsTest: { kind: "moving-load", params: { equivalentSpeedKmh: 300, measured: "wing angle change" }, tolerance: 0.5, unit: "deg" },
        clarityTo: 0.85,
      };
    case "reference-plane":
      return {
        ...base,
        title: `${clause.id}: one continuous diffuser surface`,
        addsTest: { kind: "directive-check", params: { directive: id }, tolerance: 0, unit: "breaches of the directive" },
        text: `From next season the diffuser must be one continuous surface: any step, hole or second deck in it is bodywork below the reference plane. Prompted by the ${opts.designLabel}.`,
        clarityTo: 0.9,
      };
    case "moving-aero":
      return {
        ...base,
        title: `${clause.id}: no driver-operated airflow`,
        addsTest: { kind: "directive-check", params: { directive: id }, tolerance: 0, unit: "breaches of the directive" },
        text: `From next season no duct, vent or channel may be opened, closed or fed by the driver to change the car's aerodynamics. Prompted by the ${opts.designLabel}.`,
        clarityTo: 0.9,
      };
    case "ballast":
      return {
        ...base,
        title: `${clause.id}: ballast may not move`,
        addsTest: { kind: "directive-check", params: { directive: id }, tolerance: 0, unit: "breaches of the directive" },
        text: `From next season ballast must be fixed relative to the survival cell: no part of it may move, spring or oscillate. Prompted by the ${opts.designLabel}.`,
        clarityTo: 0.95,
      };
    case "engine-map":
      return {
        ...base,
        title: `${clause.id}: off-throttle torque limited`,
        addsTest: { kind: "directive-check", params: { directive: id }, tolerance: 0, unit: "breaches of the directive" },
        text: `From next season, with the pedal closed the engine may deliver no more than 10% of its torque. Prompted by the ${opts.designLabel}.`,
        clarityTo: 0.9,
      };
    case "steering":
    default:
      return {
        ...base,
        title: `${clause.id}: steering acts on steering angle only`,
        addsTest: { kind: "directive-check", params: { directive: id }, tolerance: 0, unit: "breaches of the directive" },
        text: `From next season no adjustment of the suspension's alignment may be made through the steering column while the car runs. Prompted by the ${opts.designLabel}.`,
        clarityTo: 0.9,
      };
  }
}
