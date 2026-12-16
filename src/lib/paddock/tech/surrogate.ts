/**
 * The simulation department: a small learned model of how a car specification turns into lap time on a circuit,
 * fitted to the full physics' own headless laps (scripts/paddock/spec-sweep.ts, then fit-surrogate.ts). It is the
 * team's wind tunnel and CFD: it predicts a part's gain before money is spent on it, with an uncertainty.
 *
 * Its error is gameplay, not a bug. The race runs the real physics, so a part that looked good here can disappoint on
 * track; motorsport calls that correlation. A better simulation department (staff level) narrows the error bar the
 * team sees, never the physics.
 *
 * The model: Δt = lapS × Σ_j x_j · (β_j · f), with x the spec's changes (log multipliers, the flex's degrees) and f the
 * circuit's features (circuit-features.ts).
 */
import type { CarPerformanceSpec } from "@/lib/sim/performance-spec";
import type { CircuitFeatures } from "./circuit-features";
import { SURROGATE_FIT } from "./surrogate-fit";

export const SPEC_DIMS = ["drag", "front", "rear", "power", "grip", "flex"] as const;
export type SpecDim = (typeof SPEC_DIMS)[number];

export const FEATURE_NAMES = ["one", "straightShare", "longestStraightKm", "slowShare", "fastShare"] as const;

export interface SurrogateFit {
  /** Per spec dimension, one coefficient per feature */
  beta: Record<SpecDim, number[]>;
  /** Residual of the fit, as a fraction of the lap time (1σ) */
  residualFrac: number;
  rows: number;
  circuits: string[];
  fittedAt: string;
}

export function featureVector(f: CircuitFeatures): number[] {
  return [1, f.straightShare, f.longestStraightM / 1000, f.slowShare, f.fastShare];
}

export function specVector(spec: Partial<CarPerformanceSpec>): Record<SpecDim, number> {
  const ln = (v: number | undefined) => Math.log(v && v > 0 ? v : 1);
  const flex = spec.rearWingFlex;
  // A wing that starts bending lower bends for more of the lap: weight its degrees by where its range starts
  const flexX = flex ? flex.aoaDeltaDeg * Math.max(0.3, Math.min(1.6, (290 - flex.onsetKmh) / 110)) : 0;
  return {
    drag: ln(spec.dragMult),
    front: ln(spec.frontDownforceMult),
    rear: ln(spec.rearDownforceMult),
    power: ln(spec.powerMult),
    grip: ln(spec.gripMult),
    flex: flexX,
  };
}

export interface Prediction {
  /** Lap time change (s), negative is quicker */
  deltaS: number;
  /** 1σ of the prediction (s) */
  sigmaS: number;
  /** Per dimension, for the Technical Director's explanation */
  parts: Partial<Record<SpecDim, number>>;
}

/**
 * The predicted lap-time change of going from `from` to `to` on a circuit whose lap is about `lapS` seconds. The
 * department's level (1-5) sets the error bar it reports: level 1 doubles the fit's own residual, level 5 reports it
 */
export function predictDelta(
  from: Partial<CarPerformanceSpec>,
  to: Partial<CarPerformanceSpec>,
  features: CircuitFeatures,
  lapS: number,
  departmentLevel = 1,
  fit: SurrogateFit = SURROGATE_FIT
): Prediction {
  const f = featureVector(features);
  const a = specVector(from);
  const b = specVector(to);
  const parts: Partial<Record<SpecDim, number>> = {};
  let frac = 0;
  for (const d of SPEC_DIMS) {
    const dx = b[d] - a[d];
    if (dx === 0) continue;
    const k = fit.beta[d].reduce((s, c, i) => s + c * (f[i] ?? 0), 0);
    const v = dx * k * lapS;
    parts[d] = v;
    frac += dx * k;
  }
  const changed = Object.keys(parts).length;
  const levelMult = 2 - 0.25 * (Math.max(1, Math.min(5, departmentLevel)) - 1);
  const sigma = changed ? Math.max(0.004, fit.residualFrac * lapS * levelMult * Math.sqrt(changed)) : 0;
  return { deltaS: frac * lapS, sigmaS: sigma, parts };
}

/** A typical circuit for predictions before the next one is known: the middle of the generated circuits */
export const TYPICAL_CIRCUIT: CircuitFeatures = { lengthKm: 3.6, straightShare: 0.76, longestStraightM: 560, slowShare: 0.09, mediumShare: 0.07, fastShare: 0.08 };
