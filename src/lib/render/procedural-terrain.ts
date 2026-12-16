import * as THREE from "three";
import type { TrackSamplePoint } from "@/types/f1";
import { evaluateSampleLateralHeightM } from "@/lib/track-data";
import { createGltfLoader } from "@/lib/render/gltf-loader";
import { withBasePath } from "@/lib/base-path";
import { attachSceneryInstances } from "@/lib/render/scenery-instances";
import { buildLandLife } from "@/lib/render/land-life";
import { buildFlora, floraTint, FLORA, type FloraBiome, type FloraKind, type FloraSpot } from "@/lib/render/biome-flora";
import { buildBuildings, buildStreets, FOOT, placeBuildings, type BuildingSpot, type LandSite, type Settlement, type Street } from "@/lib/render/land-buildings";

/**
 * Overline: the land round a circuit whose own model can't be had (it is missing, or sealed for builds without the
 * content key: docs/HOSTED-CONTENT.md). Without it the procedural stand-in is a road and its run-off hanging over a
 * flat plane at the lap's lowest point, which on a circuit with real elevation (RISE climbs 191 m a lap over a 78 m
 * range) looks like a ribbon in the sky. This builds, from track_data.json alone:
 *
 *  - Terrain: one height field whose spacing is fine round the circuit (7 m) and widens geometrically to the horizon
 *    (about 9 km out). Next to the road it sits just under the road's own surface, banking included, so the run-off
 *    meets the ground; past the walls it eases into rolling hills (larger and steeper with distance, the "thousand
 *    hills" a Rwandan horizon has) round a smooth base drawn from the lap's own heights. Coloured per vertex:
 *    savanna grass and dry grass near the circuit, bare red earth on cut slopes, and patchwork smallholdings on the
 *    far hills.
 *  - A lake in the low ground beside the lap (circuits are set on lakes often enough, and RISE's site has one),
 *    kept at least 60 m from the walls everywhere, with a shelving shore.
 *  - Acacia savanna and shrubs from the circuit's foliage file when there is one (the tree models only: every spot
 *    is placed here), arranged in the tile and level-of-detail layout `attachSceneryInstances` already draws.
 *
 * Visual only, like procedural-venue.ts: physics, the AI and the race run on track_data.json. Nothing stands within
 * 18 m of a wall. Seeded from the circuit's id: a circuit always looks the same.
 */

export interface ProceduralTerrainOptions {
  id: string;
  samples: readonly TrackSamplePoint[];
  /** Distance from the centre line to the outer face of the wall on a side (-1 left, +1 right) */
  wallOuterAt: (s: TrackSamplePoint, side: number) => number;
  /** The circuit's foliage file (tree and shrub models), if it has one */
  foliageUrl?: string;
  /**
   * How far out the paved run-off and gravel reach on a side (from the centre line, m), when the stand-in draws them
   * (f1-trackside.ts): the ground sits deeper under them than under the grass, so its triangles never show through
   */
  pavedOuterAt?: (s: TrackSamplePoint, side: number) => number;
  /** That file already loaded (the circuit's own scenery load), used in place of loading it again */
  foliage?: Promise<THREE.Object3D | null>;
  /** Fewer trees on a weak device */
  light?: boolean;
  /**
   * The land's palette: "savanna" (grass and dry grass, red earth: East Africa's highlands) or "temperate" (greener
   * meadow and woodland, brown earth). Default savanna
   */
  biome?: "savanna" | "temperate" | "arid" | "coastal" | "highland";
  /** What stands round it: farms and villages (default), a town, or a city (trackgen/identity.ts circuitSettlement) */
  settlement?: Settlement;
}

// ---------------------------------------------------------------------------------------------------------------
// Noise

function rngFor(id: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 2D gradient noise in about [-1, 1] */
class Noise2 {
  private readonly perm = new Uint8Array(512);
  constructor(rand: () => number) {
    const p = Array.from({ length: 256 }, (_, i) => i);
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [p[i], p[j]] = [p[j], p[i]];
    }
    for (let i = 0; i < 512; i++) this.perm[i] = p[i & 255];
  }
  private grad(h: number, x: number, y: number): number {
    switch (h & 7) {
      case 0: return x + y;
      case 1: return x - y;
      case 2: return -x + y;
      case 3: return -x - y;
      case 4: return x;
      case 5: return -x;
      case 6: return y;
      default: return -y;
    }
  }
  at(x: number, y: number): number {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = x - xi;
    const yf = y - yi;
    const u = xf * xf * xf * (xf * (xf * 6 - 15) + 10);
    const v = yf * yf * yf * (yf * (yf * 6 - 15) + 10);
    const X = xi & 255;
    const Y = yi & 255;
    const p = this.perm;
    const aa = p[p[X] + Y];
    const ab = p[p[X] + Y + 1];
    const ba = p[p[X + 1] + Y];
    const bb = p[p[X + 1] + Y + 1];
    const x1 = this.grad(aa, xf, yf) + u * (this.grad(ba, xf - 1, yf) - this.grad(aa, xf, yf));
    const x2 = this.grad(ab, xf, yf - 1) + u * (this.grad(bb, xf - 1, yf - 1) - this.grad(ab, xf, yf - 1));
    return (x1 + v * (x2 - x1)) * 0.7;
  }
  fbm(x: number, y: number, octaves: number): number {
    let sum = 0;
    let amp = 1;
    let norm = 0;
    let f = 1;
    for (let i = 0; i < octaves; i++) {
      sum += amp * this.at(x * f + i * 17.3, y * f - i * 9.1);
      norm += amp;
      amp *= 0.5;
      f *= 2.03;
    }
    return sum / norm;
  }
  /** Rounded ridges, 0 to 1: hills with soft crests */
  ridged(x: number, y: number, octaves: number): number {
    let sum = 0;
    let amp = 1;
    let norm = 0;
    let f = 1;
    for (let i = 0; i < octaves; i++) {
      const n = 1 - Math.abs(this.at(x * f + i * 31.7, y * f + i * 5.3));
      sum += amp * n * n;
      norm += amp;
      amp *= 0.5;
      f *= 2.1;
    }
    return sum / norm;
  }
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

// ---------------------------------------------------------------------------------------------------------------
// The circuit, as the land sees it

interface Nearest {
  /** Horizontal distance to the nearest sample's centre point (m) */
  d: number;
  /** That sample */
  k: number;
}

/**
 * Nearest-sample lookup: the samples bucketed on a dense grid of 32 m cells (compressed rows), with each cell's
 * distance in cells to the nearest occupied one, so a point out on the plains (most of the land's vertices) is known
 * to be far from the circuit without searching, and one near it starts at the right ring
 */
class TrackField {
  readonly reach: Float32Array;
  readonly minX!: number;
  readonly maxX!: number;
  readonly minZ!: number;
  readonly maxZ!: number;
  readonly minY!: number;
  readonly cx!: number;
  readonly cz!: number;
  /** Every 8th sample: the smooth base the far land rests on */
  private readonly coarse: { x: number; z: number; y: number }[] = [];
  private readonly gx0: number;
  private readonly gz0: number;
  private readonly gw: number;
  private readonly gh: number;
  private readonly start: Int32Array;
  private readonly items: Int32Array;
  /** Chebyshev distance in cells to the nearest occupied cell, capped at 255 */
  private readonly ring: Uint8Array;
  private static readonly MAX_RINGS = 24;

  /** Paved run-off and gravel's outer edge per side (m from the centre line): left, right */
  readonly paved: [Float32Array, Float32Array];
  /** The wall line per side (m from the centre line): left, right */
  readonly wallAt: [Float32Array, Float32Array];
  /** Where gravel starts per side (m from the centre line; the paved edge where there is none): left, right */
  readonly gravelFrom: [Float32Array, Float32Array];

  constructor(
    readonly samples: readonly TrackSamplePoint[],
    wallOuterAt: ProceduralTerrainOptions["wallOuterAt"],
    pavedOuterAt?: ProceduralTerrainOptions["pavedOuterAt"],
    private readonly cell = 32
  ) {
    this.reach = new Float32Array(samples.length);
    this.wallAt = [Float32Array.from(samples, (s) => wallOuterAt(s, -1)), Float32Array.from(samples, (s) => wallOuterAt(s, 1))];
    const gravelStart = (s: TrackSamplePoint, side: number) => {
      const g = Math.max(0, (side < 0 ? s.gravelLeftM : s.gravelRightM) ?? 0);
      const edge = pavedOuterAt ? pavedOuterAt(s, side) : s.width * 0.5;
      return g > 0.3 ? edge - g - 0.5 : edge + 1;
    };
    this.gravelFrom = [Float32Array.from(samples, (s) => gravelStart(s, -1)), Float32Array.from(samples, (s) => gravelStart(s, 1))];
    this.paved = [
      Float32Array.from(samples, (s) => (pavedOuterAt ? pavedOuterAt(s, -1) : s.width * 0.5)),
      Float32Array.from(samples, (s) => (pavedOuterAt ? pavedOuterAt(s, 1) : s.width * 0.5)),
    ];
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, minY = Infinity;
    samples.forEach((s, i) => {
      this.reach[i] = Math.max(wallOuterAt(s, -1), wallOuterAt(s, 1), s.width * 0.5 + 6);
      const p = s.position;
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minZ = Math.min(minZ, p.z);
      maxZ = Math.max(maxZ, p.z);
      minY = Math.min(minY, p.y);
      if (i % 8 === 0) this.coarse.push({ x: p.x, z: p.z, y: p.y });
    });
    Object.assign(this, { minX, maxX, minZ, maxZ, minY, cx: (minX + maxX) / 2, cz: (minZ + maxZ) / 2 });

    // The grid: the circuit's box and as many cells again round it as the furthest search reaches
    const margin = TrackField.MAX_RINGS + 2;
    this.gx0 = Math.floor(minX / cell) - margin;
    this.gz0 = Math.floor(minZ / cell) - margin;
    this.gw = Math.floor(maxX / cell) + margin - this.gx0 + 1;
    this.gh = Math.floor(maxZ / cell) + margin - this.gz0 + 1;
    const cells = this.gw * this.gh;
    const counts = new Int32Array(cells + 1);
    const cellOf = samples.map((s) => (Math.floor(s.position.z / cell) - this.gz0) * this.gw + (Math.floor(s.position.x / cell) - this.gx0));
    for (const c of cellOf) counts[c + 1]++;
    for (let i = 0; i < cells; i++) counts[i + 1] += counts[i];
    this.start = counts;
    this.items = new Int32Array(samples.length);
    const fill = counts.slice(0, cells);
    cellOf.forEach((c, i) => (this.items[fill[c]++] = i));
    // Two-pass chamfer distance (Chebyshev) to the nearest occupied cell
    const ring = new Uint8Array(cells).fill(255);
    for (let c = 0; c < cells; c++) if (counts[c + 1] > counts[c]) ring[c] = 0;
    const w = this.gw;
    for (let j = 0; j < this.gh; j++) {
      for (let i = 0; i < w; i++) {
        const c = j * w + i;
        let v = ring[c];
        if (i > 0) v = Math.min(v, ring[c - 1] + 1);
        if (j > 0) {
          v = Math.min(v, ring[c - w] + 1);
          if (i > 0) v = Math.min(v, ring[c - w - 1] + 1);
          if (i < w - 1) v = Math.min(v, ring[c - w + 1] + 1);
        }
        ring[c] = Math.min(255, v);
      }
    }
    for (let j = this.gh - 1; j >= 0; j--) {
      for (let i = w - 1; i >= 0; i--) {
        const c = j * w + i;
        let v = ring[c];
        if (i < w - 1) v = Math.min(v, ring[c + 1] + 1);
        if (j < this.gh - 1) {
          v = Math.min(v, ring[c + w] + 1);
          if (i < w - 1) v = Math.min(v, ring[c + w + 1] + 1);
          if (i > 0) v = Math.min(v, ring[c + w - 1] + 1);
        }
        ring[c] = Math.min(255, v);
      }
    }
    this.ring = ring;
  }

  /** The nearest sample within `maxRings` cells, else the distance as at least that far */
  nearest(x: number, z: number, maxRings = 8): Nearest {
    const rings = Math.min(maxRings, TrackField.MAX_RINGS);
    const far = { d: (rings + 1) * this.cell, k: -1 };
    const ci = Math.floor(x / this.cell) - this.gx0;
    const cj = Math.floor(z / this.cell) - this.gz0;
    if (ci < 0 || cj < 0 || ci >= this.gw || cj >= this.gh) return far;
    const first = this.ring[cj * this.gw + ci];
    if (first > rings) return far;
    let best = Infinity;
    let bestK = -1;
    for (let r = first; r <= rings; r++) {
      for (let j = -r; j <= r; j++) {
        const row = cj + j;
        if (row < 0 || row >= this.gh) continue;
        const edgeRow = Math.abs(j) === r;
        for (let i = -r; i <= r; i += edgeRow ? 1 : 2 * r) {
          const col = ci + i;
          if (col < 0 || col >= this.gw) continue;
          const c = row * this.gw + col;
          for (let q = this.start[c]; q < this.start[c + 1]; q++) {
            const k = this.items[q];
            const p = this.samples[k].position;
            const dx = p.x - x;
            const dz = p.z - z;
            const d2 = dx * dx + dz * dz;
            if (d2 < best) {
              best = d2;
              bestK = k;
            }
          }
          if (r === 0) break;
        }
      }
      // Anything in a further ring is at least r * cell away
      if (bestK >= 0 && Math.sqrt(best) <= r * this.cell) break;
    }
    return bestK < 0 ? far : { d: Math.sqrt(best), k: bestK };
  }

  /** Sample k's surface carried sideways to (x, z), with how far along the lap from k the point lies */
  /** Signed distance across sample k's surface to (x, z) (+ right), as the physics measures it */
  lateralOf(k: number, x: number, z: number): number {
    const s = this.samples[k];
    const b = s.binormal;
    const bh2 = b.x * b.x + b.z * b.z || 1;
    return ((x - s.position.x) * b.x + (z - s.position.z) * b.z) / bh2;
  }

  private sideways(k: number, x: number, z: number): { y: number; along: number } {
    const s = this.samples[k];
    const b = s.binormal;
    const bh = Math.hypot(b.x, b.z) || 1;
    const t = s.tangent;
    const th = Math.hypot(t.x, t.z) || 1;
    const dx = x - s.position.x;
    const dz = z - s.position.z;
    // Across the ground, then along the banked surface, as the physics measures it
    const lateral = (dx * b.x + dz * b.z) / (bh * bh);
    const reach = this.reach[k];
    return { y: evaluateSampleLateralHeightM(s, Math.max(-reach, Math.min(reach, lateral))), along: (dx * t.x + dz * t.z) / th };
  }

  /**
   * The nearest sample of another stretch of the lap than sample k's (more than `gap` samples away along it), within
   * `maxRings` cells: where two stretches pass close, the one across from k
   */
  nearestOther(x: number, z: number, k: number, gap: number, maxRings = 4): Nearest {
    const n = this.samples.length;
    const rings = Math.min(maxRings, TrackField.MAX_RINGS);
    const far = { d: (rings + 1) * this.cell, k: -1 };
    const ci = Math.floor(x / this.cell) - this.gx0;
    const cj = Math.floor(z / this.cell) - this.gz0;
    if (ci < 0 || cj < 0 || ci >= this.gw || cj >= this.gh) return far;
    let best = Infinity;
    let bestK = -1;
    for (let j = -rings; j <= rings; j++) {
      const row = cj + j;
      if (row < 0 || row >= this.gh) continue;
      for (let i = -rings; i <= rings; i++) {
        const col = ci + i;
        if (col < 0 || col >= this.gw) continue;
        const c = row * this.gw + col;
        for (let q = this.start[c]; q < this.start[c + 1]; q++) {
          const idx = this.items[q];
          const along = Math.abs(idx - k);
          if (Math.min(along, n - along) <= gap) continue;
          const p = this.samples[idx].position;
          const d2 = (p.x - x) ** 2 + (p.z - z) ** 2;
          if (d2 < best) {
            best = d2;
            bestK = idx;
          }
        }
      }
    }
    return bestK < 0 ? far : { d: Math.sqrt(best), k: bestK };
  }

  /**
   * The highest the ground may stand at (x, z) beside sample k's stretch: 32 cm under its surface over its paved
   * run-off and gravel, 10 cm under it (flush grass) out to its wall and for a land cell (7 m) past it, then rising
   * 0.6 m a metre: an embankment, or where that can't make up the height, a drop at the wall that the wall retains
   * (f1-trackside.ts takes walls down to the ground). Flat for a cell past the wall, so the land's triangles across
   * the wall line never lift the ground inside it. No limit where (x, z) isn't beside sample k (8 m along from it)
   */
  embankment(k: number, x: number, z: number): number {
    const s = this.samples[k];
    const t = s.tangent;
    const th = Math.hypot(t.x, t.z) || 1;
    const along = ((x - s.position.x) * t.x + (z - s.position.z) * t.z) / th;
    if (Math.abs(along) > 8) return Infinity;
    const lat = this.lateralOf(k, x, z);
    const side = lat < 0 ? 0 : 1;
    const pastPaved = Math.abs(lat) - this.paved[side][k];
    const pastWall = Math.abs(lat) - this.wallAt[side][k];
    const clearance = pastPaved < 0.5 ? (Math.abs(lat) > this.gravelFrom[side][k] ? 0.45 : 0.32) : 0.1;
    return this.roadY(k, x, z) - clearance + 0.6 * Math.max(0, pastWall - 7);
  }

  /** Whether (x, z) lies between sample k's walls, and how far past them it is (m; negative inside) */
  pastWalls(k: number, x: number, z: number): number {
    const lat = this.lateralOf(k, x, z);
    return Math.abs(lat) - this.wallAt[lat < 0 ? 0 : 1][k];
  }

  /**
   * The circuit's surface at (x, z), as the physics has it (the road's cross-section profile, its outer slope carried
   * on), out to the walls: blended between the two samples the point lies between, as the run-off drawn there is. From
   * one sample alone the far run-off of a wide corner (40 m out, where each sample's outer slope is carried on)
   * steps from sample to sample by more than the ground's clearance under it.
   */
  roadY(k: number, x: number, z: number): number {
    const n = this.samples.length;
    const here = this.sideways(k, x, z);
    const k2 = here.along >= 0 ? (k + 1) % n : (k - 1 + n) % n;
    const there = this.sideways(k2, x, z);
    const span = Math.abs(here.along) + Math.abs(there.along);
    const t = span > 1e-6 ? Math.abs(here.along) / span : 0;
    return lerp(here.y, there.y, Math.min(1, Math.max(0, t)));
  }

  /** The lap's heights spread over the land (inverse distance weighting), at one point */
  private baseYExact(x: number, z: number): number {
    let w = 0;
    let sum = 0;
    for (const c of this.coarse) {
      const dx = c.x - x;
      const dz = c.z - z;
      const d2 = dx * dx + dz * dz + 900;
      const wi = 1 / (d2 * d2);
      w += wi;
      sum += wi * c.y;
    }
    return sum / w;
  }

  /** The exact base at the corners of 40 m cells, filled as they are first asked for */
  private readonly baseCache = new Map<number, number>();
  private static readonly BASE_CELL = 40;

  private baseCorner(i: number, j: number): number {
    const key = (i + 32768) * 65536 + (j + 32768);
    let y = this.baseCache.get(key);
    if (y === undefined) {
      y = this.baseYExact(i * TrackField.BASE_CELL, j * TrackField.BASE_CELL);
      this.baseCache.set(key, y);
    }
    return y;
  }

  /**
   * The lap's heights spread smoothly over the land: the weighting's own value at 40 m cell corners, bilinear between
   * them (the field is smooth at that scale: it varies over hundreds of metres), which takes the land's build from
   * one weighting per vertex to one per cell corner
   */
  baseY(x: number, z: number): number {
    const c = TrackField.BASE_CELL;
    const fx = x / c;
    const fz = z / c;
    const i = Math.floor(fx);
    const j = Math.floor(fz);
    const tx = fx - i;
    const tz = fz - j;
    const a = lerp(this.baseCorner(i, j), this.baseCorner(i + 1, j), tx);
    const b = lerp(this.baseCorner(i, j + 1), this.baseCorner(i + 1, j + 1), tx);
    return lerp(a, b, tz);
  }
}

// ---------------------------------------------------------------------------------------------------------------
// The lake

interface Lake {
  cx: number;
  cz: number;
  /** Shore radius per angle step */
  radius: Float32Array;
  waterY: number;
}

const LAKE_STEPS = 160;

function lakeRadiusAt(lake: Lake, x: number, z: number): { dist: number; r: number } {
  const dx = x - lake.cx;
  const dz = z - lake.cz;
  const dist = Math.hypot(dx, dz);
  const a = ((Math.atan2(dz, dx) / (Math.PI * 2)) + 1) % 1;
  const f = a * LAKE_STEPS;
  const i0 = Math.floor(f) % LAKE_STEPS;
  const i1 = (i0 + 1) % LAKE_STEPS;
  const r = lerp(lake.radius[i0], lake.radius[i1], f - Math.floor(f));
  return { dist, r };
}

/** Signed distance from the shore, roughly: negative in the water */
function lakeShoreDist(lake: Lake | null, x: number, z: number): number {
  if (!lake) return Infinity;
  const { dist, r } = lakeRadiusAt(lake, x, z);
  return dist - r;
}

function placeLake(field: TrackField, noise: Noise2): Lake | null {
  const CLEAR = 60;
  const R = 340;
  // Low ground first: the lap's lowest stretches, then out from them on either side
  const order = field.samples.map((s, i) => i).sort((a, b) => field.samples[a].position.y - field.samples[b].position.y);
  let best: { x: number; z: number; score: number } | null = null;
  for (const k of order.slice(0, Math.max(10, Math.floor(order.length * 0.3)))) {
    if (k % 3) continue;
    const s = field.samples[k];
    const b = s.binormal;
    const bh = Math.hypot(b.x, b.z) || 1;
    for (const side of [-1, 1]) {
      for (const out of [R * 0.8, R * 1.05, R * 1.3]) {
        const x = s.position.x + (side * b.x * (field.reach[k] + CLEAR + out)) / bh;
        const z = s.position.z + (side * b.z * (field.reach[k] + CLEAR + out)) / bh;
        // How much water fits here: the clear radius round the centre
        const n = field.nearest(x, z, 24);
        if (n.k < 0) continue;
        const room = n.d - field.reach[n.k] - CLEAR;
        if (room < R * 0.6) continue;
        // A lake close beside the lap, in its low ground, not out in the infield's middle
        const score = Math.min(room, R) * 2 - field.baseY(x, z) * 3 - Math.max(0, room - R) * 1.5;
        if (!best || score > best.score) best = { x, z, score };
      }
    }
  }
  if (!best) return null;
  const radius = new Float32Array(LAKE_STEPS);
  for (let i = 0; i < LAKE_STEPS; i++) {
    const a = (i / LAKE_STEPS) * Math.PI * 2;
    const wobble = 1 + 0.28 * noise.fbm(Math.cos(a) * 1.6 + 40, Math.sin(a) * 1.6 + 40, 3) + 0.35 * Math.cos(2 * a + 0.7);
    let r = R * Math.max(0.45, wobble);
    // Shrink back from the walls along each ray
    for (let t = 20; t <= r + CLEAR; t += 10) {
      const x = best.x + Math.cos(a) * t;
      const z = best.z + Math.sin(a) * t;
      const n = field.nearest(x, z, 6);
      if (n.k >= 0 && n.d < field.reach[n.k] + CLEAR) {
        r = Math.min(r, t - 10);
        break;
      }
    }
    radius[i] = Math.max(40, r);
  }
  // Smooth the shore a little
  for (let pass = 0; pass < 3; pass++) {
    const copy = radius.slice();
    for (let i = 0; i < LAKE_STEPS; i++) radius[i] = Math.min(copy[i], (copy[(i + LAKE_STEPS - 1) % LAKE_STEPS] + copy[i] * 2 + copy[(i + 1) % LAKE_STEPS]) / 4);
  }
  // The water lies below the lap's nearest stretch
  const n = field.nearest(best.x, best.z, 24);
  const nearY = n.k >= 0 ? field.samples[n.k].position.y : field.minY;
  const waterY = Math.min(nearY, field.baseY(best.x, best.z)) - 7;
  return { cx: best.x, cz: best.z, radius, waterY };
}

// ---------------------------------------------------------------------------------------------------------------
// Heights and colours

interface Land {
  field: TrackField;
  noise: Noise2;
  lake: Lake | null;
}

interface Point {
  y: number;
  /** Distance past the walls (m); negative between them */
  past: number;
  shore: number;
}

function heightAt(land: Land, x: number, z: number): Point {
  const { field, noise, lake } = land;
  const n = field.nearest(x, z, 8);
  const past = n.k >= 0 ? n.d - field.reach[n.k] : n.d;
  const fromCentre = Math.hypot(x - field.cx, z - field.cz);
  const span = Math.max(field.maxX - field.minX, field.maxZ - field.minZ) * 0.5;
  const out = Math.max(0, fromCentre - span);

  // Natural land: the lap's base, rolling hills that grow with distance from the walls, and big far hills
  const base = field.baseY(x, z);
  const near = smooth(10, 380, past);
  const rolling = noise.fbm(x / 520, z / 520, 4) * 16 + noise.fbm(x / 140, z / 140, 3) * 3.5;
  const far = noise.ridged(x / 1500, z / 1500, 4) * 210 * smooth(300, 3500, out) + noise.fbm(x / 3000, z / 3000, 2) * 60 * smooth(0, 2500, out);
  let y = base + rolling * near + far;

  // The lake's basin, with a shelving shore
  const shore = lakeShoreDist(lake, x, z);
  if (lake && shore < 90) {
    const bed = lake.waterY - 1.2 - Math.min(9, Math.max(0, -shore) * 0.06);
    const bank = lake.waterY + 0.8 + Math.max(0, shore) * 0.04;
    y = shore < 0 ? bed : lerp(Math.min(y, bank), y, smooth(0, 90, shore));
  }

  // Where two stretches of the lap pass close, at different heights: the ground near the other stretch is held under a
  // slope rising 0.6 m a metre (an embankment) from 32 cm under its paved edge, so it never comes up through that
  // stretch's run-off however the land's triangles fall. Where the embankment can't make up the difference, the walls
  // and the run-off's edges reach down to the ground as retaining walls (f1-trackside.ts)
  let embankment = Infinity;
  if (n.k >= 0) {
    const other = field.nearestOther(x, z, n.k, 24, 3);
    if (other.k >= 0) embankment = field.embankment(other.k, x, z);
  }
  // Beside the circuit: just under the road and its run-off, easing out into the land past the walls
  if (n.k >= 0) {
    // 32 cm down under the paved run-off and gravel (and the road), easing up to 10 cm under the grass verge past them:
    // the land's 7 m triangles average over the circuit's curved surface by a few centimetres, never this much
    const lat = field.lateralOf(n.k, x, z);
    const pavedEdge = field.paved[lat < 0 ? 0 : 1][n.k];
    // 45 cm under gravel (laid lower than the asphalt), 32 under the paved run-off and road, 10 under the grass
    const gravelFrom = field.gravelFrom[lat < 0 ? 0 : 1][n.k];
    const underPaved = Math.abs(lat) > gravelFrom ? 0.45 : 0.32;
    const clearance = lerp(underPaved, 0.1, smooth(pavedEdge + 0.5, pavedEdge + 5, Math.abs(lat)));
    const road = field.roadY(n.k, x, z) - clearance;
    // Past this stretch's own wall on this side (not the farther of its two walls)
    const pastHere = field.pastWalls(n.k, x, z);
    const t = smooth(1, 45, pastHere);
    y = lerp(road, y, t);
    if (pastHere < 2) y = Math.min(y, road);
    return { y: Math.min(y, embankment), past: pastHere, shore };
  }
  return { y, past, shore };
}

interface Palette {
  grass: THREE.Color;
  grassLush: THREE.Color;
  dry: THREE.Color;
  straw: THREE.Color;
  earth: THREE.Color;
  earthDark: THREE.Color;
  verge: THREE.Color;
  farmA: THREE.Color;
  farmB: THREE.Color;
  farmC: THREE.Color;
  banana: THREE.Color;
  mud: THREE.Color;
  /** How much of the dry grass shows (0..1) */
  dryShare: number;
  /**
   * The woods' canopy seen from afar, and how much of it the land shows where the wood noise runs high (biome-flora.ts
   * plants its woods by the same noise): beyond the modelled trees the far hills still read as forested
   */
  canopy?: THREE.Color;
  canopyShare?: number;
  /** biome-flora.ts's `cover` for this land, so the canopy follows the woods */
  woodCover?: number;
  /** Snow on the high far ridges (the highlands) */
  snowAbove?: number;
}

const PALETTES: Record<"savanna" | "temperate" | "arid" | "coastal" | "highland", Palette> = {
  // desert: sand and ochre, scrub where there is any, little green
  arid: {
    grass: new THREE.Color("#a08a55"),
    grassLush: new THREE.Color("#7d7a45"),
    dry: new THREE.Color("#c9ae78"),
    straw: new THREE.Color("#d8bf8a"),
    earth: new THREE.Color("#b5733f"),
    earthDark: new THREE.Color("#8c5530"),
    verge: new THREE.Color("#9c8a52"),
    farmA: new THREE.Color("#a99a62"),
    farmB: new THREE.Color("#c2a86e"),
    farmC: new THREE.Color("#8a8350"),
    banana: new THREE.Color("#6a7040"),
    mud: new THREE.Color("#8a6a45"),
    dryShare: 1,
  },
  // by the sea: bright grass, pale sandy earth
  coastal: {
    grass: new THREE.Color("#5f8a3a"),
    grassLush: new THREE.Color("#4a7a33"),
    dry: new THREE.Color("#b9b07a"),
    straw: new THREE.Color("#d6cc95"),
    earth: new THREE.Color("#c2a77a"),
    earthDark: new THREE.Color("#9c8660"),
    verge: new THREE.Color("#5c8a38"),
    farmA: new THREE.Color("#6a9440"),
    farmB: new THREE.Color("#aaa865"),
    farmC: new THREE.Color("#4f8036"),
    banana: new THREE.Color("#3a6a2e"),
    mud: new THREE.Color("#8d7a5a"),
    dryShare: 0.5,
    canopy: new THREE.Color("#2f5a2a"),
    canopyShare: 0.45,
    woodCover: 0.02,
  },
  // highlands: dark wet grass, grey rock, peat
  highland: {
    grass: new THREE.Color("#3f6332"),
    grassLush: new THREE.Color("#2f5228"),
    dry: new THREE.Color("#6c7a50"),
    straw: new THREE.Color("#8b8a62"),
    earth: new THREE.Color("#6a6660"),
    earthDark: new THREE.Color("#4a4744"),
    verge: new THREE.Color("#3d6230"),
    farmA: new THREE.Color("#466b36"),
    farmB: new THREE.Color("#7c8358"),
    farmC: new THREE.Color("#33582b"),
    banana: new THREE.Color("#2a4a24"),
    mud: new THREE.Color("#433b30"),
    dryShare: 0.2,
    canopy: new THREE.Color("#1d3523"),
    canopyShare: 0.92,
    woodCover: 0.18,
    snowAbove: 150,
  },
  savanna: {
    grass: new THREE.Color("#58752a"),
    grassLush: new THREE.Color("#3e6322"),
    dry: new THREE.Color("#9a8a4c"),
    straw: new THREE.Color("#b8a064"),
    earth: new THREE.Color("#93492b"),
    earthDark: new THREE.Color("#6e3622"),
    verge: new THREE.Color("#4e7428"),
    farmA: new THREE.Color("#5c7d2c"),
    farmB: new THREE.Color("#8b8a3e"),
    farmC: new THREE.Color("#3f6526"),
    banana: new THREE.Color("#2f5a24"),
    mud: new THREE.Color("#5b4a33"),
    dryShare: 1,
  },
  temperate: {
    grass: new THREE.Color("#4f7a2c"),
    grassLush: new THREE.Color("#3a6625"),
    dry: new THREE.Color("#7f8a45"),
    straw: new THREE.Color("#a49a5c"),
    earth: new THREE.Color("#6f5236"),
    earthDark: new THREE.Color("#4f3a27"),
    verge: new THREE.Color("#4a7a2a"),
    farmA: new THREE.Color("#56802e"),
    farmB: new THREE.Color("#9a9a52"),
    farmC: new THREE.Color("#3b6a2a"),
    banana: new THREE.Color("#2e5426"),
    mud: new THREE.Color("#4a4232"),
    dryShare: 0.35,
    canopy: new THREE.Color("#2b4a22"),
    canopyShare: 0.8,
    woodCover: 0.08,
  },
};
let C: Palette = PALETTES.savanna;
const _w = new THREE.Color();

function hash2(i: number, j: number): number {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const _c = new THREE.Color();

function colourAt(land: Land, x: number, z: number, p: Point, slope: number, out: THREE.Color): void {
  const { noise } = land;
  const n1 = noise.fbm(x / 110 + 300, z / 110 - 200, 4);
  const n2 = noise.fbm(x / 28 - 80, z / 28 + 50, 3);
  const n3 = noise.at(x / 9 + 11, z / 9 - 7);
  // Savanna near the circuit: grass and dry grass in drifts, mottled at a few metres
  out.copy(C.grass).lerp(C.dry, smooth(-0.25, 0.2, n1) * C.dryShare).lerp(C.straw, smooth(0.15, 0.5, n1) * 0.7 * C.dryShare);
  out.lerp(C.grassLush, smooth(0.05, 0.45, -n2) * 0.5);
  out.multiplyScalar(0.9 + 0.18 * n3);
  // A mown verge along the walls
  out.lerp(C.verge, (1 - smooth(-20, 12, p.past)) * 0.55);
  // Farmland patchwork on the far hills: fields in a rotated grid, each its own crop
  const farm = smooth(500, 1400, p.past);
  if (farm > 0) {
    const a = 0.6;
    const u = (x * Math.cos(a) - z * Math.sin(a)) / 46;
    const v = (x * Math.sin(a) + z * Math.cos(a)) / 28;
    const iu = Math.floor(u + noise.at(x / 200, z / 200) * 1.5);
    const iv = Math.floor(v);
    const h = hash2(iu, iv);
    _c.copy(h < 0.3 ? C.farmA : h < 0.55 ? C.farmB : h < 0.8 ? C.farmC : h < 0.92 ? C.banana : C.earth);
    _c.multiplyScalar(0.9 + 0.2 * hash2(iv, iu));
    out.lerp(_c, farm * 0.85);
  }
  // The woods from afar: dark canopy where the flora's wood noise runs high, out past the modelled trees
  if (C.canopy && C.canopyShare) {
    const wood = smooth(0.0, 0.4, noise.fbm(x / 260 + 40, z / 260 - 90, 3) + (C.woodCover ?? 0));
    const away = smooth(200, 900, p.past);
    out.lerp(_c.copy(C.canopy).multiplyScalar(0.85 + 0.3 * n3), wood * away * C.canopyShare * (1 - smooth(0.5, 0.8, slope)));
  }
  // Red earth where the land is cut steep, and in worn patches
  const bare = Math.max(smooth(0.42, 0.75, slope), smooth(0.45, 0.7, n2) * 0.45 * (1 - farm));
  out.lerp(C.earth, bare);
  out.lerp(C.earthDark, smooth(0.75, 1.1, slope) * 0.5);
  // Snow on the far high ridges
  if (C.snowAbove !== undefined && p.y > C.snowAbove) out.lerp(_w.setRGB(0.92, 0.94, 0.97), smooth(C.snowAbove, C.snowAbove + 60, p.y + n1 * 30) * (1 - smooth(0.6, 0.95, slope) * 0.6));
  // Wet margin round the water
  if (p.shore < 30) out.lerp(C.mud, (1 - smooth(-2, 30, p.shore)) * 0.8);
}

/** Axis stations: 7 m apart round the circuit, widening by 6% a step to `far` beyond */
function stations(lo: number, hi: number, step: number, far: number): number[] {
  const inner: number[] = [];
  for (let v = lo; v <= hi; v += step) inner.push(v);
  const left: number[] = [];
  let d = step;
  let v = lo;
  while (v > lo - far) {
    d *= 1.06;
    v -= d;
    left.unshift(v);
  }
  const right: number[] = [];
  d = step;
  v = inner[inner.length - 1];
  while (v < hi + far) {
    d *= 1.06;
    v += d;
    right.push(v);
  }
  return [...left, ...inner, ...right];
}

function detailTexture(rand: () => number): THREE.Texture {
  // Scripts (the verify suites) build the land without a page: no canvas, a plain texture
  if (typeof document === "undefined") return new THREE.Texture();
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const img = ctx.createImageData(size, size);
  const noise = new Noise2(rand);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Tileable: noise on a torus
      const ax = (x / size) * Math.PI * 2;
      const ay = (y / size) * Math.PI * 2;
      const n = noise.fbm(Math.cos(ax) * 2 + Math.cos(ay) * 0.5 + 10, Math.sin(ax) * 2 + Math.sin(ay) * 2, 4);
      const grain = (rand() - 0.5) * 0.12;
      const v = Math.max(0, Math.min(255, Math.round(255 * (0.84 + n * 0.32 + grain * 1.6))));
      const i = (y * size + x) * 4;
      img.data[i] = v;
      img.data[i + 1] = v;
      img.data[i + 2] = v;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function buildTerrainMesh(land: Land, rand: () => number, light: boolean, palette: Palette = PALETTES.savanna): THREE.Mesh {
  C = palette;
  const { field } = land;
  const pad = 320;
  const step = light ? 12 : 7;
  const xs = stations(field.minX - pad, field.maxX + pad, step, 9000);
  const zs = stations(field.minZ - pad, field.maxZ + pad, step, 9000);
  const nx = xs.length;
  const nz = zs.length;
  const positions = new Float32Array(nx * nz * 3);
  const colors = new Float32Array(nx * nz * 3);
  const uvs = new Float32Array(nx * nz * 2);
  const points: Point[] = new Array(nx * nz);
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const x = xs[i];
      const z = zs[j];
      const p = heightAt(land, x, z);
      const k = j * nx + i;
      points[k] = p;
      positions[k * 3] = x;
      positions[k * 3 + 1] = p.y;
      positions[k * 3 + 2] = z;
      uvs[k * 2] = x / 22;
      uvs[k * 2 + 1] = z / 22;
    }
  }
  const index: number[] = [];
  for (let j = 0; j < nz - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i;
      const b = a + 1;
      const c = a + nx;
      const d = c + 1;
      index.push(a, c, b, b, c, d);
    }
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geom.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geom.setIndex(index);
  geom.computeVertexNormals();
  const normals = geom.getAttribute("normal") as THREE.BufferAttribute;
  const col = new THREE.Color();
  for (let k = 0; k < nx * nz; k++) {
    const slope = 1 - normals.getY(k);
    colourAt(land, positions[k * 3], positions[k * 3 + 2], points[k], slope * 3.2, col);
    colors[k * 3] = col.r;
    colors[k * 3 + 1] = col.g;
    colors[k * 3 + 2] = col.b;
  }
  geom.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geom.computeBoundingSphere();
  const mat = new THREE.MeshStandardMaterial({
    map: detailTexture(rand),
    vertexColors: true,
    roughness: 0.96,
    metalness: 0,
  });
  mat.name = "Overline_Terrain";
  const mesh = new THREE.Mesh(geom, mat);
  mesh.name = "Overline_Terrain";
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  return mesh;
}

function buildLakeMesh(lake: Lake): THREE.Mesh {
  const positions: number[] = [lake.cx, lake.waterY, lake.cz];
  for (let i = 0; i <= LAKE_STEPS; i++) {
    const a = ((i % LAKE_STEPS) / LAKE_STEPS) * Math.PI * 2;
    // Past the shore: the bank rises out of it
    const r = lake.radius[i % LAKE_STEPS] + 25;
    positions.push(lake.cx + Math.cos(a) * r, lake.waterY, lake.cz + Math.sin(a) * r);
  }
  const index: number[] = [];
  for (let i = 1; i <= LAKE_STEPS; i++) index.push(0, i + 1, i);
  const geom = new THREE.BufferGeometry();
  geom.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geom.setIndex(index);
  geom.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ color: new THREE.Color("#2f5d6e"), roughness: 0.06, metalness: 0.25, envMapIntensity: 1.2 });
  mat.name = "Overline_Lake";
  const mesh = new THREE.Mesh(geom, mat);
  mesh.name = "Overline_Lake";
  mesh.receiveShadow = true;
  return mesh;
}

// ---------------------------------------------------------------------------------------------------------------
// Trees

type Model = "acacia" | "shrub";
interface LevelSpec {
  level: number;
  extras: Record<string, unknown>;
  parts: { geometry: THREE.BufferGeometry; material: THREE.Material }[];
}

/** The tree and shrub models of a foliage file's scene, per level of detail, with the level's switch distances */
function foliageModels(scene: THREE.Object3D): Map<Model, LevelSpec[]> | null {
  const found = new Map<Model, Map<number, LevelSpec>>();
  scene.traverse((obj) => {
    const extras = obj.userData as { tile?: string; level?: number };
    if (typeof extras.tile !== "string" || typeof extras.level !== "number") return;
    const model = extras.tile.split(":")[0] as Model;
    if (model !== "acacia" && model !== "shrub") return;
    let levels = found.get(model);
    if (!levels) found.set(model, (levels = new Map()));
    if (levels.has(extras.level)) return;
    const parts: LevelSpec["parts"] = [];
    obj.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh && !Array.isArray(m.material)) parts.push({ geometry: m.geometry, material: m.material });
    });
    const { tile: _tile, ...rest } = obj.userData as Record<string, unknown>;
    void _tile;
    levels.set(extras.level, { level: extras.level, extras: rest, parts });
  });
  const out = new Map<Model, LevelSpec[]>();
  for (const [model, levels] of found) out.set(model, [...levels.values()].sort((a, b) => a.level - b.level));
  return out.size ? out : null;
}

/** The foliage file's scene: the one already loaded when there is one, else loaded here */
async function loadFoliageScene(o: ProceduralTerrainOptions): Promise<THREE.Object3D | null> {
  try {
    const given = o.foliage ? await o.foliage : null;
    if (given) return given;
    if (!o.foliageUrl) return null;
    return (await createGltfLoader().loadAsync(withBasePath(o.foliageUrl))).scene;
  } catch (err) {
    console.warn("[terrain] the foliage models did not load; the land stays bare of trees:", err);
    return null;
  }
}

interface Spot {
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
  tint: number;
}

function placeTrees(land: Land, rand: () => number, light: boolean, biome: ProceduralTerrainOptions["biome"] = "savanna"): Record<Model, Spot[]> {
  // acacias are the savanna's: elsewhere the biome's own flora stands (biome-flora.ts), and only the shrubs stay
  const acacias = biome === "savanna" || biome === undefined;
  const { field, noise } = land;
  const spots: Record<Model, Spot[]> = { acacia: [], shrub: [] };
  const reachOut = 1700;
  const step = light ? 22 : 15;
  for (let x = field.minX - reachOut; x <= field.maxX + reachOut; x += step) {
    for (let z = field.minZ - reachOut; z <= field.maxZ + reachOut; z += step) {
      const jx = x + (rand() - 0.5) * step * 0.9;
      const jz = z + (rand() - 0.5) * step * 0.9;
      const n = field.nearest(jx, jz, 8);
      const past = n.k >= 0 ? n.d - field.reach[n.k] : n.d;
      if (past < 18) continue;
      if (past > reachOut) continue;
      const shore = lakeShoreDist(land.lake, jx, jz);
      if (shore < 8) continue;
      // Savanna: trees in loose groves, thinner close to the circuit, thick along the shore
      const grove = noise.fbm(jx / 210 + 70, jz / 210 - 30, 3);
      let pAcacia = smooth(-0.2, 0.45, grove) * 0.5 + 0.04;
      pAcacia *= 0.35 + 0.65 * smooth(18, 140, past);
      if (shore < 70) pAcacia = Math.max(pAcacia, 0.55 * (1 - smooth(8, 70, shore)));
      const p = heightAt(land, jx, jz);
      if (!acacias) pAcacia = 0;
      if (rand() < pAcacia) {
        spots.acacia.push({ x: jx, y: p.y - 0.15, z: jz, yaw: rand() * Math.PI * 2, scale: 0.75 + rand() * 0.55, tint: 0.85 + rand() * 0.25 });
      } else if (rand() < 0.16 + 0.25 * smooth(0.1, 0.6, grove) && past < 900) {
        spots.shrub.push({ x: jx, y: p.y - 0.05, z: jz, yaw: rand() * Math.PI * 2, scale: 1.2 + rand() * 1.4, tint: 0.85 + rand() * 0.3 });
      }
    }
  }
  return spots;
}

/**
 * The biome's own flora (biome-flora.ts): woods where a slow noise runs high, thinning toward the circuit, single
 * trees in the open, boulders and scrub, palms along a coast's water. Candidates every 16 m within 600 m of the walls,
 * every 32 m out to the hills (a light device: twice as far apart)
 */
function placeFlora(land: Land, rand: () => number, light: boolean, biome: FloraBiome): Record<FloraKind, FloraSpot[]> {
  const { field, noise } = land;
  const rules = FLORA[biome];
  const spots: Record<FloraKind, FloraSpot[]> = { conifer: [], broadleaf: [], palm: [], rock: [], scrub: [] };
  const reachOut = 1900;
  const pickTree = (r: number): FloraKind => {
    let acc = 0;
    for (const [k, w] of rules.mix) if (r < (acc += w)) return k;
    return rules.mix[rules.mix.length - 1][0];
  };
  const pastOf = new Map<FloraSpot, number>();
  // how far a point is from the circuit: the lookup only searches a few hundred metres, so past that the distance out
  // of the circuit's bounds stands in
  const awayOf = (x: number, z: number, past: number) => {
    const dx = Math.max(field.minX - x, 0, x - field.maxX);
    const dz = Math.max(field.minZ - z, 0, z - field.maxZ);
    return Math.max(past, Math.hypot(dx, dz));
  };
  // clear of the walls with room to spare, against the widest wall a few samples either way (where the walls step out
  // round a pit lane, the nearest sample's own can be the narrow one)
  const N = field.reach.length;
  const clear = (x: number, z: number) => {
    const n = field.nearest(x, z, 8);
    if (n.k < 0) return true;
    let r = 0;
    for (let i = -6; i <= 6; i++) r = Math.max(r, field.reach[(n.k + i + N) % N]);
    return n.d - r >= 20;
  };
  const put = (kind: FloraKind, x: number, z: number, scale: number) => {
    if (!clear(x, z)) return;
    const p = heightAt(land, x, z);
    const s: FloraSpot = { x, y: p.y - (kind === "rock" ? 0.3 : 0.1), z, yaw: rand() * Math.PI * 2, scale, tint: floraTint(biome, kind, rand(), new THREE.Color()) };
    spots[kind].push(s);
    pastOf.set(s, awayOf(x, z, p.past));
  };
  const near = light ? 32 : 16;
  for (let x = field.minX - reachOut; x <= field.maxX + reachOut; x += near) {
    for (let z = field.minZ - reachOut; z <= field.maxZ + reachOut; z += near) {
      const n0 = field.nearest(x, z, 8);
      const past0 = awayOf(x, z, n0.k >= 0 ? n0.d - field.reach[n0.k] : n0.d);
      // far out, one candidate in four
      if (past0 > 600 && (Math.round(x / near) % 2 !== 0 || Math.round(z / near) % 2 !== 0)) continue;
      const step = past0 > 600 ? near * 2 : near;
      const jx = x + (rand() - 0.5) * step * 0.9;
      const jz = z + (rand() - 0.5) * step * 0.9;
      const n = field.nearest(jx, jz, 8);
      const past = awayOf(jx, jz, n.k >= 0 ? n.d - field.reach[n.k] : n.d);
      if (past < 22 || past > reachOut) continue;
      const shore = lakeShoreDist(land.lake, jx, jz);
      if (shore < 6) continue;
      const wood = smooth(-0.05, 0.35, noise.fbm(jx / 260 + 40, jz / 260 - 90, 3) + rules.cover);
      // far out a candidate stands for four: the chance scaled up (and the woods' clusters) to keep them as thick
      // past 900 m the woods are the land's canopy colour, with only a thin scatter of modelled trees standing out
      const far = step > near ? (past > 900 ? 0.45 : 2.2) : 1;
      let pTree = (rules.open + (rules.wood - rules.open) * wood) * (0.3 + 0.7 * smooth(22, 160, past)) * far;
      if (rules.shore && shore < 60) pTree = Math.max(pTree, 0.5 * (1 - smooth(6, 60, shore)));
      const r = rand();
      if (r < pTree) {
        const kind = rules.shore && shore < 60 && rand() < 0.8 ? rules.shore : pickTree(rand());
        put(kind, jx, jz, (kind === "conifer" ? 0.8 : 0.75) + rand() * 0.6);
        // deep in a wood the trees stand close: two or three more round this one
        if (wood > 0.6 && kind !== "palm" && past < 900) {
          const more = wood > 0.85 ? 3 : 2;
          for (let i = 0; i < more; i++) {
            const a = rand() * Math.PI * 2, d = 4 + rand() * step * 0.45;
            const x2 = jx + Math.cos(a) * d, z2 = jz + Math.sin(a) * d;
            const n2 = field.nearest(x2, z2, 8);
            if ((n2.k >= 0 ? n2.d - field.reach[n2.k] : n2.d) < 22 || lakeShoreDist(land.lake, x2, z2) < 6) continue;
            put(rand() < 0.85 ? kind : pickTree(rand()), x2, z2, (kind === "conifer" ? 0.75 : 0.7) + rand() * 0.6);
          }
        }
      } else if (r < pTree + rules.rocks * far) {
        put("rock", jx, jz, 0.5 + rand() * 1.4);
      } else if (r < pTree + rules.rocks * far + rules.scrub && past < 900) {
        put("scrub", jx, jz, 0.7 + rand() * 0.8);
      }
    }
  }
  // A budget for what the GPU draws: everything within 300 m of the walls, the rest thinned evenly to fit
  const cap = light ? 14000 : 48000;
  const total = Object.values(spots).reduce((n, l) => n + l.length, 0);
  if (total > cap) {
    const nearCount = [...pastOf.values()].filter((p) => p < 300).length;
    const keep = Math.max(0, (cap - nearCount) / Math.max(1, total - nearCount));
    for (const kind of Object.keys(spots) as FloraKind[]) spots[kind] = spots[kind].filter((s) => (pastOf.get(s) ?? 0) < 300 || rand() < keep);
  }
  return spots;
}

/** The land as the buildings see it (land-buildings.ts) */
function landSite(land: Land): LandSite {
  const { field } = land;
  return {
    heightAt: (x, z) => heightAt(land, x, z).y,
    away: (x, z) => {
      const n = field.nearest(x, z, 8);
      const past = n.k >= 0 ? n.d - field.reach[n.k] : n.d;
      const dx = Math.max(field.minX - x, 0, x - field.maxX);
      const dz = Math.max(field.minZ - z, 0, z - field.maxZ);
      return Math.max(past, Math.hypot(dx, dz));
    },
    wet: (x, z) => lakeShoreDist(land.lake, x, z) < 25,
    minX: field.minX,
    maxX: field.maxX,
    minZ: field.minZ,
    maxZ: field.maxZ,
  };
}

const seedOf = (id: string) => {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return h >>> 0;
};

/** The trees, in the tile and level layout of a foliage file, for attachSceneryInstances */
function buildTreeTiles(models: Map<Model, LevelSpec[]>, spots: Record<Model, Spot[]>): THREE.Group {
  const root = new THREE.Group();
  root.name = "Overline_Procedural_Foliage";
  root.userData.replaces = [];
  const TILE = 250;
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const v = new THREE.Vector3();
  const sc = new THREE.Vector3();
  const tint = new THREE.Color();
  for (const model of ["acacia", "shrub"] as Model[]) {
    const levels = models.get(model);
    if (!levels) continue;
    const tiles = new Map<string, Spot[]>();
    for (const s of spots[model]) {
      const key = `${Math.floor(s.x / TILE)}:${Math.floor(s.z / TILE)}`;
      const list = tiles.get(key);
      if (list) list.push(s);
      else tiles.set(key, [s]);
    }
    for (const [key, list] of tiles) {
      for (const spec of levels) {
        const level = new THREE.Group();
        level.name = `Overline_${model}_${key}_LOD${spec.level}`;
        level.userData = { ...spec.extras, tile: `${model}:overline:${key}`, level: spec.level };
        for (const part of spec.parts) {
          const inst = new THREE.InstancedMesh(part.geometry, part.material, list.length);
          inst.name = `${level.name}_${part.material.name}`;
          list.forEach((s, i) => {
            q.setFromAxisAngle(up, s.yaw);
            m.compose(v.set(s.x, s.y, s.z), q, sc.setScalar(s.scale));
            inst.setMatrixAt(i, m);
            inst.setColorAt(i, tint.setScalar(s.tint));
          });
          inst.instanceMatrix.needsUpdate = true;
          level.add(inst);
        }
        root.add(level);
      }
    }
  }
  return root;
}

// ---------------------------------------------------------------------------------------------------------------

/**
 * The land's shape without its meshes, for scripts (scripts/verify/verify-procedural-land.ts): heights, the lake and
 * where the trees stand, exactly as buildProceduralTerrain draws them
 */
export function proceduralLandProbe(o: ProceduralTerrainOptions): {
  heightAt: (x: number, z: number) => number;
  lake: { cx: number; cz: number; waterY: number; shoreDist: (x: number, z: number) => number } | null;
  trees: { acacia: { x: number; y: number; z: number }[]; shrub: { x: number; y: number; z: number }[] };
  flora: Record<FloraKind, FloraSpot[]> | null;
  buildings: BuildingSpot[];
  build: () => THREE.Mesh;
} {
  const rand = rngFor(`${o.id}:terrain`);
  const noise = new Noise2(rand);
  const field = new TrackField(o.samples, o.wallOuterAt, o.pavedOuterAt);
  const lake = placeLake(field, noise);
  const land: Land = { field, noise, lake };
  return {
    heightAt: (x, z) => heightAt(land, x, z).y,
    lake: lake ? { cx: lake.cx, cz: lake.cz, waterY: lake.waterY, shoreDist: (x, z) => lakeShoreDist(lake, x, z) } : null,
    trees: placeTrees(land, rngFor(`${o.id}:trees`), o.light === true, o.biome),
    flora: o.biome && o.biome !== "savanna" ? placeFlora(land, rngFor(`${o.id}:flora`), o.light === true, o.biome) : null,
    buildings: placeBuildings(landSite(land), o.biome ?? "savanna", seedOf(`${o.id}:buildings`), [], o.light === true, [], o.settlement ?? "rural"),
    build: () => buildTerrainMesh(land, rngFor(`${o.id}:terrain`), o.light === true, PALETTES[o.biome ?? "savanna"]),
  };
}

/** The land as built: its meshes, and its height and lake for what stands on it (procedural-venue.ts) */
export interface ProceduralLand {
  group: THREE.Group;
  /** The land's height at a point (m) */
  heightAt: (x: number, z: number) => number;
  /** Whether a point is in or at the edge of the lake (8 m) */
  inLake: (x: number, z: number) => boolean;
  /** Plants the biome's flora, clear of these circles (the venue's buildings); once */
  plant: (keepOut?: readonly { x: number; z: number; r: number }[]) => void;
}

/**
 * The land, at once (terrain and lake), and its trees when the foliage file has loaded. `onTrees` is called once they
 * are in, so the caller can refresh cached shadows.
 */
export function buildProceduralLand(o: ProceduralTerrainOptions, onTrees?: () => void): ProceduralLand {
  const group = new THREE.Group();
  group.name = "Overline_Procedural_Terrain";
  if (o.samples.length < 4) return { group, heightAt: () => 0, inLake: () => false, plant: () => {} };
  const rand = rngFor(`${o.id}:terrain`);
  const noise = new Noise2(rand);
  const field = new TrackField(o.samples, o.wallOuterAt, o.pavedOuterAt);
  const lake = placeLake(field, noise);
  const land: Land = { field, noise, lake };
  const light = o.light === true;
  group.add(buildTerrainMesh(land, rand, light, PALETTES[o.biome ?? "savanna"]));
  if (lake) group.add(buildLakeMesh(lake));
  // the biome's own woods, palms and rocks (no file to wait for), planted once the venue's buildings are placed so
  // none stands in a stand or a garage (`plant`); the savanna's acacias come with the foliage file
  // The land's villages and farmsteads, then its trees clear of them (and of the venue's buildings, `keepOut`)
  let planted = false;
  const clearings: { x: number; z: number; r: number }[] = [];
  // the clearings by 64 m cell, so thousands of trees test only the few near them
  const cells = new Map<string, { x: number; z: number; r: number }[]>();
  const index = () => {
    cells.clear();
    for (const c of clearings) {
      const span = Math.ceil((c.r + 8) / 64);
      const ci = Math.floor(c.x / 64), cj = Math.floor(c.z / 64);
      for (let i = -span; i <= span; i++) for (let j = -span; j <= span; j++) {
        const k = `${ci + i}:${cj + j}`;
        (cells.get(k) ?? cells.set(k, []).get(k)!).push(c);
      }
    }
  };
  const cleared = (x: number, z: number, pad: number) => (cells.get(`${Math.floor(x / 64)}:${Math.floor(z / 64)}`) ?? []).some((f) => Math.hypot(f.x - x, f.z - z) < f.r + pad);
  const plant = (keepOut: readonly { x: number; z: number; r: number }[] = []) => {
    if (planted) return;
    planted = true;
    const biome = o.biome ?? "savanna";
    const site = landSite(land);
    const streets: Street[] = [];
    const buildings = placeBuildings(site, biome, seedOf(`${o.id}:buildings`), keepOut, light, streets, o.settlement ?? "rural");
    if (buildings.length) group.add(buildBuildings(buildings, biome));
    const roads = buildStreets(streets, site.heightAt, site.wet);
    if (roads) group.add(roads);
    // cars on the streets and the roads, people and lamps in a town or a city
    const life = buildLandLife(streets, site.heightAt, site.wet, seedOf(`${o.id}:life`), light);
    group.add(life.group);
    // `?profile`: where they stand, for pictures (the free camera)
    if (typeof window !== "undefined" && /[?&]profile/.test(window.location?.search ?? ""))
      (window as unknown as { __lcBuildings?: unknown }).__lcBuildings = buildings.map((b) => ({ kind: b.kind, x: b.x, y: b.y, z: b.z }));
    clearings.push(...keepOut, ...buildings.map((b) => ({ x: b.x, z: b.z, r: FOOT[b.kind] * b.scale + 3 })));
    for (const st of streets) {
      const len = Math.hypot(st.x1 - st.x0, st.z1 - st.z0);
      for (let d = 0; d <= len; d += 8) clearings.push({ x: st.x0 + ((st.x1 - st.x0) * d) / len, z: st.z0 + ((st.z1 - st.z0) * d) / len, r: 3 });
    }
    index();
    if (biome === "savanna") return;
    const spots = placeFlora(land, rngFor(`${o.id}:flora`), light, biome);
    for (const k of Object.keys(spots) as FloraKind[]) spots[k] = spots[k].filter((s) => !cleared(s.x, s.z, 4));
    group.add(buildFlora(spots, 500, { x: field.cx, z: field.cz, r: 700 }));
  };
  if (o.foliageUrl || o.foliage) {
    const treeRand = rngFor(`${o.id}:trees`);
    void loadFoliageScene(o).then((scene) => {
      const models = scene ? foliageModels(scene) : null;
      if (!models) return;
      const trees = placeTrees(land, treeRand, light, o.biome);
      for (const k of Object.keys(trees) as Model[]) trees[k] = trees[k].filter((s) => !cleared(s.x, s.z, 3));
      const tiles = buildTreeTiles(models, trees);
      const holder = new THREE.Group();
      holder.name = "Overline_Procedural_Foliage_Root";
      group.add(holder);
      attachSceneryInstances(holder, tiles);
      holder.updateMatrixWorld(true);
      onTrees?.();
    });
  }
  return { group, heightAt: (x, z) => heightAt(land, x, z).y, inLake: (x, z) => lakeShoreDist(lake, x, z) < 8, plant };
}

/** The land's meshes alone (buildProceduralLand) */
export function buildProceduralTerrain(o: ProceduralTerrainOptions, onTrees?: () => void): THREE.Group {
  return buildProceduralLand(o, onTrees).group;
}
