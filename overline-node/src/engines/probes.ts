/**
 * The race's lighting bake on the node: the game's own probe-grid bake (src/lib/render/probe-grid.ts, the code the
 * player's browser runs in a worker), run here on the node's cores, the result cached by circuit and settings so the next
 * time the circuit loads its light is there at once. The game sends the job it would have baked (its triangles, the grid
 * and the sun), packed; it gets back the four arrays its probe textures are made of.
 */
import { pack, unpackProbeJob } from "../../../src/lib/node/pack";
import { runProbeBake, type ProbeBakeJob } from "../../../src/lib/render/probe-grid";
import type { Engine } from "../jobs";

export function probesEngine(): Engine {
  return async (input, progress) => {
    const job = unpackProbeJob(input as Uint8Array) as unknown as ProbeBakeJob;
    const gen = runProbeBake(job);
    let r = gen.next();
    let steps = 0;
    const t0 = Date.now();
    // the bake yields often; give the event loop a breath now and then so the node keeps answering
    while (!r.done) {
      r = gen.next();
      if (++steps % 2000 === 0) {
        progress(Math.min(0.95, (Date.now() - t0) / 60000));
        await new Promise((res) => setImmediate(res));
      }
    }
    const out = r.value;
    return {
      files: [{ name: "probes.ovlp", type: "application/octet-stream", bytes: pack({ stats: out.stats, ms: out.ms }, { a: out.a, b: out.b, aHalf: out.aHalf, bHalf: out.bHalf }) }],
      meta: { ...out.stats, ms: Math.round(out.ms) },
    };
  };
}
