/**
 * The generated circuits' woods, palms and rocks by biome (render/biome-flora.ts, procedural-terrain.ts placeFlora):
 * inside the drawing budget, clear of the circuit and the water, the same every time, none on the savanna (its acacias
 * come from the foliage file), and the far models a fraction of the near ones.
 *
 *   npx tsx scripts/verify/verify-biome-flora.ts
 */
import { readFileSync, readdirSync } from "node:fs";
import { GAME_TRACK_SAMPLES, getActiveTrackData, setActiveTrack, type RawTrackJson } from "../../src/lib/track-data";
import { tracksidePavedAt, tracksideWallAt } from "../../src/lib/render/f1-trackside";
import { proceduralLandProbe } from "../../src/lib/render/procedural-terrain";
import { floraTriangles, type FloraKind } from "../../src/lib/render/biome-flora";
import { circuitSettlement } from "../../src/lib/trackgen/identity";

let failed = 0;
const check = (ok: boolean, what: string, detail = "") => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}${detail ? `  (${detail})` : ""}`);
  if (!ok) failed++;
};
const KINDS: FloraKind[] = ["conifer", "broadleaf", "palm", "rock", "scrub"];
for (const k of KINDS) check(floraTriangles(k, true) * 2.2 <= floraTriangles(k) || floraTriangles(k) <= 90, `${k}: the far model is a fraction of the near one`, `${floraTriangles(k, true)} / ${floraTriangles(k)} triangles`);

const ids = readdirSync("public/tracks").filter((d) => d.startsWith("gen_")).slice(0, 3);
for (const id of ids) {
  setActiveTrack(id, JSON.parse(readFileSync(`public/tracks/${id}/track_data.json`, "utf8")) as RawTrackJson);
  const samples = getActiveTrackData(GAME_TRACK_SAMPLES).samples;
  const base = { id, samples, wallOuterAt: tracksideWallAt, pavedOuterAt: tracksidePavedAt };
  check(proceduralLandProbe({ ...base, biome: "savanna" }).flora === null, `${id}: the savanna grows no extra flora`);
  for (const settlement of ["semi-urban", "urban"] as const) {
    const b = proceduralLandProbe({ ...base, biome: "temperate", settlement }).buildings;
    const town = b.filter((s) => ["shop", "block4", "block7", "highrise", "warehouse"].includes(s.kind)).length;
    check(town >= (settlement === "urban" ? 60 : 12), `${id} ${settlement}: a ${settlement === "urban" ? "city" : "town"} stands beside it`, `${town} town buildings, ${b.filter((s) => s.kind === "highrise").length} towers`);
    let near = 0, overlap = 0;
    for (const s of b) {
      let best = Infinity;
      for (let i = 0; i < samples.length; i += 2) best = Math.min(best, Math.hypot(samples[i].position.x - s.x, samples[i].position.z - s.z));
      if (best < 150) near++;
    }
    for (let i = 0; i < b.length; i++) for (let j = i + 1; j < b.length; j++) if (Math.hypot(b[i].x - b[j].x, b[i].z - b[j].z) < 8) overlap++;
    check(near === 0 && overlap === 0, `${id} ${settlement}: clear of the circuit and of each other`, `${near} near, ${overlap} overlapping`);
  }
  for (const biome of ["savanna", "temperate", "highland", "coastal", "arid"] as const) {
    const land = proceduralLandProbe({ ...base, biome });
    const b = land.buildings;
    check(b.length >= 40, `${id} ${biome}: villages and farmsteads stand round it`, `${b.length} buildings`);
    let near = 0;
    for (const s of b) {
      let best = Infinity;
      for (let i = 0; i < samples.length; i += 2) best = Math.min(best, Math.hypot(samples[i].position.x - s.x, samples[i].position.z - s.z));
      if (best < 150) near++;
    }
    check(near === 0, `${id} ${biome}: none within 150 m of the circuit`, `${near}`);
    if (land.lake) check(b.every((s) => land.lake!.shoreDist(s.x, s.z) > 20), `${id} ${biome}: none by the water's edge`);
    let overlap = 0;
    for (let i = 0; i < b.length; i++) for (let j = i + 1; j < b.length; j++) if (Math.hypot(b[i].x - b[j].x, b[i].z - b[j].z) < 5) overlap++;
    check(overlap === 0, `${id} ${biome}: no two stand in each other`, `${overlap}`);
    const again = proceduralLandProbe({ ...base, biome }).buildings;
    check(again.length === b.length && again.every((s, i) => s.x === b[i].x && s.kind === b[i].kind), `${id} ${biome}: the same every time`);
  }
  for (const biome of ["temperate", "highland", "coastal", "arid"] as const) {
    for (const light of [false, true]) {
      const land = proceduralLandProbe({ ...base, biome, light });
      const f = land.flora!;
      const all = KINDS.flatMap((k) => f[k]);
      check(all.length > (light ? 200 : 800) && all.length <= (light ? 14000 : 48000) + 4000, `${id} ${biome}${light ? " (light)" : ""}: a land's worth of flora, inside the budget`, `${all.length}`);
      // clear of the circuit: no trunk within 25 m of the centre line
      let close = 0;
      for (const s of all) {
        let best = Infinity;
        for (let i = 0; i < samples.length; i += 2) {
          const p = samples[i].position;
          const d = (p.x - s.x) ** 2 + (p.z - s.z) ** 2;
          if (d < best) best = d;
        }
        if (Math.sqrt(best) < 25) close++;
      }
      check(close === 0, `${id} ${biome}${light ? " (light)" : ""}: nothing stands on the circuit`, `${close} within 25 m`);
      if (land.lake) {
        const wet = all.filter((s) => land.lake!.shoreDist(s.x, s.z) < 5).length;
        check(wet === 0, `${id} ${biome}: nothing in the lake`, `${wet}`);
      }
      const again = proceduralLandProbe({ ...base, biome, light }).flora!;
      check(KINDS.every((k) => again[k].length === f[k].length && again[k].every((s, i) => s.x === f[k][i].x && s.z === f[k][i].z)), `${id} ${biome}${light ? " (light)" : ""}: the same every time`);
    }
  }
}
{

  const n: Record<string, number> = { rural: 0, "semi-urban": 0, urban: 0 };
  for (let i = 0; i < 600; i++) n[circuitSettlement(`gen_${i.toString(36)}`)]++;
  check(n.rural > 200 && n["semi-urban"] > 100 && n.urban > 40, "circuits stand by farms, towns and cities in about half, a third and a sixth", JSON.stringify(n));
  check(circuitSettlement("gen_x", true) === "urban", "a street circuit stands in its city");
}
if (failed) {
  console.log(`${failed} check(s) failed.`);
  process.exit(1);
}
console.log("All biome flora checks passed.");
