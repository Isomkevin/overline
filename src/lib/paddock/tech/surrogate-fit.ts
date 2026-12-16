/**
 * The simulation department's fitted coefficients: written by scripts/paddock/fit-surrogate.ts from the measurement
 * spike's headless runs (data/paddock/sweep.jsonl). Do not edit by hand; run the sweep and the fit again.
 */
import type { SurrogateFit } from "./surrogate";

export const SURROGATE_FIT: SurrogateFit = {
  "beta": {
    "drag": [
      0.06851,
      -0.08138,
      0.04802,
      -0.13267,
      0.37974
    ],
    "front": [
      -0.05931,
      0.07127,
      -0.02022,
      -0.00099,
      0.02696
    ],
    "rear": [
      -0.01314,
      0.00156,
      0.0016,
      0.02273,
      0.01811
    ],
    "power": [
      -0.16191,
      0.06463,
      -0.06829,
      0.27265,
      -0.36826
    ],
    "grip": [
      -0.09378,
      -0.0422,
      0.02241,
      -0.08836,
      0.06389
    ],
    "flex": [
      0.00247,
      -0.00216,
      -0.0008,
      -0.0018,
      -0.0066
    ]
  },
  "residualFrac": 0.000488,
  "rows": 136,
  "circuits": [
    "gen_04zkdax",
    "gen_0jp1s0g",
    "gen_1godwb8",
    "gen_1rmm9wq",
    "gen_0wejrfq",
    "gen_0yunqf0",
    "gen_1j8dmfr",
    "gen_1nwgxcb"
  ],
  "fittedAt": "2026-12-16"
};
