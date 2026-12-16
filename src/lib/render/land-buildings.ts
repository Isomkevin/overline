/**
 * The buildings of the land round a circuit with no model of its own: villages on the far ground and farmsteads among
 * the fields, in the style of the circuit's biome (trackgen/identity.ts). Tiled roofs and barns in temperate country,
 * slate and stone on the highlands, white walls and flat roofs on a coast, adobe in the arid lands, tin roofs and round
 * thatched huts on the savanna. Every building is made here in code, coloured per vertex, drawn as instances in tiles
 * with a near and a far model, and the land's trees keep clear of them.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export type LandBiome = "savanna" | "temperate" | "arid" | "coastal" | "highland";
export type BuildingKind = "house" | "longhouse" | "barn" | "silo" | "hut" | "flat" | "tower" | "shed";

export interface BuildingSpot {
  kind: BuildingKind;
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
  /** Wall and roof tints for this building, multiplied into its colours */
  tint: THREE.Color;
}

/** The ground a building needs clear round it (m, before its scale), for the trees and the placing */
export const FOOT: Record<BuildingKind, number> = { house: 7, longhouse: 10, barn: 11, silo: 3.5, hut: 4, flat: 7, tower: 5, shed: 5 };

interface Style {
  wall: number;
  wall2: number;
  roof: number;
  roof2: number;
  /** The kinds a village is made of, with their weights, and a farmstead's */
  village: [BuildingKind, number][];
  farm: BuildingKind[];
  /** Villages and farmsteads round a circuit */
  villages: number;
  farms: number;
}

const STYLES: Record<LandBiome, Style> = {
  temperate: { wall: 0xe8e0d0, wall2: 0xb9a184, roof: 0x9a3b28, roof2: 0x5b5f66, village: [["house", 0.6], ["longhouse", 0.25], ["shed", 0.15]], farm: ["longhouse", "barn", "silo"], villages: 4, farms: 16 },
  highland: { wall: 0xb8b2a8, wall2: 0x8d877e, roof: 0x3b4048, roof2: 0x55493c, village: [["house", 0.55], ["longhouse", 0.3], ["shed", 0.15]], farm: ["longhouse", "barn", "shed"], villages: 3, farms: 12 },
  coastal: { wall: 0xf4f2ec, wall2: 0xe6dccb, roof: 0xb6553a, roof2: 0x2f6fa8, village: [["flat", 0.45], ["house", 0.45], ["shed", 0.1]], farm: ["house", "shed"], villages: 4, farms: 8 },
  arid: { wall: 0xc9a77a, wall2: 0xb98c5e, roof: 0xa9865d, roof2: 0x8a6b4c, village: [["flat", 0.8], ["shed", 0.2]], farm: ["flat", "shed"], villages: 3, farms: 6 },
  savanna: { wall: 0xd8c6a6, wall2: 0xa45a36, roof: 0x9aa0a6, roof2: 0x8b6b3e, village: [["house", 0.4], ["hut", 0.4], ["flat", 0.2]], farm: ["house", "hut", "silo"], villages: 4, farms: 14 },
};

const seeded = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
};

/** A geometry's faces in one colour (the walls, the roof): non-indexed, with a colour attribute, no UVs */
function coloured(g: THREE.BufferGeometry, c: THREE.Color): THREE.BufferGeometry {
  const geo = g.index ? g.toNonIndexed() : g;
  geo.deleteAttribute("uv");
  const n = geo.getAttribute("position").count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
  }
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return geo;
}

/** A gabled roof over a w × d box whose top is at `y`, its ridge `h` above, along z, with a little overhang */
function gable(w: number, d: number, y: number, h: number): THREE.BufferGeometry {
  const o = 0.35;
  const x0 = -w / 2 - o, x1 = w / 2 + o, z0 = -d / 2 - o, z1 = d / 2 + o;
  const p = [
    // the two slopes
    x0, y, z0, 0, y + h, z0, 0, y + h, z1, x0, y, z0, 0, y + h, z1, x0, y, z1,
    x1, y, z0, x1, y, z1, 0, y + h, z1, x1, y, z0, 0, y + h, z1, 0, y + h, z0,
    // the gable ends
    x0 + o, y, z0 + o, x1 - o, y, z0 + o, 0, y + h, z0 + o,
    x0 + o, y, z1 - o, 0, y + h, z1 - o, x1 - o, y, z1 - o,
  ];
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
  g.computeVertexNormals();
  return g;
}

const box = (w: number, h: number, d: number, x = 0, y = h / 2, z = 0) => {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  return g;
};

/** Windows and a door: dark panes on a wall face, as thin boxes proud of it */
function openings(w: number, h: number, d: number, rows: number, dark: THREE.Color): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const per = Math.max(1, Math.floor(d / 2.6));
  for (const side of [-1, 1])
    for (let r = 0; r < rows; r++)
      for (let i = 0; i < per; i++) {
        const z = -d / 2 + (d / per) * (i + 0.5);
        out.push(coloured(box(0.08, 0.95, 0.8, side * (w / 2 + 0.02), 1.1 + r * 2.7, z), dark));
      }
  out.push(coloured(box(1.0, 2.0, 0.08, 0, 1.0, d / 2 + 0.02), dark));
  return out;
}

/** Each kind's near model: walls in `wall`, roof in `roof` (vertex colours, tinted per building later) */
function model(kind: BuildingKind, s: Style, far: boolean): THREE.BufferGeometry {
  const W = new THREE.Color(s.wall), W2 = new THREE.Color(s.wall2), R = new THREE.Color(s.roof), R2 = new THREE.Color(s.roof2);
  const dark = new THREE.Color(0x1d2228);
  const parts: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, c: THREE.Color) => parts.push(coloured(g, c));
  switch (kind) {
    case "house": {
      add(box(6, 5.2, 8), W);
      add(gable(6, 8, 5.2, 2.6), R);
      if (!far) {
        add(box(0.7, 1.6, 0.7, 1.6, 6.8, -1.5), W2); // chimney
        parts.push(...openings(6, 5.2, 8, 2, dark));
      }
      break;
    }
    case "longhouse": {
      add(box(7, 3.4, 14), W);
      add(gable(7, 14, 3.4, 2.4), R);
      if (!far) parts.push(...openings(7, 3.4, 14, 1, dark));
      break;
    }
    case "barn": {
      add(box(10, 5.5, 16), W2);
      add(gable(10, 16, 5.5, 3.6), R2);
      if (!far) add(box(4.2, 4.2, 0.1, 0, 2.1, 8.04), dark);
      break;
    }
    case "silo": {
      const c = new THREE.CylinderGeometry(2.2, 2.2, 11, far ? 8 : 16);
      c.translate(0, 5.5, 0);
      add(c, new THREE.Color(0xc9ccd0));
      const top = new THREE.ConeGeometry(2.35, 1.6, far ? 8 : 16);
      top.translate(0, 11.8, 0);
      add(top, new THREE.Color(0x9aa0a6));
      break;
    }
    case "hut": {
      const c = new THREE.CylinderGeometry(2.6, 2.7, 2.6, far ? 8 : 14);
      c.translate(0, 1.3, 0);
      add(c, W);
      const top = new THREE.ConeGeometry(3.4, 2.8, far ? 8 : 14);
      top.translate(0, 3.9, 0);
      add(top, R2);
      if (!far) add(box(0.9, 1.7, 0.1, 0, 0.85, 2.62), dark);
      break;
    }
    case "flat": {
      add(box(7, 4.2, 8), W);
      add(box(7.3, 0.35, 8.3, 0, 4.35), W2); // the parapet
      if (!far) {
        add(box(2.2, 1.4, 2.2, 1.8, 5.2, -2), W); // a roof room
        add(box(1.2, 0.9, 1.2, -2, 5.0, 2), R2); // a water tank
        parts.push(...openings(7, 4.2, 8, 1, dark));
      }
      break;
    }
    case "tower": {
      add(box(4.5, 14, 4.5), W2);
      const spire = new THREE.ConeGeometry(3.4, 6, 4);
      spire.rotateY(Math.PI / 4);
      spire.translate(0, 17, 0);
      add(spire, R);
      if (!far) add(box(4.6, 1.2, 0.1, 0, 11, 2.26), dark);
      break;
    }
    case "shed": {
      add(box(5, 3, 6), W2);
      // a shed roof: one slope
      const g = box(5.6, 0.25, 6.6, 0, 3.3);
      g.rotateZ(0.12);
      add(g, R2);
      break;
    }
  }
  return mergeGeometries(parts)!;
}

export interface LandSite {
  heightAt: (x: number, z: number) => number;
  /** Distance past the circuit's walls (m), honest far out */
  away: (x: number, z: number) => number;
  /** Whether a point is in or by the water */
  wet: (x: number, z: number) => boolean;
  /** The circuit's bounds */
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/**
 * Where the buildings stand: a few villages (a church tower in each, houses along two crossing streets) 350–1500 m
 * out, and farmsteads (a house, a barn, a silo) scattered 250–1700 m out. On level ground, off the water, clear of
 * `keepOut` (the venue's buildings) and of each other
 */
export interface Street {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  /** Paved (a village's main street) or a dirt track */
  paved: boolean;
}

export function placeBuildings(site: LandSite, biome: LandBiome, seed: number, keepOut: readonly { x: number; z: number; r: number }[] = [], light = false, streets: Street[] = []): BuildingSpot[] {
  const rand = seeded(seed);
  const st = STYLES[biome];
  const out: BuildingSpot[] = [];
  const taken: { x: number; z: number; r: number }[] = [...keepOut];
  const cx = (site.minX + site.maxX) / 2, cz = (site.minZ + site.maxZ) / 2;
  const span = Math.max(site.maxX - site.minX, site.maxZ - site.minZ) / 2;
  const level = (x: number, z: number, r: number) => {
    const h = [site.heightAt(x - r, z - r), site.heightAt(x + r, z - r), site.heightAt(x - r, z + r), site.heightAt(x + r, z + r), site.heightAt(x, z)];
    return Math.max(...h) - Math.min(...h) < r * 0.5 ? Math.min(...h) : null;
  };
  const free = (x: number, z: number, r: number) => !taken.some((t) => Math.hypot(t.x - x, t.z - z) < t.r + r);
  const tint = (k: number) => new THREE.Color().setRGB(k, k * (0.97 + rand() * 0.06), k * (0.94 + rand() * 0.08));
  const put = (kind: BuildingKind, x: number, z: number, yaw: number, scale = 0.9 + rand() * 0.25): boolean => {
    const r = FOOT[kind] * scale;
    if (site.away(x, z) < 160 || site.wet(x, z) || !free(x, z, r)) return false;
    const y = level(x, z, r);
    if (y === null) return false;
    out.push({ kind, x, y: y - 0.2, z, yaw, scale, tint: tint(0.85 + rand() * 0.25) });
    taken.push({ x, z, r });
    return true;
  };
  const pick = (mix: [BuildingKind, number][]) => {
    const r = rand();
    let acc = 0;
    for (const [k, w] of mix) if (r < (acc += w)) return k;
    return mix[0][0];
  };
  const ring = (lo: number, hi: number) => {
    const a = rand() * Math.PI * 2;
    const d = span + lo + rand() * (hi - lo);
    return [cx + Math.cos(a) * d, cz + Math.sin(a) * d];
  };
  // villages
  const villages = light ? Math.max(1, st.villages - 1) : st.villages;
  for (let v = 0, tries = 0; v < villages && tries < 60; tries++) {
    const [vx, vz] = ring(350, 1500);
    if (site.away(vx, vz) < 320 || site.wet(vx, vz) || level(vx, vz, 30) === null) continue;
    v++;
    const yaw = rand() * Math.PI;
    const ax = Math.cos(yaw), az = Math.sin(yaw);
    const paved = biome !== "savanna" && biome !== "arid";
    streets.push({ x0: vx - ax * 140, z0: vz - az * 140, x1: vx + ax * 140, z1: vz + az * 140, paved });
    streets.push({ x0: vx + az * 140, z0: vz - ax * 140, x1: vx - az * 140, z1: vz + ax * 140, paved: false });
    // the road in to the circuit: from the village toward its middle, ending 70 m short of the walls
    {
      const dx = cx - vx, dz = cz - vz, d = Math.hypot(dx, dz) || 1;
      let ex = vx, ez = vz;
      for (let k = 10; k < d; k += 10) {
        const x = vx + (dx / d) * k, z = vz + (dz / d) * k;
        if (site.away(x, z) < 70) break;
        ex = x;
        ez = z;
      }
      if (Math.hypot(ex - vx, ez - vz) > 60) {
        streets.push({ x0: vx, z0: vz, x1: ex, z1: ez, paved });
        for (let k = 0; k <= Math.hypot(ex - vx, ez - vz); k += 10) taken.push({ x: vx + (dx / d) * k, z: vz + (dz / d) * k, r: 4 });
      }
    }
    // the streets themselves are kept clear
    for (let k = -140; k <= 140; k += 10) {
      taken.push({ x: vx + ax * k, z: vz + az * k, r: 4 });
      taken.push({ x: vx + az * k, z: vz - ax * k, r: 4 });
    }
    // the church on a corner of the crossing
    if (biome !== "savanna" && biome !== "arid") put("tower", vx + (ax + az) * 14, vz + (az - ax) * 14, yaw, 1);
    const count = (light ? 8 : 14) + Math.floor(rand() * (light ? 6 : 12));
    for (let i = 0; i < count * 3 && i < 120; i++) {
      // two crossing streets: a building either side, set back, facing the street
      const along = (rand() - 0.5) * 250;
      const cross = rand() < 0.5 ? 1 : -1;
      const back = 9 + rand() * 6;
      const main = rand() < 0.65;
      const [sx, sz] = main ? [ax, az] : [az, -ax];
      const x = vx + sx * along - sz * cross * back;
      const z = vz + sz * along + sx * cross * back;
      // the door (the model's +z) toward the street
      const face = Math.atan2(cross * sz, -cross * sx);
      if (put(pick(st.village), x, z, biome === "savanna" && rand() < 0.3 ? rand() * Math.PI * 2 : face)) if (out.length > 400) break;
    }
  }
  // farmsteads
  const farms = light ? Math.ceil(st.farms / 2) : st.farms;
  for (let f = 0, tries = 0; f < farms && tries < farms * 6; tries++) {
    const [fx, fz] = ring(250, 1700);
    const yaw = rand() * Math.PI * 2;
    const kinds = st.farm;
    if (!put(kinds[0], fx, fz, yaw)) continue;
    f++;
    {
      // a track out from the farmstead, toward the circuit, 120 m
      const dx = cx - fx, dz = cz - fz, d = Math.hypot(dx, dz) || 1;
      streets.push({ x0: fx, z0: fz, x1: fx + (dx / d) * 120, z1: fz + (dz / d) * 120, paved: false });
    }
    const ax = Math.cos(yaw), az = Math.sin(yaw);
    kinds.slice(1).forEach((k, i) => {
      const d = 24 + i * 16;
      put(k, fx + ax * d - az * (i % 2 ? 8 : -6), fz + az * d + ax * (i % 2 ? 8 : -6), yaw + (k === "barn" ? Math.PI / 2 : 0));
    });
  }
  return out;
}

/** The buildings as instances: one mesh per kind and 400 m tile, near and far models through a level of detail */
export function buildBuildings(spots: readonly BuildingSpot[], biome: LandBiome, tile = 400): THREE.Group {
  const root = new THREE.Group();
  root.name = "Overline_Land_Buildings";
  if (!spots.length) return root;
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0, flatShading: true });
  const st = STYLES[biome];
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const v = new THREE.Vector3();
  const sc = new THREE.Vector3();
  const kinds = [...new Set(spots.map((s) => s.kind))];
  for (const kind of kinds) {
    const near = model(kind, st, false);
    near.computeVertexNormals();
    const far = model(kind, st, true);
    far.computeVertexNormals();
    const tiles = new Map<string, BuildingSpot[]>();
    for (const s of spots) {
      if (s.kind !== kind) continue;
      const key = `${Math.floor(s.x / tile)}:${Math.floor(s.z / tile)}`;
      (tiles.get(key) ?? tiles.set(key, []).get(key)!).push(s);
    }
    for (const [key, list] of tiles) {
      const c = new THREE.Vector3(list.reduce((n, s) => n + s.x, 0) / list.length, list.reduce((n, s) => n + s.y, 0) / list.length, list.reduce((n, s) => n + s.z, 0) / list.length);
      const lod = new THREE.LOD();
      lod.name = `Overline_${kind}_${key}`;
      lod.position.copy(c);
      for (const [g, dist] of [
        [near, 0],
        [far, 500],
      ] as const) {
        const inst = new THREE.InstancedMesh(g, material, list.length);
        list.forEach((s, i) => {
          q.setFromAxisAngle(up, s.yaw);
          m.compose(v.set(s.x - c.x, s.y - c.y, s.z - c.z), q, sc.setScalar(s.scale));
          inst.setMatrixAt(i, m);
          inst.setColorAt(i, s.tint);
        });
        inst.instanceMatrix.needsUpdate = true;
        if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
        inst.computeBoundingSphere();
        inst.castShadow = dist === 0;
        inst.receiveShadow = dist === 0;
        lod.addLevel(inst, dist);
      }
      root.add(lod);
    }
  }
  return root;
}

/** The streets and tracks: ribbons laid on the land, a little above it */
export function buildStreets(streets: readonly Street[], heightAt: (x: number, z: number) => number, wet: (x: number, z: number) => boolean): THREE.Mesh | null {
  if (!streets.length) return null;
  const pos: number[] = [];
  const col: number[] = [];
  const paved = new THREE.Color(0x3d3f43), dirt = new THREE.Color(0x8a7556);
  for (const st of streets) {
    const len = Math.hypot(st.x1 - st.x0, st.z1 - st.z0);
    const n = Math.max(2, Math.ceil(len / 8));
    const ux = (st.x1 - st.x0) / len, uz = (st.z1 - st.z0) / len;
    const w = st.paved ? 3.2 : 2.0;
    const c = st.paved ? paved : dirt;
    let prev: number[] | null = null;
    for (let i = 0; i <= n; i++) {
      const x = st.x0 + ux * (len * i) / n, z = st.z0 + uz * (len * i) / n;
      if (wet(x, z)) {
        prev = null;
        continue;
      }
      const lx = x - uz * w, lz = z + ux * w, rx = x + uz * w, rz = z - ux * w;
      const cur = [lx, heightAt(lx, lz) + 0.15, lz, rx, heightAt(rx, rz) + 0.15, rz];
      if (prev) {
        pos.push(prev[0], prev[1], prev[2], cur[0], cur[1], cur[2], cur[3], cur[4], cur[5]);
        pos.push(prev[0], prev[1], prev[2], cur[3], cur[4], cur[5], prev[3], prev[4], prev[5]);
        for (let k = 0; k < 6; k++) col.push(c.r, c.g, c.b);
      }
      prev = cur;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, side: THREE.DoubleSide }));
  m.name = "Overline_Land_Streets";
  m.receiveShadow = true;
  return m;
}

/** Each kind's triangles, near and far: what a village costs */
export function buildingTriangles(kind: BuildingKind, biome: LandBiome = "temperate"): [number, number] {
  const a = model(kind, STYLES[biome], false), b = model(kind, STYLES[biome], true);
  const r: [number, number] = [a.getAttribute("position").count / 3, b.getAttribute("position").count / 3];
  a.dispose();
  b.dispose();
  return r;
}
