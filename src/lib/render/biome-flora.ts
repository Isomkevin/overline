/**
 * The plants and rocks of a generated circuit's land, by its biome (trackgen/identity.ts): conifer forests on the
 * highlands, mixed broadleaf woods in temperate country, palms along a coast, boulders and scrub in the arid lands.
 * (The savanna keeps the foliage file's acacias.) Every model is made here in code, low in triangles, coloured per
 * vertex and tinted per tree, and drawn as instances in tiles that the camera's frustum culls.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export type FloraKind = "conifer" | "broadleaf" | "palm" | "rock" | "scrub";
export type FloraBiome = "temperate" | "arid" | "coastal" | "highland";

export interface FloraSpot {
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
  /** A tint multiplied into the model's colours (per tree) */
  tint: THREE.Color;
}

const paint = (g: THREE.BufferGeometry, c: THREE.Color, jitter = 0, rand?: () => number): THREE.BufferGeometry => {
  const geo = g.index ? g.toNonIndexed() : g;
  const n = geo.getAttribute("position").count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i += 3) {
    // one shade per face: a faceted, hand-made look that reads well at distance
    const k = 1 + (rand ? (rand() - 0.5) * 2 * jitter : 0);
    for (let j = 0; j < 3 && i + j < n; j++) {
      col[(i + j) * 3] = c.r * k;
      col[(i + j) * 3 + 1] = c.g * k;
      col[(i + j) * 3 + 2] = c.b * k;
    }
  }
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  geo.deleteAttribute("uv");
  return geo;
};

/** A seeded random from a number */
const seeded = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
};

/** A blob: an icosahedron pushed in and out a little */
function lump(r: number, rand: () => number, detail = 1): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(r, detail);
  const p = g.getAttribute("position");
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const k = 0.82 + rand() * 0.3;
    p.setXYZ(i, v.x * k, v.y * k * 0.9, v.z * k);
  }
  return g;
}

const TRUNK = new THREE.Color(0x4a3626);

/** About 11 m: a trunk and four tiers of needles, darker at the bottom */
function coniferGeometry(): THREE.BufferGeometry {
  const rand = seeded(11);
  const parts: THREE.BufferGeometry[] = [];
  const trunk = new THREE.CylinderGeometry(0.16, 0.26, 3.2, 6);
  trunk.translate(0, 1.6, 0);
  parts.push(paint(trunk, TRUNK, 0.1, rand));
  const tiers = [
    [3.0, 3.6, 2.2],
    [2.4, 3.2, 4.4],
    [1.8, 2.8, 6.4],
    [1.1, 2.4, 8.2],
  ];
  tiers.forEach(([r, h, y], i) => {
    const c = new THREE.ConeGeometry(r, h, 8, 1);
    c.translate(0, y + h / 2 - 0.3, 0);
    parts.push(paint(c, new THREE.Color(0x1e3b26).multiplyScalar(0.8 + i * 0.09), 0.12, rand));
  });
  return mergeGeometries(parts)!;
}

/** About 9 m: a forked trunk and a crown of lumps */
function broadleafGeometry(): THREE.BufferGeometry {
  const rand = seeded(23);
  const parts: THREE.BufferGeometry[] = [];
  const trunk = new THREE.CylinderGeometry(0.22, 0.34, 3.6, 6);
  trunk.translate(0, 1.8, 0);
  parts.push(paint(trunk, TRUNK, 0.1, rand));
  for (const [x, y, z, r] of [
    [0, 5.6, 0, 2.5],
    [1.5, 4.9, 0.5, 1.9],
    [-1.4, 5.0, -0.4, 2.0],
    [0.3, 4.6, -1.5, 1.8],
    [-0.4, 6.7, 0.6, 1.7],
    [0.9, 6.0, 1.3, 1.5],
    [-1.0, 5.9, 1.2, 1.4],
  ]) {
    const l = lump(r, rand, 0);
    l.translate(x, y, z);
    parts.push(paint(l, new THREE.Color(0x3f6b2a).multiplyScalar(0.85 + rand() * 0.25), 0.14, rand));
  }
  return mergeGeometries(parts)!;
}

/** About 10 m: a leaning, curving trunk in rings, eight drooping fronds */
function palmGeometry(): THREE.BufferGeometry {
  const rand = seeded(37);
  const parts: THREE.BufferGeometry[] = [];
  const top = new THREE.Vector3();
  const rings = 7;
  for (let i = 0; i < rings; i++) {
    const t = i / rings;
    const r = 0.22 - t * 0.06;
    const c = new THREE.CylinderGeometry(r * 0.92, r, 1.45, 7);
    const lean = 0.9 * t * t;
    c.rotateZ(-0.12 - t * 0.25);
    c.translate(lean, 0.72 + i * 1.38, 0);
    parts.push(paint(c, new THREE.Color(0x7a6448).multiplyScalar(i % 2 ? 0.9 : 1), 0.06, rand));
    top.set(lean + 0.15, 0.72 + i * 1.38 + 0.7, 0);
  }
  for (let f = 0; f < 8; f++) {
    const a = (f / 8) * Math.PI * 2 + rand() * 0.3;
    const len = 3.4 + rand() * 0.8;
    // a frond: a strip of three segments, arching up then down
    const segs = 3;
    const pos: number[] = [];
    let px = 0, py = 0;
    for (let s = 0; s < segs; s++) {
      const w0 = 0.55 * (1 - s / segs), w1 = 0.55 * (1 - (s + 1) / segs);
      const nx = px + len / segs, ny = py + (s === 0 ? 0.45 : -0.55 * s);
      pos.push(px, py, -w0, nx, ny, -w1, nx, ny, w1, px, py, -w0, nx, ny, w1, px, py, w0);
      px = nx;
      py = ny;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    g.rotateY(a);
    g.translate(top.x, top.y, top.z);
    parts.push(paint(g, new THREE.Color(0x3c7a2e).multiplyScalar(0.85 + rand() * 0.3), 0.1, rand));
  }
  const crown = lump(0.45, rand, 0);
  crown.translate(top.x, top.y, top.z);
  parts.push(paint(crown, new THREE.Color(0x5a4a33), 0.1, rand));
  return mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)))!;
}

/** A boulder, about 2 m across, half sunk */
function rockGeometry(): THREE.BufferGeometry {
  const rand = seeded(53);
  const g = lump(1.1, rand, 1);
  g.scale(1.3, 0.75, 1);
  g.translate(0, 0.35, 0);
  return paint(g, new THREE.Color(0x8a7c6a), 0.16, rand);
}

/** A low dry bush, about 1.5 m */
function scrubGeometry(): THREE.BufferGeometry {
  const rand = seeded(71);
  const parts: THREE.BufferGeometry[] = [];
  for (const [x, z, r] of [
    [0, 0, 0.8],
    [0.6, 0.3, 0.6],
    [-0.5, -0.3, 0.65],
  ]) {
    const l = lump(r, rand, 0);
    l.scale(1, 0.7, 1);
    l.translate(x, r * 0.6, z);
    parts.push(paint(l, new THREE.Color(0x6b6a3c).multiplyScalar(0.85 + rand() * 0.25), 0.15, rand));
  }
  return mergeGeometries(parts)!;
}

/** The far versions: the same silhouettes in a fifth of the triangles, past `FAR_M` */
function farGeometry(kind: FloraKind): THREE.BufferGeometry {
  const rand = seeded(97);
  const parts: THREE.BufferGeometry[] = [];
  const trunk = (r: number, h: number) => {
    const t = new THREE.CylinderGeometry(r * 0.7, r, h, 4);
    t.translate(0, h / 2, 0);
    parts.push(paint(t, TRUNK, 0, rand));
  };
  if (kind === "conifer") {
    trunk(0.25, 3);
    for (const [r, h, y, k] of [
      [2.9, 5.2, 2.4, 0.85],
      [1.8, 4.2, 5.6, 1.05],
    ]) {
      const c = new THREE.ConeGeometry(r, h, 6, 1);
      c.translate(0, y + h / 2, 0);
      parts.push(paint(c, new THREE.Color(0x1e3b26).multiplyScalar(k), 0, rand));
    }
  } else if (kind === "broadleaf" || kind === "palm") {
    trunk(0.3, kind === "palm" ? 8 : 3.6);
    const l = lump(kind === "palm" ? 2.2 : 3.0, rand, 0);
    l.scale(1, kind === "palm" ? 0.45 : 0.85, 1);
    l.translate(kind === "palm" ? 0.9 : 0, kind === "palm" ? 9.6 : 5.5, 0);
    parts.push(paint(l, new THREE.Color(kind === "palm" ? 0x3c7a2e : 0x3f6b2a), 0.1, rand));
  } else if (kind === "rock") {
    const g = lump(1.1, rand, 0);
    g.scale(1.3, 0.75, 1);
    g.translate(0, 0.35, 0);
    parts.push(paint(g, new THREE.Color(0x8a7c6a), 0.1, rand));
  } else {
    const g = lump(0.9, rand, 0);
    g.scale(1.2, 0.7, 1.2);
    g.translate(0, 0.5, 0);
    parts.push(paint(g, new THREE.Color(0x6b6a3c), 0.1, rand));
  }
  return mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)))!;
}

/** Where a tile of flora changes to its far models (m from the camera) */
export const FAR_M = 650;

const GEOMETRY: Record<FloraKind, () => THREE.BufferGeometry> = {
  conifer: coniferGeometry,
  broadleaf: broadleafGeometry,
  palm: palmGeometry,
  rock: rockGeometry,
  scrub: scrubGeometry,
};

/** Each model's triangles: what a tile of them costs */
export function floraTriangles(kind: FloraKind, far = false): number {
  const g = far ? farGeometry(kind) : GEOMETRY[kind]();
  const n = g.getAttribute("position").count / 3;
  g.dispose();
  return n;
}

/** What one biome grows, near the circuit and out to the hills */
export interface FloraRules {
  /** Chance of a tree at a candidate spot in a wood (the wood noise high), and out of one */
  wood: number;
  open: number;
  /** The trees' mix in a wood */
  mix: [FloraKind, number][];
  /** Boulders and scrub on open ground */
  rocks: number;
  scrub: number;
  /** Near the water: palms, on a coast */
  shore?: FloraKind;
  /** How much of the land is wood (added to the wood noise: 0 about a third, 0.25 about two thirds) */
  cover: number;
}

export const FLORA: Record<FloraBiome, FloraRules> = {
  temperate: { wood: 0.66, open: 0.05, mix: [["broadleaf", 0.7], ["conifer", 0.3]], rocks: 0.004, scrub: 0.03, cover: 0.08 },
  highland: { wood: 0.82, open: 0.08, mix: [["conifer", 0.88], ["broadleaf", 0.12]], rocks: 0.03, scrub: 0.02, cover: 0.18 },
  coastal: { wood: 0.4, open: 0.04, mix: [["palm", 0.55], ["broadleaf", 0.3], ["conifer", 0.15]], rocks: 0.01, scrub: 0.04, shore: "palm", cover: 0.02 },
  arid: { wood: 0.06, open: 0.008, mix: [["broadleaf", 1]], rocks: 0.05, scrub: 0.09, cover: -0.15 },
};

/** The tints a biome's trees take (multiplied into their colours) */
export function floraTint(biome: FloraBiome, kind: FloraKind, r: number, out: THREE.Color): THREE.Color {
  const k = 0.82 + r * 0.32;
  if (kind === "rock") return out.setRGB(k, k * 0.97, k * 0.92);
  if (biome === "arid") return out.setRGB(1.15 * k, 1.05 * k, 0.75 * k);
  if (biome === "highland") return out.setRGB(0.85 * k, 0.95 * k, 0.9 * k);
  if (biome === "coastal") return out.setRGB(1.0 * k, 1.05 * k, 0.9 * k);
  // temperate: a few trees turning
  return r > 0.9 ? out.setRGB(1.35 * k, 1.0 * k, 0.55 * k) : out.setRGB(k, k, k);
}

/**
 * The flora drawn as instances, in square tiles (`tile` m) the frustum culls: one mesh per kind and tile. Far tiles
 * cast no shadow
 */
export function buildFlora(spots: Record<FloraKind, FloraSpot[]>, tile = 300, shadowWithin?: { x: number; z: number; r: number }): THREE.Group {
  const root = new THREE.Group();
  root.name = "Overline_Biome_Flora";
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0, flatShading: true });
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const v = new THREE.Vector3();
  const sc = new THREE.Vector3();
  for (const kind of Object.keys(spots) as FloraKind[]) {
    const list = spots[kind];
    if (!list.length) continue;
    const geo = GEOMETRY[kind]();
    geo.computeVertexNormals();
    const farGeo = farGeometry(kind);
    farGeo.computeVertexNormals();
    const tiles = new Map<string, FloraSpot[]>();
    for (const s of list) {
      const key = `${Math.floor(s.x / tile)}:${Math.floor(s.z / tile)}`;
      const t = tiles.get(key);
      if (t) t.push(s);
      else tiles.set(key, [s]);
    }
    for (const [key, t] of tiles) {
      const [tx, tz] = key.split(":").map(Number);
      const centre = new THREE.Vector3((tx + 0.5) * tile, 0, (tz + 0.5) * tile);
      centre.y = t.reduce((n, s) => n + s.y, 0) / t.length;
      // a level of detail per tile: the full models near the camera, the far ones past FAR_M (from the tile's middle)
      const lod = new THREE.LOD();
      lod.name = `Overline_${kind}_${key}`;
      lod.position.copy(centre);
      const near = shadowWithin ? Math.hypot(centre.x - shadowWithin.x, centre.z - shadowWithin.z) < shadowWithin.r : false;
      for (const [g, dist] of [
        [geo, 0],
        [farGeo, FAR_M + tile * 0.5],
      ] as const) {
        const inst = new THREE.InstancedMesh(g, material, t.length);
        t.forEach((s, i) => {
          q.setFromAxisAngle(up, s.yaw);
          m.compose(v.set(s.x - centre.x, s.y - centre.y, s.z - centre.z), q, sc.setScalar(s.scale));
          inst.setMatrixAt(i, m);
          inst.setColorAt(i, s.tint);
        });
        inst.instanceMatrix.needsUpdate = true;
        if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
        inst.computeBoundingSphere();
        inst.frustumCulled = true;
        inst.castShadow = dist === 0 && near && kind !== "scrub";
        inst.receiveShadow = false;
        lod.addLevel(inst, dist);
      }
      root.add(lod);
    }
  }
  return root;
}
