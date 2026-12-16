/**
 * The Factory's catalogue: the parts a constructor can design, what each does to the car (a CarPerformanceSpec
 * change, applied in the physics), and what scrutineering can measure on it (`design`).
 *
 * Conventional parts are legal by construction. Concepts (`concept`) sit in a clause's grey area: each passes the
 * clause's published test but breaks its intent, and a hearing decides what that is worth. The effects are the sizes
 * the measurement spike showed move lap time above the AI's lap-to-lap noise on the full physics
 * (docs/paddock-spike.md): aero changes of 3% and more, power of 2%, grip of 1%.
 */
import type { CarPerformanceSpec } from "@/lib/sim/performance-spec";

export type Department = "aero" | "chassis" | "powertrain" | "simulation";

/** What scrutineering sees of a part: the quantities the clauses' tests measure */
export interface PartDesign {
  /** Rear wing: deflection under the static test load (mm) and its angle change at speed (deg) */
  staticDeflectionMm?: number;
  aoaChangeAtSpeedDeg?: number;
  /** Floor: bodywork below the reference plane outside the diffuser (mm) and whether it is a second deck in the diffuser */
  belowPlaneMm?: number;
  secondDeck?: boolean;
  /** A part moving relative to the sprung car while it runs (count), and whether the driver works an airflow channel */
  movingParts?: number;
  driverOperatedDuct?: boolean;
  /** Ballast: undeclared mass (kg), and whether some of it moves on springs */
  undeclaredBallastKg?: number;
  movingBallast?: boolean;
  /** Engine: torque delivered with the pedal closed (fraction of the maximum) */
  offThrottleTorque?: number;
  /** Steering: toe change the column makes (deg) */
  toeFromColumnDeg?: number;
}

export interface PartTemplate {
  id: string;
  name: string;
  department: Department;
  /** One line for the Technical Director's memo */
  summary: string;
  costK: number;
  /** Race weekends to design and build at department level 1 (fewer with better staff) */
  weeks: number;
  /** The change to the car (multipliers multiply onto the car's spec) */
  effect: Partial<CarPerformanceSpec>;
  design: PartDesign;
  /** A concept in a clause's grey area: the clause, and what the trick is */
  concept?: { clauseId: string; trick: string; inspiredBy: string };
  /** Parts replaced when this is fitted (same slot) */
  slot: string;
  /** 0-1: how plainly a rival's camera in the pit lane sees it (a wing, a floor) or doesn't (a map, a sprung mass) */
  visibility: number;
}

/** A legal design's measurements: nothing for any test to find */
const CLEAN: PartDesign = {
  staticDeflectionMm: 3.1,
  aoaChangeAtSpeedDeg: 0.2,
  belowPlaneMm: 0,
  secondDeck: false,
  movingParts: 0,
  driverOperatedDuct: false,
  undeclaredBallastKg: 0,
  movingBallast: false,
  offThrottleTorque: 0.02,
  toeFromColumnDeg: 0,
};

export const PART_CATALOGUE: PartTemplate[] = [
  // ── Conventional development ──
  {
    id: "fw-outwash",
    name: "Outwash front wing",
    department: "aero",
    summary: "More front load and a cleaner wake down the sides",
    costK: 260,
    weeks: 2,
    effect: { frontDownforceMult: 1.03 },
    design: CLEAN,
    slot: "front-wing",
    visibility: 0.9,
  },
  {
    id: "rw-low-drag",
    name: "Low-drag rear wing",
    department: "aero",
    summary: "A shallower main plane: less drag, a little less rear load",
    costK: 240,
    weeks: 2,
    effect: { dragMult: 0.97, rearDownforceMult: 0.985 },
    design: CLEAN,
    slot: "rear-wing",
    visibility: 0.9,
  },
  {
    id: "rw-high-load",
    name: "High-load rear wing",
    department: "aero",
    summary: "More rear load for the slow circuits, at a cost in drag",
    costK: 220,
    weeks: 2,
    effect: { rearDownforceMult: 1.04, dragMult: 1.015 },
    design: CLEAN,
    slot: "rear-wing",
    visibility: 0.9,
  },
  {
    id: "floor-v2",
    name: "Floor edge revision",
    department: "aero",
    summary: "Sealed floor edges: downforce at both ends for little drag",
    costK: 420,
    weeks: 3,
    effect: { frontDownforceMult: 1.03, rearDownforceMult: 1.03, dragMult: 1.005 },
    design: CLEAN,
    slot: "floor",
    visibility: 0.5,
  },
  {
    id: "susp-kinematics",
    name: "Suspension kinematics package",
    department: "chassis",
    summary: "New uprights and geometry: more mechanical grip everywhere",
    costK: 380,
    weeks: 3,
    effect: { gripMult: 1.01 },
    design: CLEAN,
    slot: "suspension",
    visibility: 0.3,
  },
  {
    id: "pu-calibration",
    name: "Power unit calibration",
    department: "powertrain",
    summary: "Combustion and torque maps reworked: about 2% more power",
    costK: 450,
    weeks: 3,
    effect: { powerMult: 1.02 },
    design: CLEAN,
    slot: "pu-map",
    visibility: 0,
  },
  {
    id: "cooling-tight",
    name: "Tight cooling bodywork",
    department: "aero",
    summary: "Smaller inlets: less drag where the circuit runs cool",
    costK: 160,
    weeks: 1,
    effect: { dragMult: 0.985 },
    design: CLEAN,
    slot: "cooling",
    visibility: 0.7,
  },
  // ── Concepts in the grey areas ──
  {
    id: "rw-aeroelastic",
    name: "Aeroelastic rear wing",
    department: "aero",
    summary: "Stiff under the static test, it bends back at speed: less drag on the straights",
    costK: 520,
    weeks: 3,
    effect: { rearWingFlex: { onsetKmh: 180, fullKmh: 290, aoaDeltaDeg: 5 } },
    design: { ...CLEAN, staticDeflectionMm: 4.6, aoaChangeAtSpeedDeg: 5 },
    concept: { clauseId: "T3.4", trick: "The laminate is stiff against a vertical load at rest and twists under the airflow's load at speed. The test is static; the bend is not.", inspiredBy: "flexible wings" },
    slot: "rear-wing",
    visibility: 0.35,
  },
  {
    id: "floor-stepped-exit",
    name: "Stepped floor exit",
    department: "aero",
    summary: "A second diffuser deck in the step the wording never pinned down",
    costK: 640,
    weeks: 4,
    effect: { rearDownforceMult: 1.06, frontDownforceMult: 1.02, dragMult: 1.01 },
    design: { ...CLEAN, secondDeck: true, belowPlaneMm: 0 },
    concept: { clauseId: "T3.7", trick: "The step between the reference plane and the floor is 'part of the diffuser', so a second deck fits inside it without any bodywork below the plane.", inspiredBy: "double diffusers" },
    slot: "floor",
    visibility: 0.6,
  },
  {
    id: "stall-vent",
    name: "Cockpit stall vent",
    department: "aero",
    summary: "A channel the driver covers on the straights to stall the rear wing",
    costK: 480,
    weeks: 3,
    effect: { dragMult: 0.965, rearDownforceMult: 0.99 },
    design: { ...CLEAN, movingParts: 0, driverOperatedDuct: true },
    concept: { clauseId: "T3.15", trick: "Nothing moves: the driver's knee closes a hole in the cockpit and the air does the rest. The clause bans moving parts, not air.", inspiredBy: "the stall duct" },
    slot: "airflow",
    visibility: 0.15,
  },
  {
    id: "nose-ballast",
    name: "Tuned nose ballast",
    department: "chassis",
    summary: "A sprung mass in the nose that damps the front over bumps and kerbs",
    costK: 300,
    weeks: 2,
    effect: { gripMult: 1.012 },
    design: { ...CLEAN, movingBallast: true, undeclaredBallastKg: 0 },
    concept: { clauseId: "T4.2", trick: "The ballast is declared and bolted in, as the clause asks. It says nothing about the mass moving inside its housing.", inspiredBy: "mass dampers" },
    slot: "ballast",
    visibility: 0,
  },
  {
    id: "overrun-blowing",
    name: "Overrun energy blowing",
    department: "powertrain",
    summary: "The engine keeps firing off the throttle to blow the diffuser in the corners",
    costK: 560,
    weeks: 3,
    effect: { rearDownforceMult: 1.04, powerMult: 0.995 },
    design: { ...CLEAN, offThrottleTorque: 0.04 },
    concept: { clauseId: "T5.9", trick: "The map is homologated and the torque on the crankshaft stays under 5% off the throttle: the gas goes to the floor, not the wheels.", inspiredBy: "off-throttle exhaust blowing" },
    slot: "pu-map",
    visibility: 0.2,
  },
  {
    id: "toe-column",
    name: "Toe-adjust steering column",
    department: "chassis",
    summary: "Push the wheel to cut front toe on the straights, pull it back for the corners",
    costK: 420,
    weeks: 3,
    effect: { dragMult: 0.99, gripMult: 1.004 },
    design: { ...CLEAN, toeFromColumnDeg: 0.4 },
    concept: { clauseId: "T10.3", trick: "The column moves fore and aft, not round: the steering still 'only acts on the steering angle' as the wheel turns.", inspiredBy: "dual-axis steering" },
    slot: "steering",
    visibility: 0.25,
  },
];

export const partById = (id: string): PartTemplate | undefined => PART_CATALOGUE.find((p) => p.id === id);

export const concepts = (): PartTemplate[] => PART_CATALOGUE.filter((p) => p.concept);
export const conventional = (): PartTemplate[] => PART_CATALOGUE.filter((p) => !p.concept);
