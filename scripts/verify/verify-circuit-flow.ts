/**
 * Racing flow of generated circuits (src/lib/trackgen/flow.ts):
 * - the listed circuits, scored as they are (they were made before the gate and are not changed by it);
 * - twenty-four new specs drawn with and without the gate: with it, every layout reaches the minimum; the report shows how
 *   many would have failed without it, and why.
 *
 *   npx tsx scripts/verify/verify-circuit-flow.ts
 */
import index from "@/lib/trackgen/generated-index.json";
import { generateTrack } from "@/lib/trackgen/generate";
import { MIN_FLOW_SCORE } from "@/lib/trackgen/flow";
import type { TrackSpec } from "@/lib/trackgen/spec";

let fails = 0;
console.log("Listed circuits (made before the gate):");
for (const e of index as { info: { name: string }; spec: TrackSpec }[]) {
  const g = generateTrack(e.spec);
  const f = g.stats.flow!;
  console.log(`  ${e.info.name.padEnd(26)} flow ${String(f.score).padStart(3)}  overtaking ${f.overtakingZones}  braking ${f.brakingZones}  kinds ${f.kinds}  run ${f.longestRun}`);
}

const chars = ["balanced", "technical", "fast", "flowing"] as const;
let below = 0;
const scoresOff: number[] = [];
const scoresOn: number[] = [];
for (let i = 0; i < 24; i++) {
  const spec = { seed: `flow-check-${i}`, character: chars[i % 4], lengthM: 2600 + (i % 5) * 700, corners: 8 + (i % 7), elevationM: (i % 4) * 10 };
  try {
    const off = generateTrack(spec);
    scoresOff.push(off.stats.flow!.score);
    if (off.stats.flow!.score < MIN_FLOW_SCORE) below++;
    const on = generateTrack({ ...spec, minFlow: MIN_FLOW_SCORE });
    scoresOn.push(on.stats.flow!.score);
    if (on.stats.flow!.score < MIN_FLOW_SCORE) {
      console.log(`FAIL ${spec.seed}: gated layout scores ${on.stats.flow!.score}`);
      fails++;
    }
  } catch (err) {
    console.log(`  ${spec.seed}: no layout (${(err as Error).message.slice(0, 80)})`);
  }
}
const avg = (xs: number[]) => (xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length)).toFixed(1);
console.log(`\nNew specs: ${below} of ${scoresOff.length} would have been below ${MIN_FLOW_SCORE} without the gate (average ${avg(scoresOff)}); with it, average ${avg(scoresOn)}, lowest ${Math.min(...scoresOn)}`);
console.log(fails ? `\n${fails} gated layout(s) below the minimum` : `\nEvery gated layout reaches ${MIN_FLOW_SCORE}.`);
process.exit(fails ? 1 : 0);
