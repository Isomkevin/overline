/**
 * Fits the simulation department's surrogate (src/lib/paddock/tech/surrogate.ts) to the spike's sweep runs and writes
 * its coefficients to src/lib/paddock/tech/surrogate-fit.ts.
 *
 *   npx tsx scripts/paddock/fit-surrogate.ts [--in data/paddock/sweep.jsonl] [--ridge 1e-5]
 *
 * Each run's lap-time change is against the mean of its circuit's baseline seeds, as a fraction of the lap. Ridge
 * least squares over x_j · f_i (spec change × circuit feature). Prints the fit's residual and each circuit's error.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { FEATURE_NAMES, SPEC_DIMS, featureVector, specVector, type SurrogateFit } from '../../src/lib/paddock/tech/surrogate';
import type { SweepRun } from './spec-sweep';

const argv = process.argv.slice(2);
const opt = (name: string, fallback: string) => {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : fallback;
};
const input = opt('in', 'data/paddock/sweep.jsonl');
const ridge = Number(opt('ridge', '1e-5'));

const runs: SweepRun[] = readFileSync(input, 'utf8')
  .split('\n')
  .filter(Boolean)
  .map((l) => JSON.parse(l));
const baseMean = new Map<string, number>();
for (const t of new Set(runs.map((r) => r.track))) {
  const b = runs.filter((r) => r.track === t && r.config === 'base').map((r) => r.meanFlyingMs);
  if (b.length) baseMean.set(t, b.reduce((a, c) => a + c, 0) / b.length);
}
const rows = runs.filter((r) => r.config !== 'base' && baseMean.has(r.track) && r.offTracks === 0 && r.spins === 0);
const nf = FEATURE_NAMES.length;
const nd = SPEC_DIMS.length;
const P = nf * nd;
const X: number[][] = [];
const y: number[] = [];
for (const r of rows) {
  const f = featureVector(r.features);
  const x = specVector(r.spec);
  X.push(SPEC_DIMS.flatMap((d) => f.map((fi) => x[d] * fi)));
  y.push((r.meanFlyingMs - baseMean.get(r.track)!) / baseMean.get(r.track)!);
}
// Normal equations with ridge: (XᵀX + λI) β = Xᵀy
const A = Array.from({ length: P }, (_, i) => Array.from({ length: P }, (_, j) => (i === j ? ridge : 0)));
const b = new Array(P).fill(0);
for (let k = 0; k < X.length; k++) {
  for (let i = 0; i < P; i++) {
    b[i] += X[k][i] * y[k];
    for (let j = 0; j < P; j++) A[i][j] += X[k][i] * X[k][j];
  }
}
// Gaussian elimination with partial pivoting
for (let c = 0; c < P; c++) {
  let p = c;
  for (let r = c + 1; r < P; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
  [A[c], A[p]] = [A[p], A[c]];
  [b[c], b[p]] = [b[p], b[c]];
  for (let r = c + 1; r < P; r++) {
    const m = A[r][c] / A[c][c];
    for (let j = c; j < P; j++) A[r][j] -= m * A[c][j];
    b[r] -= m * b[c];
  }
}
const beta = new Array(P).fill(0);
for (let r = P - 1; r >= 0; r--) {
  let s = b[r];
  for (let j = r + 1; j < P; j++) s -= A[r][j] * beta[j];
  beta[r] = s / A[r][r];
}
let sse = 0;
const perTrack = new Map<string, number[]>();
for (let k = 0; k < X.length; k++) {
  const pred = X[k].reduce((s, v, i) => s + v * beta[i], 0);
  const e = pred - y[k];
  sse += e * e;
  const t = rows[k].track;
  perTrack.set(t, [...(perTrack.get(t) ?? []), e * baseMean.get(t)! / 1000]);
}
const residualFrac = Math.sqrt(sse / Math.max(1, X.length - P / 3));
const fit: SurrogateFit = {
  beta: Object.fromEntries(SPEC_DIMS.map((d, j) => [d, beta.slice(j * nf, (j + 1) * nf).map((v) => Math.round(v * 1e5) / 1e5)])) as SurrogateFit['beta'],
  residualFrac: Math.round(residualFrac * 1e6) / 1e6,
  rows: X.length,
  circuits: [...baseMean.keys()],
  fittedAt: new Date().toISOString().slice(0, 10),
};
writeFileSync(
  'src/lib/paddock/tech/surrogate-fit.ts',
  `/**\n * The simulation department's fitted coefficients: written by scripts/paddock/fit-surrogate.ts from the measurement\n * spike's headless runs (data/paddock/sweep.jsonl). Do not edit by hand; run the sweep and the fit again.\n */\nimport type { SurrogateFit } from "./surrogate";\n\nexport const SURROGATE_FIT: SurrogateFit = ${JSON.stringify(fit, null, 2)};\n`
);
console.log(`fitted on ${X.length} runs over ${baseMean.size} circuits; residual ${(residualFrac * 100).toFixed(3)}% of a lap`);
for (const [t, es] of perTrack) console.log(`  ${t}: mean |error| ${(es.reduce((a, e) => a + Math.abs(e), 0) / es.length).toFixed(3)} s over ${es.length} runs`);
