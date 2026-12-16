/**
 * Writes every generated circuit in public/tracks again from the spec it was made with (its track data's
 * `metadata.generator.spec`): after a change to the generator (its pit lane), the circuits the game lists carry it.
 * The same spec gives the same id and layout; only what the generator now adds changes.
 *
 *   npx tsx scripts/tracks/regenerate-generated.ts
 */
import { readdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import path from "node:path";
import { generateTrack } from "../../src/lib/trackgen/generate";

const DIR = path.resolve(__dirname, "../../public/tracks");
for (const id of readdirSync(DIR).filter((d) => d.startsWith("gen_"))) {
  const file = path.join(DIR, id, "track_data.json");
  if (!existsSync(file)) continue;
  const old = JSON.parse(readFileSync(file, "utf8"));
  const spec = old.metadata?.generator?.spec;
  if (!spec) continue;
  const g = generateTrack(spec);
  if (g.id !== id) throw new Error(`${id}: the spec now gives ${g.id}`);
  writeFileSync(file, JSON.stringify(g.data));
  const pit = g.data.pitLane as { boxes?: unknown[]; none?: boolean };
  console.log(`${id} ${g.name}: ${pit.none ? "no pit lane" : `pit lane with ${pit.boxes?.length} boxes`}`);
}
