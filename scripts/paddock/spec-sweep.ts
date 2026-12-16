/**
 * The Paddock's measurement spike: does a car specification change lap time by more than the noise, and does the AI
 * driver stay clean on a modified car?
 *
 * Each run is one AI car, alone, on the full physics, at a fixed seed and skill, learning off, driving `--laps` laps
 * (the first from the grid). It records the mean flying lap, the best lap, the speed trap and the incidents. The
 * baseline is run on several seeds, to measure the noise a change has to beat.
 *
 *   npx tsx scripts/paddock/spec-sweep.ts [--tracks gen_04zkdax,gen_0jp1s0g] [--car f12026-car] [--laps 3]
 *     [--skill 90] [--seeds 1,2,3] [--configs all|base,drag-3,...] [--out data/paddock/sweep.jsonl]
 *
 * Every line of `--out` is one run (JSON): the training data for the simulation department's surrogate
 * (src/lib/paddock/tech/surrogate.ts).
 */
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { getActiveTrackData, setActiveTrack, type RawTrackJson } from '../../src/lib/track-data';
import { vehicleModelSpec } from '../../src/lib/cars/vehicle-models';
import { F12026CarSim } from '../../src/lib/sim/f12026-car/F12026CarSim';
import { AI_DRIVERS, AiOpponentField } from '../../src/lib/sim/ai-opponents';
import { TrackEnvironment } from '../../src/lib/sim/track-environment';
import { DEFAULT_SESSION_CONDITIONS } from '../../src/lib/sim/weather';
import type { CarPerformanceSpec } from '../../src/lib/sim/performance-spec';
import type { SimulatorCar } from '../../src/lib/sim/simulator-car';
import { circuitFeatures } from '../../src/lib/paddock/tech/circuit-features';

const argv = process.argv.slice(2);
const opt = (name: string, fallback: string) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : fallback;
};

export const SPIKE_CONFIGS: Record<string, Partial<CarPerformanceSpec>> = {
  base: {},
  'drag-1.5': { dragMult: 0.985 },
  'drag-3': { dragMult: 0.97 },
  'downforce+3': { frontDownforceMult: 1.03, rearDownforceMult: 1.03 },
  'downforce+3-drag+1.5': { frontDownforceMult: 1.03, rearDownforceMult: 1.03, dragMult: 1.015 },
  'rear+3': { rearDownforceMult: 1.03 },
  'power+2': { powerMult: 1.02 },
  'grip+1': { gripMult: 1.01 },
  'flex-3deg': { rearWingFlex: { onsetKmh: 180, fullKmh: 290, aoaDeltaDeg: 3 } },
  'flex-5deg': { rearWingFlex: { onsetKmh: 180, fullKmh: 290, aoaDeltaDeg: 5 } },
  'power-3': { powerMult: 0.97 },
  'drag+3': { dragMult: 1.03 },
  'front+3': { frontDownforceMult: 1.03 },
  'downforce+6': { frontDownforceMult: 1.06, rearDownforceMult: 1.06 },
  'power+4': { powerMult: 1.04 },
  'grip+2': { gripMult: 1.02 },
  'drag-5': { dragMult: 0.95 },
  'flex-4deg-low': { rearWingFlex: { onsetKmh: 140, fullKmh: 250, aoaDeltaDeg: 4 } },
};

const tracks = opt('tracks', 'gen_04zkdax').split(',');
const carKind = opt('car', 'f12026-car');
const laps = Math.max(2, Number(opt('laps', '3')));
const skill = Number(opt('skill', '90'));
const seeds = opt('seeds', '1').split(',').map(Number);
const configNames = opt('configs', 'all') === 'all' ? Object.keys(SPIKE_CONFIGS) : opt('configs', 'base').split(',');
const out = opt('out', '');
const DT = 1 / 120;

function makeTemplate(track: ReturnType<typeof getActiveTrackData>): SimulatorCar {
  if (carKind === 'f12026-car') return new F12026CarSim(track, null);
  return vehicleModelSpec(carKind as never).createSim(track, null);
}

export interface SweepRun {
  track: string;
  car: string;
  config: string;
  spec: Partial<CarPerformanceSpec>;
  seed: number;
  skill: number;
  laps: number;
  lapTimesMs: number[];
  meanFlyingMs: number;
  bestMs: number;
  speedTrapKmh: number;
  offTracks: number;
  spins: number;
  wallHits: number;
  mistakes: number;
  features: ReturnType<typeof circuitFeatures>;
  wallS: number;
}

function run(trackId: string, config: string, seed: number): SweepRun {
  setActiveTrack(trackId, JSON.parse(readFileSync(`public/tracks/${trackId}/track_data.json`, 'utf8')) as RawTrackJson);
  const track = getActiveTrackData(1200);
  const spec = SPIKE_CONFIGS[config];
  const env = new TrackEnvironment(track, { ...DEFAULT_SESSION_CONDITIONS, weather: 'clear' });
  const driver = AI_DRIVERS[0];
  const field = new AiOpponentField(track, makeTemplate(track), [driver], env, {
    skill,
    seed,
    learning: false,
    spectate: true,
    trackId,
    damage: 'off',
    specs: { [driver.code]: spec },
  });
  field.raceLaps = laps;
  field.startRace(true);
  const t0 = Date.now();
  let t = 0;
  while (field.phase !== 'finished' && t < 60 + laps * 200) {
    env.update(DT, field.sims());
    field.update(DT);
    t += DT;
  }
  const car = field.report().cars[0];
  const flying = car.stats.lapTimesMs.slice(1).filter((x) => x > 0);
  return {
    track: trackId,
    car: carKind,
    config,
    spec,
    seed,
    skill,
    laps,
    lapTimesMs: car.stats.lapTimesMs,
    meanFlyingMs: flying.reduce((a, b) => a + b, 0) / Math.max(1, flying.length),
    bestMs: car.bestLapMs ?? NaN,
    speedTrapKmh: Math.round(car.stats.speedTrapKmh * 10) / 10,
    offTracks: car.stats.offTracks,
    spins: car.stats.spins,
    wallHits: car.stats.wallHits,
    mistakes: car.stats.mistakes,
    features: circuitFeatures(track),
    wallS: (Date.now() - t0) / 1000,
  };
}

if (out) mkdirSync(dirname(out), { recursive: true });
for (const trackId of tracks) {
  for (const config of configNames) {
    if (!SPIKE_CONFIGS[config]) throw new Error(`unknown config ${config}`);
    for (const seed of config === 'base' ? seeds : seeds.slice(0, 1)) {
      const r = run(trackId, config, seed);
      const line = JSON.stringify(r);
      if (out) appendFileSync(out, line + '\n');
      console.log(
        `${trackId} ${config.padEnd(22)} seed ${seed}  mean ${(r.meanFlyingMs / 1000).toFixed(3)} s  best ${(r.bestMs / 1000).toFixed(3)} s  trap ${r.speedTrapKmh} km/h  off ${r.offTracks} spin ${r.spins} wall ${r.wallHits}  (${r.wallS.toFixed(0)} s)`
      );
    }
  }
}
