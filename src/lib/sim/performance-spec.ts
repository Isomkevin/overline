/**
 * A car's performance specification: what the Paddock's engineering puts into the physics, per car.
 *
 * Every field is a change to a quantity the vehicle physics already computes (VehiclePhysics.applyAero, the engine
 * torque, the tyre grip), so an upgrade bought in the Paddock changes the car on track and nothing else: there is no
 * hidden "performance score". A neutral spec (`NEUTRAL_SPEC`) leaves the car exactly as it was.
 *
 * - `dragMult`: the car's whole drag area (wings, floor, bodywork, cooling) scaled
 * - `frontDownforceMult` / `rearDownforceMult`: the front wing's and the rear wing's lift, and the body / map lift at
 *   that axle (the floor takes the mean of the two)
 * - `powerMult`: the combustion engine's torque (the ERS is regulated separately and untouched)
 * - `gripMult`: mechanical grip, every tyre's friction (suspension and weight-distribution work, in effect)
 * - `rearWingFlex`: an aeroelastic rear wing. Stiff at rest (the static load test passes), it bends back as the
 *   speed rises: its angle of attack falls by `aoaDeltaDeg` between `onsetKmh` and `fullKmh`, so its downforce and
 *   its drag fall together on the straights, through the wing's own lift and drag tables
 */
export interface RearWingFlex {
  /** Speed at which the wing starts to bend (km/h) */
  onsetKmh: number;
  /** Speed at which it reaches its full deflection (km/h) */
  fullKmh: number;
  /** Angle of attack lost at full deflection (degrees, positive: less angle) */
  aoaDeltaDeg: number;
}

export interface CarPerformanceSpec {
  dragMult: number;
  frontDownforceMult: number;
  rearDownforceMult: number;
  powerMult: number;
  gripMult: number;
  rearWingFlex?: RearWingFlex | null;
}

export const NEUTRAL_SPEC: Readonly<CarPerformanceSpec> = Object.freeze({
  dragMult: 1,
  frontDownforceMult: 1,
  rearDownforceMult: 1,
  powerMult: 1,
  gripMult: 1,
  rearWingFlex: null,
});

/** Hard limits: a spec outside them is a bug, not an upgrade (clamped, never trusted) */
export const SPEC_LIMITS = {
  dragMult: [0.8, 1.2],
  frontDownforceMult: [0.8, 1.2],
  rearDownforceMult: [0.8, 1.2],
  powerMult: [0.9, 1.1],
  gripMult: [0.95, 1.05],
  flexAoaDeltaDeg: [0, 8],
} as const;

const clamp = (v: number, lo: number, hi: number) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : 1);

/** A spec made safe for the physics: every multiplier inside its limits, a flex with a sane speed range */
export function sanitizeSpec(spec: Partial<CarPerformanceSpec> | null | undefined): CarPerformanceSpec {
  if (!spec) return { ...NEUTRAL_SPEC };
  const L = SPEC_LIMITS;
  const flex = spec.rearWingFlex;
  return {
    dragMult: clamp(spec.dragMult ?? 1, L.dragMult[0], L.dragMult[1]),
    frontDownforceMult: clamp(spec.frontDownforceMult ?? 1, L.frontDownforceMult[0], L.frontDownforceMult[1]),
    rearDownforceMult: clamp(spec.rearDownforceMult ?? 1, L.rearDownforceMult[0], L.rearDownforceMult[1]),
    powerMult: clamp(spec.powerMult ?? 1, L.powerMult[0], L.powerMult[1]),
    gripMult: clamp(spec.gripMult ?? 1, L.gripMult[0], L.gripMult[1]),
    rearWingFlex:
      flex && Number.isFinite(flex.onsetKmh) && Number.isFinite(flex.fullKmh) && flex.fullKmh > flex.onsetKmh && flex.aoaDeltaDeg > 0
        ? { onsetKmh: Math.max(0, flex.onsetKmh), fullKmh: flex.fullKmh, aoaDeltaDeg: Math.min(L.flexAoaDeltaDeg[1], flex.aoaDeltaDeg) }
        : null,
  };
}

export function isNeutralSpec(spec: CarPerformanceSpec | null | undefined): boolean {
  if (!spec) return true;
  return (
    spec.dragMult === 1 &&
    spec.frontDownforceMult === 1 &&
    spec.rearDownforceMult === 1 &&
    spec.powerMult === 1 &&
    spec.gripMult === 1 &&
    !spec.rearWingFlex
  );
}

/** The rear wing's lost angle of attack at an air speed (m/s): a smoothstep from onset to full deflection */
export function flexAoaLossDeg(flex: RearWingFlex | null | undefined, airSpeedMs: number): number {
  if (!flex) return 0;
  const kmh = Math.abs(airSpeedMs) * 3.6;
  if (kmh <= flex.onsetKmh) return 0;
  if (kmh >= flex.fullKmh) return flex.aoaDeltaDeg;
  const t = (kmh - flex.onsetKmh) / (flex.fullKmh - flex.onsetKmh);
  return flex.aoaDeltaDeg * t * t * (3 - 2 * t);
}

/**
 * The deflection a static load test sees: the wing at rest, loaded by `loadN` on its tip. A flexing wing is built
 * stiff in the direction the test pushes (that is the trick), so it deflects no more than a legal one: the test is
 * blind to how it behaves at speed.
 */
export function staticWingDeflectionMm(flex: RearWingFlex | null | undefined, loadN: number, stiffnessNPerMm = 200): number {
  // The tuned laminate is as stiff as the legal wing against a static, vertical load
  void flex;
  return Math.max(0, loadN) / stiffnessNPerMm;
}

/**
 * The deflection on track at a speed, as an onboard camera or a moving-load test would see it (mm at the wing tip):
 * the legal wing's elastic bend plus the flex's rotation about its pivot (≈ 9 mm per degree on a 520 mm chord)
 */
export function dynamicWingDeflectionMm(flex: RearWingFlex | null | undefined, speedKmh: number, legalStiffnessNPerMm = 200): number {
  const downforceN = 0.5 * 1.2 * (speedKmh / 3.6) ** 2 * 0.95 * 0.35; // a rear wing's share of the load at that speed
  const elastic = downforceN / legalStiffnessNPerMm / 4;
  return elastic + flexAoaLossDeg(flex, speedKmh / 3.6) * 9;
}

/** Two specs combined: multipliers multiply, the stronger flex is kept */
export function combineSpecs(a: CarPerformanceSpec, b: Partial<CarPerformanceSpec>): CarPerformanceSpec {
  return sanitizeSpec({
    dragMult: a.dragMult * (b.dragMult ?? 1),
    frontDownforceMult: a.frontDownforceMult * (b.frontDownforceMult ?? 1),
    rearDownforceMult: a.rearDownforceMult * (b.rearDownforceMult ?? 1),
    powerMult: a.powerMult * (b.powerMult ?? 1),
    gripMult: a.gripMult * (b.gripMult ?? 1),
    rearWingFlex:
      b.rearWingFlex && (!a.rearWingFlex || b.rearWingFlex.aoaDeltaDeg > a.rearWingFlex.aoaDeltaDeg) ? b.rearWingFlex : a.rearWingFlex ?? null,
  });
}
