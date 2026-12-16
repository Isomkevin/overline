# The Paddock's measurement spike

The feasibility assessment set one gate before any of the Paddock was built: **do realistic car-spec changes move lap time by more than the AI driver's own noise, and does the AI driver stay clean on a modified car?** If not, the Factory would be selling numbers nobody can feel.

This page reports what the full physics answered.

## How it was measured

- **The spec layer** (`src/lib/sim/performance-spec.ts`): a per-car `CarPerformanceSpec` read inside `VehiclePhysics`. It covers drag area, front and rear downforce, engine torque, tyre grip, and an aeroelastic rear wing. The wing loses angle of attack with speed, so its lift and drag fall through the wing's own tables. A neutral spec leaves the car bit-for-bit as before; the verify suite checks this.
- **The runs** (`scripts/paddock/spec-sweep.ts`): one AI car, alone on the circuit, F1 2026 car, skill 90, learning off, 4 laps from the grid, mean of the 3 flying laps. The baseline was run on 3–5 seeds per circuit to measure the noise.
- **The circuits**: 8 generated circuits, each with a different mix of straights and corners.
- **The data**: 168 runs, all in `data/paddock/sweep.jsonl`.

```bash
npx tsx scripts/paddock/spec-sweep.ts --tracks gen_04zkdax,gen_1rmm9wq --laps 4 --seeds 1,2,3 --out data/paddock/sweep.jsonl
npx tsx scripts/paddock/fit-surrogate.ts
```

## Results

Each cell shows the lap-time change, then the speed-trap change in km/h, against the circuit's baseline.

| Change | gen_04zkdax | gen_0jp1s0g | gen_1godwb8 | gen_1rmm9wq | gen_0wejrfq | gen_0yunqf0 | gen_1j8dmfr | gen_1nwgxcb |
|---|---|---|---|---|---|---|---|---|
| Baseline lap (noise σ) | 74.78 s (13 ms) | 54.76 s (6 ms) | 68.24 s (8 ms) | 75.59 s (3 ms) | 80.34 s (1 ms) | 51.52 s (3 ms) | 51.33 s (1 ms) | 48.95 s (3 ms) |
| drag −1.5% | −0.015 / +0.5 | −0.029 / +0.7 | −0.038 / +0.4 | −0.120 / +1.4 | −0.079 / +1.0 | −0.019 / +0.4 | −0.055 / +1.4 | −0.028 / +0.7 |
| drag −3% | −0.067 / +1.0 | −0.066 / +1.3 | −0.069 / +0.8 | −0.254 / +2.7 | −0.154 / +2.0 | −0.032 / +0.8 | −0.177 / +2.9 | −0.059 / +1.6 |
| drag −5% | −0.137 / +1.7 | −0.116 / +2.3 | −0.113 / +1.3 | −0.437 / +4.5 | −0.251 / +3.3 | −0.054 / +1.2 | −0.385 / +4.8 | −0.093 / +2.7 |
| drag +3% | +0.066 / −0.2 | +0.076 / −1.3 | +0.056 / −0.7 | +0.218 / −2.6 | +0.116 / −1.8 | +0.026 / −0.8 | +0.306 / −2.8 | +0.060 / −1.5 |
| downforce +3% (both) | −0.037 / +0.1 | −0.057 / +0.2 | −0.033 / +0.1 | −0.079 / +0.2 | −0.051 / +0.1 | −0.027 / +0.1 | −0.057 / +0.1 | −0.031 / +0.0 |
| downforce +6% (both) | −0.073 / +0.3 | −0.124 / +0.3 | −0.069 / +0.1 | −0.140 / +0.4 | −0.101 / +0.2 | −0.060 / +0.1 | −0.032 / +0.3 | −0.059 / +0.1 |
| front +3% | −0.017 / +0.1 | −0.057 / +0.1 | −0.016 / +0.0 | −0.040 / −0.1 | −0.032 / −0.1 | −0.010 / +0.0 | −0.038 / −0.2 | −0.026 / −0.1 |
| rear +3% | −0.014 / +0.1 | +0.004 / +0.2 | −0.019 / +0.1 | −0.015 / +0.3 | −0.018 / +0.2 | −0.013 / +0.1 | −0.024 / +0.3 | −0.012 / +0.1 |
| downforce +3%, drag +1.5% | −0.006 / +0.4 | −0.021 / −0.5 | −0.005 / −0.3 | +0.015 / −1.1 | −0.054 / −0.7 | −0.016 / −0.3 | +0.090 / −1.3 | +0.002 / −0.7 |
| power +2% | −0.223 / +1.0 | −0.154 / +1.7 | −0.194 / +1.3 | −0.301 / +2.3 | −0.281 / +1.9 | −0.110 / +1.2 | −0.163 / +2.3 | −0.128 / +1.8 |
| power +4% | −0.420 / +1.9 | −0.307 / +3.3 | −0.360 / +2.6 | −0.665 / +4.5 | −0.651 / +3.9 | −0.218 / +2.3 | −0.543 / +4.6 | −0.253 / +3.6 |
| power −3% | +0.308 / −0.6 | +0.243 / −2.5 | +0.287 / −1.7 | +0.424 / −3.4 | +0.383 / −2.7 | +0.165 / −1.9 | +0.465 / −3.5 | +0.216 / −2.6 |
| grip +1% | −0.081 / +0.1 | −0.071 / +0.1 | −0.075 / +0.0 | −0.098 / +0.1 | −0.073 / +0.0 | −0.060 / +0.1 | −0.041 / +0.0 | −0.056 / +0.0 |
| grip +2% | −0.156 / +0.1 | −0.149 / +0.2 | −0.188 / +0.0 | −0.151 / +0.1 | −0.134 / +0.0 | −0.116 / +0.1 | −0.088 / +0.0 | −0.142 / +0.0 |
| aeroelastic wing 3° | −0.009 / +1.2 | −0.027 / +1.6 | −0.019 / +0.7 | −0.248 / +3.0 | −0.093 / +2.4 | −0.010 / +0.7 | −0.149 / +3.3 | −0.034 / +1.9 |
| aeroelastic wing 5° | −0.048 / +1.9 | −0.054 / +2.7 | −0.024 / +1.1 | −0.415 / +5.1 | −0.151 / +4.0 | −0.013 / +1.1 | −0.344 / +5.4 | −0.056 / +3.2 |
| aeroelastic wing 4°, bends from 140 km/h | −0.070 / +1.6 | −0.069 / +2.3 | −0.047 / +1.2 | −0.362 / +4.1 | −0.165 / +3.2 | −0.024 / +1.1 | −0.280 / +4.3 | −0.059 / +2.6 |

## What it says

**The gate passes.** Realistic changes move lap time far above the noise, and the AI driver stays clean on every modified car.

- **The noise is tiny.** The AI's lap-to-lap and seed-to-seed spread was 1–13 ms. Changes of 3% aero, 2% power or 1% grip moved lap time by 25 ms to 0.67 s, which is 3 to 150 times the noise.
- **Small changes can disappear.** A 1.5% drag cut was close to the noise on twisty circuits. That is why the Factory sells nothing smaller than these sizes.
- **The AI driver stayed clean on every run.** Across all 168 runs: no offs, no spins, no wall hits. Its speed plan is computed from the car's own parameters (`speed-profile.ts`), so a changed car is simply a new plan. Domain-randomised RL is not needed for the Paddock.
- **Circuits change the answer, as they should.**
  - The aeroelastic wing is worth 0.4 s on a fast circuit (gen_1rmm9wq) and 0.013 s on a tight one (gen_0yunqf0).
  - Downforce bought with drag can be a net loss on a power circuit.
  - That spread is what gives the simulation department something to get right or wrong.
- **The speed trap gives away what the straights hide.**
  - A 5° aeroelastic wing shows +1 to +5.4 km/h at the trap.
  - A 3% downforce change shows +0.0 to +0.4 km/h.
  - So rival intelligence reads the trap for drag tricks and the lap time against an unchanged trap for corner tricks. That is the public evidence a protest is built on (`tech/world.ts`, `evidenceFor`).

## Full-grid speed

The game's own headless race runner, with the procedural stand-in for the circuit mesh, ran:
- 12 F1 cars on gen_04zkdax at **3.2× real time** on one cloud core.
- One car alone at about 30× real time.

A full 20-car, full-distance race would take minutes on a player's machine. So the Paddock's background seasons and the verify suite race with the simulation department's model (`simulateRound`); a career round is the real race.

## The simulation department's fit

`scripts/paddock/fit-surrogate.ts` fitted a ridge regression to the 136 non-baseline runs. It predicts lap-time change from the spec's log multipliers and the wing's flex, each against five circuit features. Results:

- **Residual:** 0.049% of a lap, about 0.04 s on a 75 s lap.
- **Per-circuit mean error:** 0.006 s to 0.039 s.

In the game that error is reported as the department's error bar, widened at low staff levels. The Factory's simulator test (`sim-test.worker.ts`) runs the true physics when the player wants to check a prediction.
