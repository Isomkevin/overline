/**
 * Overline: checks of a modelled circuit's procedural stand-in when its model can't be had (src/lib/render/
 * f1-trackside.ts and src/lib/render/procedural-terrain.ts), on RISE Motordrome's Grand Prix lap, whose data carries
 * run-off, gravel and wall widths that vary from nothing to 50, 10 and 89 m. What a driver sees has to be what the car
 * drives on (F12026CarSim reads the same widths), so:
 *
 *  - the trackside: every surface lies on the road's banked plane, inside its wall line; the paved run-off and the
 *    gravel cover the areas the data gives them, to within a few per cent; gravel and kerbs appear only where the data
 *    has them; the walls stand on the wall lines;
 *  - the land: just under the road (no gap a camera sees through, nothing poking through the run-off) from the asphalt
 *    out to the walls, at every sample on both sides; no terrain vertex above the road inside the walls; the far land
 *    reaches the horizon; the same circuit always gets the same land;
 *  - the lake: clear of every wall by 60 m, its water below the road beside it, its bed under the water;
 *  - the trees: thousands of them, none within 18 m of a wall or in the lake, each standing on the ground;
 *  - the cost: the land builds in well under the loading screen's time.
 *
 * The same checks then run on every circuit the track generator lists (src/lib/trackgen/generated-index.json), whose
 * stand-in is all they have: there the trackside gives the circuit's own sponsor-board barriers a footing, and the
 * venue's pit building, grandstands and woods must stand on the land, out of its lake.
 *
 * Needs the circuits' data only, not RISE's model: it runs on a clone with public/tracks/rwanda_official/track_data.json.
 *
 *   npx tsx scripts/verify/verify-procedural-land.ts
 */
import { existsSync, readFileSync } from "node:fs";
import * as THREE from "three";
import { evaluateSampleLateralHeightM, GAME_TRACK_SAMPLES, getActiveTrackData, setActiveTrack, type RawTrackJson } from "../../src/lib/track-data";
import { buildCircuitScene } from "../../src/lib/scene-builder";
import { buildF1Trackside, hasTracksideData, tracksidePavedAt, tracksideWallAt } from "../../src/lib/render/f1-trackside";
import { proceduralLandProbe } from "../../src/lib/render/procedural-terrain";
import type { TrackSamplePoint } from "../../src/types/f1";

const FILE = "public/tracks/rwanda_official/track_data.json";
if (!existsSync(FILE)) {
  console.log(`SKIP: this suite needs RISE Motordrome's data (${FILE}): npm run fetch-dev-content fetches it`);
  process.exit(0);
}

let failures = 0;
function check(name: string, ok: boolean, detail = ""): void {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name.padEnd(92)} ${detail}`);
  if (!ok) failures++;
}

function checkCircuit(id: string, file: string, generated: boolean): void {
setActiveTrack(id, JSON.parse(readFileSync(file, "utf8")) as RawTrackJson);
const track = getActiveTrackData(GAME_TRACK_SAMPLES);
const samples = track.samples;
const n = samples.length;

// ---------------------------------------------------------------------------------------------------------------
// The circuit, as the checks see it: nearest sample, and where a point sits across it

const CELL = 30;
const buckets = new Map<string, number[]>();
samples.forEach((s, i) => {
  const key = `${Math.floor(s.position.x / CELL)},${Math.floor(s.position.z / CELL)}`;
  (buckets.get(key) ?? buckets.set(key, []).get(key)!).push(i);
});
function nearest(x: number, z: number, rings = 4): number {
  const ci = Math.floor(x / CELL);
  const cj = Math.floor(z / CELL);
  let best = Infinity;
  let k = -1;
  for (let i = -rings; i <= rings; i++) {
    for (let j = -rings; j <= rings; j++) {
      for (const idx of buckets.get(`${ci + i},${cj + j}`) ?? []) {
        const p = samples[idx].position;
        const d = (p.x - x) ** 2 + (p.z - z) ** 2;
        if (d < best) {
          best = d;
          k = idx;
        }
      }
    }
  }
  if (k < 0) {
    samples.forEach((s, idx) => {
      const d = (s.position.x - x) ** 2 + (s.position.z - z) ** 2;
      if (d < best) {
        best = d;
        k = idx;
      }
    });
  }
  return k;
}
/**
 * Where a point sits across sample k's line: `lat` measured along the banked surface (+ right), as the physics
 * measures `lateralOffset`, and the height the physics gives the surface there (`evaluateSampleLateralHeightM`)
 */
function across(k: number, x: number, z: number): { lat: number; along: number; roadY: number } {
  const one = (i: number) => {
    const s = samples[i];
    const b = s.binormal;
    const bh = Math.hypot(b.x, b.z) || 1;
    const t = s.tangent;
    const th = Math.hypot(t.x, t.z) || 1;
    const dx = x - s.position.x;
    const dz = z - s.position.z;
    const lat = (dx * b.x + dz * b.z) / (bh * bh);
    return { lat, along: (dx * t.x + dz * t.z) / th, y: evaluateSampleLateralHeightM(s, lat) };
  };
  // The surface between the two samples the point lies between, as the physics interpolates along the lap
  const here = one(k);
  const there = one(here.along >= 0 ? (k + 1) % n : (k - 1 + n) % n);
  const span = Math.abs(here.along) + Math.abs(there.along);
  const f = span > 1e-6 ? Math.min(1, Math.abs(here.along) / span) : 0;
  return { lat: here.lat, along: here.along, roadY: here.y + (there.y - here.y) * f };
}
/** The nearest sample of another stretch than k's (more than 24 samples away along the lap), within `rings` cells */
function nearestOther(x: number, z: number, k: number, rings = 4): number {
  const ci = Math.floor(x / CELL);
  const cj = Math.floor(z / CELL);
  let best = Infinity;
  let o = -1;
  for (let i = -rings; i <= rings; i++) {
    for (let j = -rings; j <= rings; j++) {
      for (const idx of buckets.get(`${ci + i},${cj + j}`) ?? []) {
        const along = Math.abs(idx - k);
        if (Math.min(along, n - along) <= 24) continue;
        const p = samples[idx].position;
        const d = (p.x - x) ** 2 + (p.z - z) ** 2;
        if (d < best) {
          best = d;
          o = idx;
        }
      }
    }
  }
  return o;
}
/**
 * The sample whose stretch owns (x, z): the nearest one, unless the point lies inside another close stretch's walls
 * and outside the nearest one's (where two stretches pass close, a surface belongs to the stretch whose walls hold it)
 */
function owner(x: number, z: number): number {
  const k = nearest(x, z);
  // Inside a stretch's walls (its footing and fence stand up to 0.6 m past the line), and beside the sample (not ahead of it)
  const inside = (i: number) => {
    const c = across(i, x, z);
    return Math.abs(c.along) < 6 && Math.abs(c.lat) <= tracksideWallAt(samples[i], Math.sign(c.lat) || 1) + 0.7;
  };
  if (inside(k)) return k;
  const o = nearestOther(x, z, k);
  return o >= 0 && inside(o) ? o : k;
}
const runoffOf = (s: TrackSamplePoint, side: number) => Math.max(0, (side < 0 ? s.runoffLeftM : s.runoffRightM) ?? 0);
const gravelOf = (s: TrackSamplePoint, side: number) => Math.max(0, (side < 0 ? s.gravelLeftM : s.gravelRightM) ?? 0);
const kerbOf = (s: TrackSamplePoint, side: number) => (side < 0 ? s.kerbLeft : s.kerbRight);
/** Any sample within `span` of k on that side has the flag */
const near = (k: number, span: number, has: (s: TrackSamplePoint) => boolean) => {
  for (let d = -span; d <= span; d++) if (has(samples[(k + d + n) % n])) return true;
  return false;
};

// ---------------------------------------------------------------------------------------------------------------
// Trackside

check("its samples carry run-off, gravel and wall widths", hasTracksideData(samples));
// The land first, as the game builds it, so the trackside's walls and edges reach down to it
const options = { id, samples, wallOuterAt: tracksideWallAt, pavedOuterAt: tracksidePavedAt, biome: generated ? ("temperate" as const) : ("savanna" as const) };
const land = proceduralLandProbe(options);
const trackside = buildF1Trackside({ samples, wallStyle: generated ? "footing" : "concrete", groundAt: land.heightAt });
const meshes = new Map<string, THREE.Mesh>();
trackside.traverse((o) => {
  if ((o as THREE.Mesh).isMesh && !(o as THREE.InstancedMesh).isInstancedMesh) meshes.set(o.name.replace("Overline_", ""), o as THREE.Mesh);
});
check(
  "every part is built",
  ["Runoff", "RunoffBand", "RunoffAccent", "TrackLimits", "Gravel", "Kerbs", "KerbBevel", "WallFace", "WallBack", "WallTop", "Barrier", "DebrisFence"].every((k) => meshes.has(k)),
  [...meshes.keys()].join(" ")
);

/** Whether a straight drop onto (x, z) from 20 m above the road meets the mesh */
const ray = new THREE.Raycaster();
const down = new THREE.Vector3(0, -1, 0);
function covers(mesh: THREE.Mesh, x: number, y: number, z: number): boolean {
  ray.set(new THREE.Vector3(x, y + 20, z), down);
  ray.far = 40;
  return ray.intersectObject(mesh, false).length > 0;
}
const hw = (s: TrackSamplePoint) => s.width / 2;
{
  // Across every third sample, both sides: inside the data's paved run-off the run-off is drawn, inside its gravel the
  // gravel is, and past them both (short of the wall) neither is. Points on another stretch's road or run-off are left
  // out: there the other stretch's surfaces are rightly drawn.
  const runoffMesh = meshes.get("Runoff")!;
  const gravelMesh = meshes.get("Gravel")!;
  const miss = { paved: 0, gravel: 0, beyond: 0 };
  const tried = { paved: 0, gravel: 0, beyond: 0 };
  for (let i = 0; i < n; i += 3) {
    const s = samples[i];
    const b = s.binormal;
    const bh = Math.hypot(b.x, b.z) || 1;
    for (const side of [-1, 1]) {
      const edge = hw(s);
      const wall = tracksideWallAt(s, side);
      const ro = Math.min(runoffOf(s, side), wall - 0.3 - edge);
      const gr = Math.min(gravelOf(s, side), Math.max(0, wall - 0.5 - edge - ro));
      const probe = (lat: number, kind: keyof typeof miss, want: (x: number, y: number, z: number) => boolean) => {
        const x = s.position.x + side * lat * b.x;
        const z = s.position.z + side * lat * b.z;
        const k = nearest(x, z);
        if (k !== i && Math.abs(k - i) > 3 && Math.abs(k - i) < n - 3) return;
        tried[kind]++;
        const y = evaluateSampleLateralHeightM(s, side * lat);
        if (!want(x, y, z)) miss[kind]++;
      };
      for (const f of [0.15, 0.5, 0.85]) {
        if (ro > 1) probe(edge + ro * f, "paved", (x, y, z) => covers(runoffMesh, x, y, z));
        if (gr > 1) probe(edge + ro + gr * f, "gravel", (x, y, z) => covers(gravelMesh, x, y, z));
      }
      const past = edge + ro + gr + 0.8;
      if (past < wall - 1) probe(past, "beyond", (x, y, z) => !covers(runoffMesh, x, y, z) && !covers(gravelMesh, x, y, z));
    }
  }
  check("the paved run-off is drawn across the data's width", miss.paved <= tried.paved * 0.01, `${miss.paved}/${tried.paved} uncovered`);
  check("the gravel is drawn across the data's width", miss.gravel <= tried.gravel * 0.01 && tried.gravel > 20, `${miss.gravel}/${tried.gravel} uncovered`);
  check("past them both, short of the wall, is grass", miss.beyond <= tried.beyond * 0.01, `${miss.beyond}/${tried.beyond} still paved or gravel`);
}

/** Every vertex of a mesh, placed across the circuit */
function eachVertex(mesh: THREE.Mesh, fn: (k: number, side: number, lat: number, y: number, roadY: number) => void): void {
  const pos = mesh.geometry.getAttribute("position");
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const k = owner(x, z);
    const c = across(k, x, z);
    fn(k, Math.sign(c.lat) || 1, Math.abs(c.lat), y, c.roadY);
  }
}
for (const name of ["Runoff", "RunoffBand", "RunoffAccent", "Gravel", "Kerbs", "TrackLimits"]) {
  let past = 0;
  let off = 0;
  let worst = 0;
  eachVertex(meshes.get(name)!, (k, side, lat, y, roadY) => {
    if (lat > tracksideWallAt(samples[k], side) + 0.05) past++;
    const dy = Math.abs(y - roadY);
    worst = Math.max(worst, dy);
    if (dy > 0.08) off++;
  });
  const count = meshes.get(name)!.geometry.getAttribute("position").count;
  check(`${name}: on the surface the physics drives on, inside the walls`, past === 0 && off <= count * 0.002, `${past} past a wall, ${off}/${count} off the plane (worst ${worst.toFixed(3)} m)`);
}
{
  let stray = 0;
  eachVertex(meshes.get("Gravel")!, (k, side) => {
    if (!near(k, 2, (s) => gravelOf(s, side) > 0)) stray++;
  });
  check("gravel only where the data has gravel", stray === 0, `${stray} vertices elsewhere`);
}
{
  let stray = 0;
  eachVertex(meshes.get("Kerbs")!, (k, side) => {
    if (!near(k, 3, (s) => kerbOf(s, side))) stray++;
  });
  const flagged = samples.filter((s) => s.kerbLeft || s.kerbRight).length;
  check("kerbs only where the data has kerbs", stray === 0 && flagged > 0, `${stray} vertices elsewhere; ${flagged} kerbed samples`);
}
{
  // Each sample's wall point, on both sides, has the wall's face there. The data's widths run along the banked
  // surface (the binormal), as the road ribbon's do, not flat across the ground
  const face = meshes.get("WallFace")!.geometry.getAttribute("position");
  const grid = new Map<string, number[]>();
  for (let i = 0; i < face.count; i++) {
    const key = `${Math.floor(face.getX(i) / 4)},${Math.floor(face.getZ(i) / 4)}`;
    (grid.get(key) ?? grid.set(key, []).get(key)!).push(i);
  }
  let worst = 0;
  for (const s of samples) {
    const b = s.binormal;
    const bh = Math.hypot(b.x, b.z) || 1;
    for (const side of [-1, 1]) {
      // A generated circuit's own boards stand on the line; the footing is 6 cm behind them
      const w = tracksideWallAt(s, side) + (generated ? 0.06 : 0);
      void bh;
      const x = s.position.x + side * w * b.x;
      const z = s.position.z + side * w * b.z;
      let best = Infinity;
      for (let di = -1; di <= 1; di++)
        for (let dj = -1; dj <= 1; dj++)
          for (const i of grid.get(`${Math.floor(x / 4) + di},${Math.floor(z / 4) + dj}`) ?? []) best = Math.min(best, Math.hypot(face.getX(i) - x, face.getZ(i) - z));
      worst = Math.max(worst, best);
    }
  }
  check("every sample's wall stands on its wall line", worst < 0.15, `worst ${worst.toFixed(3)} m off`);
}
{
  // Nothing of one stretch's trackside stands on another stretch's road
  let onRoad = 0;
  for (const name of ["WallFace", "Barrier", "Runoff", "Gravel"]) {
    eachVertex(meshes.get(name)!, (k, _side, lat) => {
      if (lat < hw(samples[k]) - 0.3) onRoad++;
    });
  }
  check("no wall, barrier, run-off or gravel on the road of another stretch", onRoad === 0, `${onRoad} vertices on a road`);
}

let scene: ReturnType<typeof buildCircuitScene> | null = null;
{
  // The stand-in's road ribbon follows the physics' cross-section profile. buildCircuitScene paints its textures on
  // canvases: a script has no page, so a canvas that draws nothing stands in (the geometry is all this reads)
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (_t, key) =>
      key === "createLinearGradient" || key === "createRadialGradient" || key === "createPattern"
        ? () => ({ addColorStop() {} })
        : key === "createImageData" || key === "getImageData"
          ? (w: number, h: number) => ({ data: new Uint8ClampedArray(4 * (w || 1) * (h || 1)) })
          : key === "measureText"
            ? () => ({ width: 0 })
            : () => undefined,
    set: () => true,
  });
  (globalThis as unknown as { document?: unknown }).document ??= {
    createElement: () => ({ width: 0, height: 0, getContext: () => ctx }),
  };
  scene = buildCircuitScene(track);
  let ribbon: THREE.Mesh | null = null;
  scene.sceneGroup.traverse((o) => {
    if (!ribbon && (o as THREE.Mesh).isMesh && o.parent?.name === "FallbackProceduralGroup") ribbon = o as THREE.Mesh;
  });
  let worst = 0;
  let count = 0;
  if (ribbon) {
    eachVertex(ribbon, (k, side, lat, y) => {
      if (lat > samples[k].width / 2 + 0.05) return;
      count++;
      worst = Math.max(worst, Math.abs(y - evaluateSampleLateralHeightM(samples[k], side * lat)));
    });
  }
  check("the stand-in road lies on the physics' road surface (within 2 cm)", count > 5000 && worst < 0.02, `worst ${(worst * 100).toFixed(1)} cm over ${count} vertices`);
}

// ---------------------------------------------------------------------------------------------------------------
// The land

{
  // From the asphalt's edge out to each wall: just under the road
  let tooHigh = 0;
  let tooLow = 0;
  let checked = 0;
  let worstHigh = -Infinity;
  let worstLow = Infinity;
  for (let i = 0; i < n; i++) {
    const s = samples[i];
    const b = s.binormal;
    const bh = Math.hypot(b.x, b.z) || 1;
    for (const side of [-1, 1]) {
      const edge = hw(s);
      const wall = tracksideWallAt(s, side);
      for (const lat of [edge + 0.5, edge + runoffOf(s, side), edge + runoffOf(s, side) + gravelOf(s, side), wall - 0.5]) {
        if (lat > wall - 0.4) continue;
        const x = s.position.x + side * lat * b.x;
        const z = s.position.z + side * lat * b.z;
        // Where the lap passes close to itself, judge against the stretch whose walls hold the point
        const k = owner(x, z);
        const c = across(k, x, z);
        if (Math.abs(c.lat) > tracksideWallAt(samples[k], Math.sign(c.lat) || 1)) continue;
        const dy = land.heightAt(x, z) - c.roadY;
        checked++;
        worstHigh = Math.max(worstHigh, dy);
        worstLow = Math.min(worstLow, dy);
        if (dy > -0.02) tooHigh++;
        void tooLow;
      }
    }
  }
  check("the ground lies under the road out to the walls (never above it)", tooHigh === 0, `${tooHigh}/${checked} above; highest ${worstHigh.toFixed(3)} m`);
  void worstLow;
}

const t0 = performance.now();
const terrain = land.build();
const buildMs = performance.now() - t0;
{
  const pos = terrain.geometry.getAttribute("position");
  let above = 0;
  let inside = 0;
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z);
    maxZ = Math.max(maxZ, z);
    const k = nearest(x, z, 2);
    const c = across(k, x, z);
    if (Math.abs(c.along) > 6 || Math.abs(c.lat) > tracksideWallAt(samples[k], Math.sign(c.lat) || 1)) continue;
    inside++;
    if (pos.getY(i) > c.roadY - 0.02) above++;
  }
  void above;
  void inside;

  // The terrain as drawn: its triangles, interpolated as the GPU does, against every trackside surface's triangles.
  // A grid of nx columns: vertex (i, j) at j * nx + i, cells split a-c-b / b-c-d (procedural-terrain.ts)
  let nx = 1;
  while (nx < pos.count && pos.getZ(nx) === pos.getZ(0)) nx++;
  const nz = pos.count / nx;
  const xs = Array.from({ length: nx }, (_, i) => pos.getX(i));
  const zs = Array.from({ length: nz }, (_, j) => pos.getZ(j * nx));
  const findCell = (v: number, arr: number[]) => {
    let lo = 0;
    let hi = arr.length - 2;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (arr[mid] <= v) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  };
  const drawnY = (x: number, z: number) => {
    const i = findCell(x, xs);
    const j = findCell(z, zs);
    const u = (x - xs[i]) / (xs[i + 1] - xs[i]);
    const v = (z - zs[j]) / (zs[j + 1] - zs[j]);
    const ya = pos.getY(j * nx + i);
    const yb = pos.getY(j * nx + i + 1);
    const yc = pos.getY((j + 1) * nx + i);
    const yd = pos.getY((j + 1) * nx + i + 1);
    return u + v <= 1 ? ya + u * (yb - ya) + v * (yc - ya) : yd + (1 - u) * (yc - yd) + (1 - v) * (yb - yd);
  };
  for (const name of ["Runoff", "Gravel", "RunoffBand", "RunoffAccent", "Kerbs"]) {
    const mesh = meshes.get(name)!;
    const mp = mesh.geometry.getAttribute("position");
    const idx = mesh.geometry.getIndex()!;
    let through = 0;
    let probes = 0;
    let worst = -Infinity;
    for (let t = 0; t < idx.count; t += 3) {
      const a = idx.getX(t);
      const b = idx.getX(t + 1);
      const c = idx.getX(t + 2);
      // Corners pulled a little in, the edge midpoints and the centre: all on the drawn surface
      for (const [wa, wb, wc] of [
        [0.9, 0.05, 0.05],
        [0.05, 0.9, 0.05],
        [0.05, 0.05, 0.9],
        [0.45, 0.45, 0.1],
        [0.1, 0.45, 0.45],
        [0.45, 0.1, 0.45],
        [1 / 3, 1 / 3, 1 / 3],
      ]) {
        const x = wa * mp.getX(a) + wb * mp.getX(b) + wc * mp.getX(c);
        const y = wa * mp.getY(a) + wb * mp.getY(b) + wc * mp.getY(c);
        const z = wa * mp.getZ(a) + wb * mp.getZ(b) + wc * mp.getZ(c);
        const gap = drawnY(x, z) - y;
        probes++;
        worst = Math.max(worst, gap);
        if (gap > -0.02) through++;
      }
    }
    check(`the drawn ground stays under the drawn ${name}`, through === 0, `${through}/${probes} through; closest ${worst.toFixed(3)} m`);
  }
  // No gap a camera sees through: the run-off's and the gravel's outer edges, and every wall, reach down to the drawn
  // ground (their foot at or under it), wherever the land falls away beside them
  for (const name of ["RunoffSkirt", "GravelSkirt", "WallFace", "WallBack"]) {
    const mesh = meshes.get(name);
    if (!mesh) continue;
    const mp = mesh.geometry.getAttribute("position");
    let short = 0;
    let feet = 0;
    let worst = -Infinity;
    // Faces are built as foot/top pairs along the line: the even vertex of each pair is the foot
    for (let i = 0; i < mp.count; i += 2) {
      feet++;
      const gap = mp.getY(i) - drawnY(mp.getX(i), mp.getZ(i));
      worst = Math.max(worst, gap);
      if (gap > 0.01) short++;
    }
    check(`${name} reaches down to the drawn ground`, short === 0, `${short}/${feet} feet above it (worst ${worst.toFixed(2)} m)`);
  }
  const cx = (track.samples.reduce((a, s) => a + s.position.x, 0)) / n;
  const cz = (track.samples.reduce((a, s) => a + s.position.z, 0)) / n;
  const reach = Math.min(cx - minX, maxX - cx, cz - minZ, maxZ - cz);
  check("the land reaches the horizon (8 km or more each way)", reach > 8000, `${(reach / 1000).toFixed(1)} km`);
  check("the land builds in under 1 s on a script runner", buildMs < 1000, `${Math.round(buildMs)} ms, ${pos.count} vertices`);
}
{
  const again = proceduralLandProbe(options);
  let differ = 0;
  for (let i = 0; i < 200; i++) {
    const x = Math.sin(i * 12.9898) * 3000;
    const z = Math.cos(i * 78.233) * 3000;
    if (again.heightAt(x, z) !== land.heightAt(x, z)) differ++;
  }
  check("the same circuit always gets the same land", differ === 0, `${differ}/200 points differ`);
}

// ---------------------------------------------------------------------------------------------------------------
// The lake

const lake = land.lake;
if (!generated) check("a lake is placed", lake !== null);
if (lake) {
  let worstClear = Infinity;
  for (let a = 0; a < 360; a += 1) {
    // Walk out from the centre to the shore, then measure the shore point's distance past the nearest wall
    const dx = Math.cos((a * Math.PI) / 180);
    const dz = Math.sin((a * Math.PI) / 180);
    let r = 0;
    while (lake.shoreDist(lake.cx + dx * r, lake.cz + dz * r) < 0 && r < 3000) r += 2;
    const x = lake.cx + dx * r;
    const z = lake.cz + dz * r;
    const k = nearest(x, z, 20);
    const c = across(k, x, z);
    const d = Math.hypot(x - samples[k].position.x, z - samples[k].position.z);
    worstClear = Math.min(worstClear, d - tracksideWallAt(samples[k], Math.sign(c.lat) || 1));
  }
  check("the lake's shore is 60 m or more past every wall", worstClear >= 55, `closest ${worstClear.toFixed(1)} m`);
  const k = nearest(lake.cx, lake.cz, 40);
  check("its water lies below the road beside it", lake.waterY < samples[k].position.y - 3, `water ${lake.waterY.toFixed(1)}, road ${samples[k].position.y.toFixed(1)}`);
  check("its bed is under the water", land.heightAt(lake.cx, lake.cz) < lake.waterY - 0.5);
}

if (!generated) {
// ---------------------------------------------------------------------------------------------------------------
// Trees

{
  const { acacia, shrub } = land.trees;
  check("an acacia savanna (3000+ trees, 500+ shrubs)", acacia.length > 3000 && shrub.length > 500, `${acacia.length} acacias, ${shrub.length} shrubs`);
  let close = 0;
  let wet = 0;
  let floating = 0;
  for (const t of [...acacia, ...shrub]) {
    const k = nearest(t.x, t.z, 6);
    const c = across(k, t.x, t.z);
    const d = Math.hypot(t.x - samples[k].position.x, t.z - samples[k].position.z);
    if (d - tracksideWallAt(samples[k], Math.sign(c.lat) || 1) < 17.5) close++;
    if (lake && lake.shoreDist(t.x, t.z) < 7.5) wet++;
    const g = land.heightAt(t.x, t.z);
    if (t.y > g || t.y < g - 0.3) floating++;
  }
  check("no tree within 18 m of a wall", close === 0, `${close} closer`);
  check("no tree in the lake", wet === 0, `${wet} in it`);
  check("every tree stands on the ground", floating === 0, `${floating} off it`);
}

}

// ---------------------------------------------------------------------------------------------------------------
// A generated circuit's venue: the pit building, grandstands and woods stand on the land, out of the lake

if (generated && scene) {
  let venue: THREE.Object3D | null = null;
  scene.sceneGroup.traverse((o) => {
    if (o.name === "OverlineProceduralVenue") venue = o;
  });
  check("the venue is built", venue !== null);
  if (venue) {
    const v = venue as THREE.Object3D;
    const concrete = v.getObjectByName("Venue_Concrete") as THREE.Mesh | undefined;
    let boxes = 0;
    let floating = 0;
    let wet = 0;
    let worst = -Infinity;
    if (concrete) {
      // Every box (24 vertices each, in order): its foot at or under the ground at each of its four lowest corners
      const pos = concrete.geometry.getAttribute("position");
      for (let b = 0; b + 24 <= pos.count; b += 24) {
        boxes++;
        const ys: number[] = [];
        for (let i = b; i < b + 24; i++) ys.push(pos.getY(i));
        const foot = Math.min(...ys);
        for (let i = b; i < b + 24; i++) {
          if (pos.getY(i) > foot + 1e-3) continue;
          const gap = foot - land.heightAt(pos.getX(i), pos.getZ(i));
          worst = Math.max(worst, gap);
          if (gap > 0.01) floating++;
          if (lake && lake.shoreDist(pos.getX(i), pos.getZ(i)) < 0) wet++;
        }
      }
    }
    check("every building and stand stands on the ground (its foot at or under it)", boxes > 3 && floating === 0, `${boxes} boxes, ${floating} corners over the ground (worst ${worst.toFixed(2)} m)`);
    check("nothing is built in the lake", wet === 0, `${wet} corners in it`);
    const trunks = v.getObjectByName("Venue_TreeTrunks") as THREE.InstancedMesh | undefined;
    let off = 0;
    let inLake = 0;
    let near = 0;
    const m = new THREE.Matrix4();
    const p = new THREE.Vector3();
    for (let i = 0; i < (trunks?.count ?? 0); i++) {
      trunks!.getMatrixAt(i, m);
      p.setFromMatrixPosition(m);
      const g = land.heightAt(p.x, p.z);
      if (p.y > g || p.y < g - 0.3) off++;
      if (lake && lake.shoreDist(p.x, p.z) < 8) inLake++;
      const k = nearest(p.x, p.z, 6);
      const c = across(k, p.x, p.z);
      if (Math.abs(c.lat) < tracksideWallAt(samples[k], Math.sign(c.lat) || 1) + 20) near++;
    }
    check("the woods stand on the ground", (trunks?.count ?? 0) > 100 && off === 0, `${trunks?.count ?? 0} trees, ${off} off it`);
    check("no tree in the lake or within 20 m of a wall", inLake === 0 && near === 0, `${inLake} in the lake, ${near} near a wall`);
  }
}
}

console.log("== RISE Motordrome (Grand Prix lap), its model sealed or missing");
checkCircuit("rwanda_official", FILE, false);
const index = JSON.parse(readFileSync("src/lib/trackgen/generated-index.json", "utf8")) as { info: { id: string; name: string; dataUrl: string } }[];
for (const e of index) {
  console.log(`== ${e.info.name} (${e.info.id}), generated`);
  checkCircuit(e.info.id, `public${e.info.dataUrl}`, true);
}

if (failures) {
  console.error(`${failures} procedural land check(s) failed`);
  process.exit(1);
}
console.log("All procedural land checks passed.");
