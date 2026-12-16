import { venueTheme } from "@/lib/trackgen/identity";
import * as THREE from "three";
import { mergeGeometries, mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { TrackSamplePoint } from "@/types/f1";
import type { PitBox } from "@/lib/sim/pit/pit-lane";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

/**
 * Overline: the scenery of a circuit that has no 3D model of its own (the generated circuits: lib/trackgen), drawn
 * round the procedural stand-in: a pit building along the start straight, grandstands on it and on the outside of
 * the slowest corners, and woods across the infield and beyond.
 *
 * Visual only. Physics, the AI and the race all run on track_data.json, as on the stand-in it dresses: nothing here is
 * a surface or a wall. Everything stands clear of the circuit's walls (`wallOuterAt`) by a margin, checked against
 * every sample near it, so no car is ever seen driving through a building or a tree.
 *
 * Seeded from the circuit's id: a circuit always looks the same. Built as a handful of draws: the buildings merged
 * into one mesh per material, the trees two instanced meshes (trunks and crowns).
 */

/**
 * What the venue puts where a car could reach it, for Object Detection (sim/object-walls.ts): boxes as built (`addBox`'s
 * centre, size and yaw) and the trees' trunks as posts. Kept on the venue group's `userData.colliders`
 */
export interface VenueColliders {
  boxes: { cx: number; cz: number; sx: number; sz: number; yaw: number; y0: number; y1: number }[];
  posts: { x: number; z: number; r: number; y0: number; y1: number }[];
}

export interface ProceduralVenueOptions {
  id: string;
  samples: readonly TrackSamplePoint[];
  totalLengthM: number;
  /** Distance from the centre line to the outer face of the wall on a side (-1 left, +1 right) */
  wallOuterAt: (s: TrackSamplePoint, side: number) => number;
  /** The stand-in's ground plane, where there is no land of its own (`groundAt`) */
  groundY: number;
  /**
   * Overline: the land's height at a point (procedural-terrain.ts), where the circuit has land of its own: each
   * building stands on the ground under it, set a little into the slope, and each tree on its spot
   */
  groundAt?: (x: number, z: number) => number;
  /** Where nothing may stand (the land's lake) */
  avoid?: (x: number, z: number) => boolean;
  /** Where the start straight's pole slot sits (m along the lap) */
  startS: number;
  /** Fewer trees on a weak device */
  light?: boolean;
  /**
   * The circuit's pit lane (sim/pit/pit-lane.ts), a generated circuit's: its pit wall, its painted lines and boxes, and
   * the pit building behind the boxes, on the lane's own side
   */
  pitLane?: Pick<import("@/lib/sim/pit/pit-lane").PitLaneModel, "pointAt" | "lengthM" | "leaveM" | "rejoinM" | "limitStartM" | "limitEndM" | "boxes">;
}

/** mulberry32, from the circuit id's hash */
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

/** Nearest-sample lookup on a 2D grid (x, z), for the clearance checks */
class SampleGrid {
  private readonly cells = new Map<string, number[]>();
  private readonly reach: Float32Array;
  constructor(private readonly samples: readonly TrackSamplePoint[], wallOuterAt: ProceduralVenueOptions["wallOuterAt"], private readonly cell = 24) {
    this.reach = new Float32Array(samples.length);
    samples.forEach((s, i) => {
      this.reach[i] = Math.max(wallOuterAt(s, -1), wallOuterAt(s, 1));
      const key = this.key(s.position.x, s.position.z);
      const list = this.cells.get(key);
      if (list) list.push(i);
      else this.cells.set(key, [i]);
    });
  }
  private key(x: number, z: number): string {
    return `${Math.floor(x / this.cell)},${Math.floor(z / this.cell)}`;
  }
  /** Whether (x, z) is at least `margin` past the walls of every sample within `search` m */
  clear(x: number, z: number, margin: number): boolean {
    const span = Math.ceil((margin + 40) / this.cell);
    const cx = Math.floor(x / this.cell);
    const cz = Math.floor(z / this.cell);
    for (let i = -span; i <= span; i++) {
      for (let j = -span; j <= span; j++) {
        const list = this.cells.get(`${cx + i},${cz + j}`);
        if (!list) continue;
        for (const k of list) {
          const p = this.samples[k].position;
          const need = this.reach[k] + margin;
          const dx = p.x - x;
          const dz = p.z - z;
          if (dx * dx + dz * dz < need * need) return false;
        }
      }
    }
    return true;
  }
}

/** A canvas texture, sRGB, repeating */
function canvasTexture(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void): THREE.Texture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  draw(ctx);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

/** A crowd on its seats: rows of coloured heads over the seat colour */
function crowdTexture(rng: () => number): THREE.Texture | null {
  return canvasTexture(256, 64, (ctx) => {
    ctx.fillStyle = "#2a2f3a";
    ctx.fillRect(0, 0, 256, 64);
    const shirts = ["#e8e8e8", "#ccff00", "#1d4ed8", "#dc2626", "#111827", "#f59e0b", "#06b6d4", "#f472b6", "#22c55e"];
    for (let row = 0; row < 4; row++) {
      for (let x = 2; x < 256; x += 5 + Math.floor(rng() * 3)) {
        if (rng() < 0.18) continue;
        const y = row * 16 + 6;
        ctx.fillStyle = shirts[Math.floor(rng() * shirts.length)];
        ctx.fillRect(x - 2, y, 4, 7);
        ctx.fillStyle = rng() < 0.5 ? "#c58c5c" : "#7a4b2a";
        ctx.fillRect(x - 1.5, y - 3, 3, 3);
      }
    }
  });
}

/** A pit building's front: garage doors under a glass band */
function pitFrontTexture(): THREE.Texture | null {
  return canvasTexture(256, 128, (ctx) => {
    ctx.fillStyle = "#d9dde3";
    ctx.fillRect(0, 0, 256, 128);
    ctx.fillStyle = "#1f2937";
    ctx.fillRect(0, 8, 256, 34);
    ctx.fillStyle = "#64748b";
    for (let x = 0; x < 256; x += 32) ctx.fillRect(x, 8, 2, 34);
    for (let x = 8; x < 256; x += 128) {
      ctx.fillStyle = "#0b0f17";
      ctx.fillRect(x, 62, 112, 66);
      ctx.fillStyle = "#ccff00";
      ctx.fillRect(x, 58, 112, 3);
    }
  });
}

interface Builder {
  parts: THREE.BufferGeometry[];
}

/** A box from its centre, size and yaw (about +Y), into `b` */
function addBox(b: Builder, cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, yaw: number, uScale = 0, vScale = uScale) {
  const g = new THREE.BoxGeometry(sx, sy, sz);
  if (uScale > 0) {
    // Its faces' UVs in metres over the tile's size, so a texture repeats at a fixed size on any box
    const uv = g.getAttribute("uv") as THREE.BufferAttribute;
    const pos = g.getAttribute("position") as THREE.BufferAttribute;
    const nrm = g.getAttribute("normal") as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) {
      const ax = Math.abs(nrm.getX(i));
      const ay = Math.abs(nrm.getY(i));
      const u = ax > 0.5 ? pos.getZ(i) : pos.getX(i);
      const v = ay > 0.5 ? pos.getZ(i) : pos.getY(i);
      uv.setXY(i, u / uScale, v / vScale + 0.5);
    }
  }
  g.rotateY(yaw);
  g.translate(cx, cy, cz);
  b.parts.push(g);
}

function meshOf(b: Builder, material: THREE.Material, name: string): THREE.Mesh | null {
  if (!b.parts.length) return null;
  const geo = mergeGeometries(b.parts, false);
  for (const g of b.parts) g.dispose();
  b.parts.length = 0;
  if (!geo) return null;
  const mesh = new THREE.Mesh(geo, material);
  mesh.name = name;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.matrixAutoUpdate = false;
  return mesh;
}

/**
 * A broadleaf crown in a unit sphere: three overlapping lobes, their surfaces pushed in and out by a few smooth bumps so
 * no two read as the same sphere, shaded smooth. One geometry for every tree (instanced): each tree's own scale, turn
 * and tint make the woods vary
 */
function crownGeometry(): THREE.BufferGeometry {
  const lobes: [number, number, number, number][] = [
    [0, 0.12, 0, 0.78],
    [0.34, -0.12, 0.18, 0.62],
    [-0.3, -0.06, -0.22, 0.6],
  ];
  const parts = lobes.map(([x, y, z, r], li) => {
    const g = new THREE.IcosahedronGeometry(r, 2);
    const pos = g.getAttribute("position") as THREE.BufferAttribute;
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      const d = v.clone().normalize();
      const bump = 1 + 0.09 * Math.sin(d.x * 5.1 + li) * Math.sin(d.y * 4.3 + 2 * li) + 0.06 * Math.sin(d.z * 7.7 - li);
      v.multiplyScalar(bump).add(new THREE.Vector3(x, y, z));
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    return g;
  });
  // Shared vertices (the icosahedra come unindexed), so the normals average across faces: smooth, not faceted
  const merged = mergeVertices(mergeGeometries(parts.map((g) => g.deleteAttribute("uv") && g.deleteAttribute("normal")), false)!, 1e-4);
  for (const g of parts) g.dispose();
  merged.computeVertexNormals();
  return merged;
}

/**
 * A generated circuit's pit lane, drawn (its surface is the run-off's asphalt, sim/trackgen/generate.ts): the pit wall
 * between the road and the lane, a solid one for Object Detection; the lane's edge lines and the limit lines across it;
 * every box painted. Lines are thin quads a few centimetres over the lane, at its own height.
 */
function pitLaneScenery(
  lane: NonNullable<ProceduralVenueOptions["pitLane"]>,
  samples: readonly TrackSamplePoint[],
  concrete: Builder,
  colliders: VenueColliders,
  group: THREE.Group
): void {
  const HALF = 3.5;
  const pt = { x: 0, y: 0, z: 0, tx: 0, tz: 1 };
  const mid = lane.boxes[Math.floor(lane.boxes.length / 2)];
  const mp = lane.pointAt(mid.laneM, { ...pt });
  // The side the garages are on: from the lane's centre to the boxes (+1 right of the lane's direction)
  const garage = (mid.x - mp.x) * -mp.tz + (mid.z - mp.z) * mp.tx >= 0 ? 1 : -1;
  const roadDist = (x: number, z: number) => {
    let best = Infinity;
    for (const c of samples) best = Math.min(best, Math.hypot(c.position.x - x, c.position.z - z) - c.width / 2);
    return best;
  };
  // The pit wall: 4 m blocks along the lane's road side, where it runs beside the road clear of it
  for (let m = lane.limitStartM; m < lane.limitEndM - 4; m += 4) {
    const a = lane.pointAt(m, { ...pt });
    const b = lane.pointAt(m + 4, { ...pt });
    const off = -garage * (HALF + 0.9);
    const ax = a.x - a.tz * off, az = a.z + a.tx * off;
    const bx = b.x - b.tz * off, bz = b.z + b.tx * off;
    const cx = (ax + bx) / 2, cz = (az + bz) / 2;
    if (roadDist(cx, cz) < 1.2) continue;
    const yaw = Math.atan2(-(bz - az), bx - ax);
    const y = (a.y + b.y) / 2;
    addBox(concrete, cx, y + 0.55, cz, Math.hypot(bx - ax, bz - az) + 0.02, 1.1, 0.5, yaw);
    colliders.boxes.push({ cx, cz, sx: Math.hypot(bx - ax, bz - az), sz: 0.5, yaw, y0: y, y1: y + 1.1 });
  }
  // Painted lines: the lane's edges and the limit lines across it, white; each box in yellow
  const lines: THREE.BufferGeometry[] = [];
  const boxPaint: THREE.BufferGeometry[] = [];
  const quad = (out: THREE.BufferGeometry[], x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, w: number) => {
    const dx = x1 - x0, dz = z1 - z0;
    const len = Math.hypot(dx, dz) || 1;
    const nx = (-dz / len) * (w / 2), nz = (dx / len) * (w / 2);
    const g = new THREE.BufferGeometry();
    const lift = 0.035;
    g.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(
        [x0 - nx, y0 + lift, z0 - nz, x0 + nx, y0 + lift, z0 + nz, x1 + nx, y1 + lift, z1 + nz, x1 - nx, y1 + lift, z1 - nz],
        3
      )
    );
    g.setAttribute("normal", new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
    g.setIndex([0, 2, 1, 0, 3, 2]);
    out.push(g);
  };
  for (const side of [-1, 1]) {
    for (let m = lane.leaveM; m < lane.rejoinM - 2; m += 2) {
      const a = lane.pointAt(m, { ...pt });
      const b = lane.pointAt(m + 2, { ...pt });
      const o = side * HALF;
      quad(lines, a.x - a.tz * o, a.y, a.z + a.tx * o, b.x - b.tz * o, b.y, b.z + b.tx * o, 0.25);
    }
  }
  for (const m of [lane.limitStartM, lane.limitEndM]) {
    const a = lane.pointAt(m, { ...pt });
    quad(lines, a.x + a.tz * HALF, a.y, a.z - a.tx * HALF, a.x - a.tz * HALF, a.y, a.z + a.tx * HALF, 0.4);
  }
  for (const b of lane.boxes) {
    const c = Math.cos(b.yawRad), s = Math.sin(b.yawRad);
    const P = (lx: number, lz: number): [number, number] => [b.x + lx * c + lz * s, b.z - lx * s + lz * c];
    const corners: [number, number][] = [P(-1.6, -3), P(1.6, -3), P(1.6, 3), P(-1.6, 3)];
    for (let i = 0; i < 4; i++) {
      const [x0, z0] = corners[i];
      const [x1, z1] = corners[(i + 1) % 4];
      quad(boxPaint, x0, b.y, z0, x1, b.y, z1, 0.2);
    }
    const [sx0, sz0] = P(-1.3, 2.2);
    const [sx1, sz1] = P(1.3, 2.2);
    quad(boxPaint, sx0, b.y, sz0, sx1, b.y, sz1, 0.3);
  }
  const paint = (parts: THREE.BufferGeometry[], colour: number, name: string) => {
    if (!parts.length) return;
    const geo = mergeGeometries(parts, false);
    for (const g of parts) g.dispose();
    if (!geo) return;
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: colour, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    mesh.name = name;
    mesh.receiveShadow = true;
    group.add(mesh);
  };
  paint(lines, 0xeeeeee, "Venue_PitLaneLines");
  paint(boxPaint, 0xf5c518, "Venue_PitBoxes");
  // (`garage` is + to the right of the lane's direction; a box's frame has +X to its left)
  garages(lane, -garage, group);
}

/** A garage bay's depth from the wall line, its height (m) */
const GARAGE_DEPTH_M = 9;
const GARAGE_H_M = 5;
/** The garages' fronts this far past the boxes' centres (sim/trackgen/generate.ts `PIT_GARAGE_PAST_BOX_M`) */
const GARAGE_FRONT_M = 7;

/**
 * The garages behind the boxes, one bay a box, open to the lane: an epoxy floor, the team's colour on the back wall and
 * the fascia over the door, white dividers, a ceiling of light strips, tyres stacked in their blankets, tool trolleys
 * and a timing screen on the back wall. Beside the lane on the pit wall, a team's stand every third box: a raised
 * platform under a canopy, its bank of screens. One mesh of vertex-coloured boxes and one of lit panels.
 */
function garages(lane: NonNullable<ProceduralVenueOptions["pitLane"]>, garageSide: number, group: THREE.Group): void {
  const solid: THREE.BufferGeometry[] = [];
  const lit: THREE.BufferGeometry[] = [];
  const col = new THREE.Color();
  const boxes = lane.boxes;
  let spacing = Infinity;
  for (let i = 1; i < boxes.length; i++) spacing = Math.min(spacing, Math.abs(boxes[i].laneM - boxes[i - 1].laneM));
  const bayW = Math.min(8, Number.isFinite(spacing) ? spacing : 7);
  const TEAM = ["#2b6cff", "#ff7a1a", "#1fd1a0", "#c8c8c8", "#e0213a", "#a66bff", "#ffd21f", "#5ad1ff", "#ff5fa2", "#7bd389"];
  /** A box in the bay's frame (x across from the box toward the garages, z along the lane), coloured */
  const part = (out: THREE.BufferGeometry[], b: PitBox, x: number, y: number, z: number, sx: number, sy: number, sz: number, colour: THREE.ColorRepresentation, round = 0) => {
    const g = round > 0 ? new RoundedBoxGeometry(sx, sy, sz, 2, round).toNonIndexed() : new THREE.BoxGeometry(sx, sy, sz).toNonIndexed();
    g.deleteAttribute("uv");
    col.set(colour);
    const n = g.getAttribute("position").count;
    const c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) (c[i * 3] = col.r), (c[i * 3 + 1] = col.g), (c[i * 3 + 2] = col.b);
    g.setAttribute("color", new THREE.BufferAttribute(c, 3));
    const cos = Math.cos(b.yawRad), sin = Math.sin(b.yawRad);
    const lx = x * garageSide;
    g.rotateY(b.yawRad);
    g.translate(b.x + lx * cos + z * sin, b.y + y, b.z - lx * sin + z * cos);
    out.push(g);
  };
  const tyre = (b: PitBox, x: number, z: number, y: number, blanket: string) => {
    const t = new THREE.CylinderGeometry(0.36, 0.36, 0.36, 18).toNonIndexed();
    t.deleteAttribute("uv");
    const n = t.getAttribute("position").count;
    const c = new Float32Array(n * 3);
    const bc = new THREE.Color(blanket).multiplyScalar(0.55);
    const pos = t.getAttribute("position");
    for (let i = 0; i < n; i++) {
      // the blanket's colour round the tread, the black sidewall's showing top and bottom
      const top = Math.abs(pos.getY(i)) > 0.17 && Math.hypot(pos.getX(i), pos.getZ(i)) < 0.3;
      const cc = top ? new THREE.Color(0x111214) : bc;
      (c[i * 3] = cc.r), (c[i * 3 + 1] = cc.g), (c[i * 3 + 2] = cc.b);
    }
    t.setAttribute("color", new THREE.BufferAttribute(c, 3));
    const cos = Math.cos(b.yawRad), sin = Math.sin(b.yawRad);
    const lx = x * garageSide;
    t.translate(b.x + lx * cos + z * sin, b.y + y, b.z - lx * sin + z * cos);
    solid.push(t);
  };
  // where each bay's garage lies in the merged meshes (its pieces, before the pit wall's stand), so a race can take one
  // bay's out and put the player's team's own garage there (hideGarageBay)
  const bayParts: { index: number; solid: [number, number]; lit: [number, number] }[] = [];
  for (const b of boxes) {
    const team = TEAM[b.index % TEAM.length];
    const s0 = solid.length, l0 = lit.length;
    const front = GARAGE_FRONT_M;
    const back = front + GARAGE_DEPTH_M;
    const mid = (front + back) / 2;
    const half = bayW / 2;
    // floor, ceiling, back wall (dark above the team's band), the fascia over the door in the team's colour
    part(solid, b, mid, 0.03, 0, GARAGE_DEPTH_M, 0.06, bayW, 0xcfd3d9);
    part(solid, b, mid, GARAGE_H_M + 0.15, 0, GARAGE_DEPTH_M + 0.4, 0.3, bayW + 0.2, 0x2a2d33);
    part(solid, b, back, 1.4, 0, 0.2, 2.8, bayW, team);
    part(solid, b, back, 2.8 + (GARAGE_H_M - 2.8) / 2, 0, 0.2, GARAGE_H_M - 2.8, bayW, 0x1d2026);
    part(solid, b, front - 0.1, GARAGE_H_M - 0.35, 0, 0.3, 0.7, bayW, team);
    part(solid, b, front - 0.26, GARAGE_H_M - 0.35, 0, 0.02, 0.18, bayW * 0.7, 0xf2f3f5);
    // the dividers between bays
    part(solid, b, mid, GARAGE_H_M / 2, -half, GARAGE_DEPTH_M, GARAGE_H_M, 0.2, 0xe6e8eb);
    part(solid, b, mid, GARAGE_H_M / 2, half, GARAGE_DEPTH_M, GARAGE_H_M, 0.2, 0xe6e8eb);
    // light strips in the ceiling, the timing screen on the back wall
    for (const z of [-half * 0.55, 0, half * 0.55]) part(lit, b, mid, GARAGE_H_M - 0.02, z, GARAGE_DEPTH_M * 0.8, 0.04, 0.22, 0xffffff);
    part(solid, b, back - 0.15, 2.3, 0, 0.1, 1.0, 1.8, 0x0d0f12);
    part(lit, b, back - 0.21, 2.3, 0, 0.02, 0.86, 1.66, 0x6fd3ff);
    // tyres in their blankets, stacked four high in the back corners; tool trolleys along the dividers
    for (const z of [-half + 0.7, half - 0.7]) for (let k = 0; k < 4; k++) tyre(b, back - 0.8, z, 0.2 + k * 0.38, team);
    for (const z of [-half + 0.55, half - 0.55]) {
      part(solid, b, front + 3.2, 0.5, z, 1.3, 0.95, 0.55, 0xc7282e, 0.03);
      part(solid, b, front + 3.2, 0.98, z, 1.32, 0.04, 0.58, 0x2a2d33);
    }
    // a spare front wing on its stand, and the crew's bench
    part(solid, b, front + 6.2, 0.75, 0, 0.5, 0.06, 1.8, 0x15171c);
    part(solid, b, front + 6.2, 0.38, 0, 0.12, 0.75, 0.12, 0x8a919c);
    part(solid, b, back - 1.9, 0.45, half - 1.8, 0.5, 0.9, 1.6, 0x3a3e46, 0.05);
    bayParts.push({ index: b.index, solid: [s0, solid.length], lit: [l0, lit.length] });
    // the pit wall's stands, every third box, on the far side of the lane: a raised platform, a canopy, the screens
    if (b.index % 3 === 1) {
      const wx = -(3.2 + 3.5 + 0.9);
      part(solid, b, wx, 0.6, 0, 1.4, 1.2, 3.6, 0x30343b);
      part(solid, b, wx, 2.9, 0, 1.8, 0.12, 4.0, 0x1b1f27);
      for (const z of [-1.8, 1.8]) part(solid, b, wx - 0.6, 1.8, z, 0.1, 2.2, 0.1, 0x8a919c);
      part(solid, b, wx + 0.35, 1.85, 0, 0.08, 0.55, 3.0, 0x0d0f12);
      part(lit, b, wx + 0.31, 1.85, 0, 0.01, 0.45, 2.9, 0x7fe0ff);
      part(solid, b, wx, 2.7, 0, 1.82, 0.16, 4.02, team);
    }
  }
  const mesh = (parts: THREE.BufferGeometry[], material: THREE.Material, name: string) => {
    if (!parts.length) return;
    // each bay's vertices in the merged mesh
    const starts: number[] = [];
    let n = 0;
    for (const g of parts) (starts.push(n), (n += g.getAttribute("position").count));
    starts.push(n);
    const which = name === "Venue_Garages" ? "solid" : "lit";
    const bays = bayParts.map((bp) => ({ index: bp.index, start: starts[bp[which][0]], end: starts[bp[which][1]] }));
    const geo = mergeGeometries(parts, false);
    for (const g of parts) g.dispose();
    if (!geo) return;
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, material);
    m.name = name;
    m.userData.bays = bays;
    m.castShadow = name !== "Venue_GarageLights";
    m.receiveShadow = true;
    group.add(m);
  };
  mesh(solid, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.08 }), "Venue_Garages");
  mesh(lit, new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }), "Venue_GarageLights");
}

export function buildProceduralVenue(o: ProceduralVenueOptions): THREE.Group {
  const group = new THREE.Group();
  group.name = "OverlineProceduralVenue";
  const { samples } = o;
  const n = samples.length;
  if (n < 8) return group;
  const rng = rngFor(o.id);
  // the circuit's own look (trackgen/identity.ts): its roofs, concrete, seats and woods
  const theme = venueTheme(o.id);
  const grid = new SampleGrid(samples, o.wallOuterAt);
  const groundAt = o.groundAt ?? (() => o.groundY);
  /**
   * The lowest ground under a footprint, half a metre round it and every 3 m across it, less 0.3 m: its foot is set into
   * the slope, never standing over a dip between two of the points looked at
   */
  const footY = (centre: THREE.Vector3, fwd: THREE.Vector3, right: THREE.Vector3, lengthM: number, depthM: number) => {
    let low = Infinity;
    const L = lengthM / 2 + 0.5;
    const D = depthM / 2 + 0.5;
    const nl = Math.max(2, Math.ceil((2 * L) / 3));
    const nd = Math.max(2, Math.ceil((2 * D) / 3));
    for (let a = 0; a <= nl; a++) {
      for (let d = 0; d <= nd; d++) {
        const u = -L + (2 * L * a) / nl;
        const v = -D + (2 * D * d) / nd;
        low = Math.min(low, groundAt(centre.x + fwd.x * u + right.x * v, centre.z + fwd.z * u + right.z * v));
      }
    }
    return low - 0.3;
  };
  const at = (s: number) => samples[Math.floor((((s % o.totalLengthM) + o.totalLengthM) % o.totalLengthM) / o.totalLengthM * n) % n];

  const concrete: Builder = { parts: [] };
  const seats: Builder = { parts: [] };
  const roofs: Builder = { parts: [] };
  const fronts: Builder = { parts: [] };
  const footprints: { x: number; z: number; r: number }[] = [];
  const colliders: VenueColliders = { boxes: [], posts: [] };
  /** A solid box for Object Detection, as `addBox` builds it */
  const solid = (cx: number, cz: number, sx: number, sz: number, yaw: number, y0: number, y1: number) => colliders.boxes.push({ cx, cz, sx, sz, yaw, y0, y1 });

  /**
   * A building `lengthM` long along the track at `s`, its near face `gapM` past the wall on `side`: placed only where
   * every corner of its footprint, and points along its faces, stand clear of the circuit
   */
  const place = (s: number, side: number, lengthM: number, depthM: number, gapM: number) => {
    const c = at(s);
    const fwd = new THREE.Vector3(c.tangent.x, 0, c.tangent.z).normalize();
    const right = new THREE.Vector3(c.binormal.x, 0, c.binormal.z).normalize();
    const off = o.wallOuterAt(c, side) + gapM + depthM / 2;
    const centre = c.position.clone().addScaledVector(right, side * off);
    for (let a = -1; a <= 1; a += 0.25) {
      for (const d of [-1, 1]) {
        const p = centre.clone().addScaledVector(fwd, (a * lengthM) / 2).addScaledVector(right, (side * d * depthM) / 2);
        if (!grid.clear(p.x, p.z, gapM * 0.6)) return null;
        if (o.avoid?.(p.x, p.z)) return null;
      }
    }
    for (const f of footprints) if (Math.hypot(f.x - centre.x, f.z - centre.z) < f.r + Math.max(lengthM, depthM) / 2) return null;
    footprints.push({ x: centre.x, z: centre.z, r: Math.hypot(lengthM, depthM) / 2 + 6 });
    // yaw: the building's local +X along the track, local +Z away from it
    const yaw = Math.atan2(-fwd.z, fwd.x);
    const away = right.clone().multiplyScalar(side);
    const groundY = o.groundAt ? footY(centre, fwd, right, lengthM, depthM) : o.groundY;
    return { centre, fwd, away, yaw, groundY, baseY: Math.max(groundY, c.position.y - 0.3), roadY: c.position.y };
  };

  /** Tiered seats rising away from the track, a roof over the back rows */
  const grandstand = (s: number, side: number, lengthM: number, rows = 9) => {
    const depth = rows * 1.0 + 2;
    const p = place(s, side, lengthM, depth, 7);
    if (!p) return false;
    const { centre, away, yaw, baseY, groundY } = p;
    // a solid plinth from the ground to the first row
    const plinth = Math.max(0.6, baseY - groundY + 1.2);
    const near = centre.clone().addScaledVector(away, -depth / 2);
    addBox(concrete, centre.x, groundY + plinth / 2, centre.z, lengthM, plinth, depth, yaw);
    solid(centre.x, centre.z, lengthM, depth, yaw, groundY, groundY + plinth + 0.55 * rows + 3.4);
    for (let r = 0; r < rows; r++) {
      const rise = plinth + 0.55 * (r + 1);
      const mid = near.clone().addScaledVector(away, 1.0 + r + 0.5);
      // each row a step: its riser face carries the crowd
      addBox(seats, mid.x, groundY + rise - 0.275, mid.z, lengthM, 0.55, 1.0, yaw, 12, 2.2);
    }
    const top = plinth + 0.55 * rows;
    const back = near.clone().addScaledVector(away, depth - 0.4);
    addBox(concrete, back.x, groundY + (top + 3.4) / 2, back.z, lengthM, top + 3.4, 0.8, yaw);
    // the roof, cantilevered over the upper rows, on posts at the back
    const roofMid = near.clone().addScaledVector(away, depth * 0.62);
    addBox(roofs, roofMid.x, groundY + top + 3.6, roofMid.z, lengthM + 2, 0.35, depth * 0.8, yaw);
    for (let x = -lengthM / 2 + 2; x <= lengthM / 2 - 2; x += 12) {
      const post = back.clone().addScaledVector(p.fwd, x).addScaledVector(away, -0.6);
      addBox(roofs, post.x, groundY + (top + 3.6) / 2, post.z, 0.4, top + 3.6, 0.4, yaw);
    }
    return true;
  };

  // The pit building and the main grandstand face each other across the start straight
  const startS = Number.isFinite(o.startS) ? o.startS : 0;
  const lane = o.pitLane && o.pitLane.boxes.length ? o.pitLane : null;
  // With a pit lane: the building stands behind its boxes, the whole row of them, on the lane's side
  let pitSide = rng() < 0.5 ? -1 : 1;
  let pitS = startS + 30;
  let pitLens = [180, 140, 100, 70];
  let pitGap = 14;
  if (lane) {
    const mid = lane.boxes[Math.floor(lane.boxes.length / 2)];
    let best = Infinity;
    for (const c of samples) {
      const d = (c.position.x - mid.x) ** 2 + (c.position.z - mid.z) ** 2;
      if (d < best) {
        best = d;
        pitS = c.s;
        pitSide = (mid.x - c.position.x) * c.binormal.x + (mid.z - c.position.z) * c.binormal.z >= 0 ? 1 : -1;
      }
    }
    const span = Math.abs(lane.boxes[lane.boxes.length - 1].laneM - lane.boxes[0].laneM) + 12;
    pitS = (lane.boxes[0].laneM + lane.boxes[lane.boxes.length - 1].laneM) / 2 - mid.laneM + pitS;
    pitLens = [span, span * 0.8, 70];
    // behind the garages (`GARAGE_DEPTH_M`), its glass band over their roofs
    pitGap = GARAGE_DEPTH_M + 0.6;
    pitLaneScenery(lane, samples, concrete, colliders, group);
  }
  for (const len of pitLens) {
    const p = place(pitS, pitSide, len, 16, pitGap);
    if (!p) continue;
    const { centre, away, yaw, fwd, roadY } = p;
    // Its floor at the pit lane's level, its walls down into the ground under it
    const g = p.groundY;
    const top = Math.max(roadY, g + 0.3) + 8.5;
    const h = top - g;
    addBox(concrete, centre.x, g + h / 2, centre.z, len, h, 16, yaw);
    solid(centre.x, centre.z, len, 16, yaw, g, top);
    // its front: doors and the glass band, on a thin skin facing the track, from the floor up
    const face = centre.clone().addScaledVector(away, -8.05);
    addBox(fronts, face.x, top - 4.25, face.z, len, 8.5, 0.1, yaw, 8.5);
    if (h > 8.6) addBox(concrete, face.x, g + (h - 8.5) / 2, face.z, len, h - 8.5, 0.12, yaw);
    addBox(roofs, centre.x, top + 0.25, centre.z, len + 1.5, 0.5, 17.5, yaw);
    // the race control tower at one end
    const tower = centre.clone().addScaledVector(fwd, len / 2 - 8);
    const towerTop = top + 9.5;
    addBox(concrete, tower.x, g + (towerTop - g) / 2, tower.z, 12, towerTop - g, 12, yaw);
    solid(tower.x, tower.z, 12, 12, yaw, g, towerTop);
    addBox(fronts, tower.clone().addScaledVector(away, -6.05).x, towerTop - 4, tower.clone().addScaledVector(away, -6.05).z, 12, 6, 0.1, yaw, 8.5);
    break;
  }
  for (const len of [160, 120, 80]) if (grandstand(startS - 20, -pitSide, len, 12)) break;

  // Grandstands on the outside of the slowest corners: the apex samples of the tightest turns, apart from each other
  const apexes: { s: number; k: number; side: number }[] = [];
  for (let i = 0; i < n; i++) {
    const k = samples[i].curvature;
    const prev = samples[(i - 1 + n) % n].curvature;
    const next = samples[(i + 1) % n].curvature;
    if (Math.abs(k) > 0.012 && Math.abs(k) >= Math.abs(prev) && Math.abs(k) >= Math.abs(next)) {
      // positive curvature turns right: its outside is on the left
      apexes.push({ s: samples[i].s, k: Math.abs(k), side: k > 0 ? -1 : 1 });
    }
  }
  apexes.sort((a, b) => b.k - a.k);
  const used: number[] = [startS];
  let stands = 0;
  for (const a of apexes) {
    if (stands >= 3) break;
    if (used.some((u) => Math.min(Math.abs(u - a.s), o.totalLengthM - Math.abs(u - a.s)) < 250)) continue;
    for (const len of [80, 60, 40]) {
      if (grandstand(a.s, a.side, len, 8)) {
        used.push(a.s);
        stands++;
        break;
      }
    }
  }

  const crowd = crowdTexture(rng);
  const front = pitFrontTexture();
  const meshes = [
    meshOf(concrete, new THREE.MeshStandardMaterial({ color: theme.concrete, roughness: 0.9 }), "Venue_Concrete"),
    meshOf(seats, new THREE.MeshStandardMaterial({ color: crowd ? new THREE.Color(0xffffff).lerp(new THREE.Color(theme.seats), 0.25) : theme.seats, map: crowd, roughness: 0.95 }), "Venue_Seats"),
    meshOf(roofs, new THREE.MeshStandardMaterial({ color: theme.roof, roughness: 0.6, metalness: 0.3 }), "Venue_Roofs"),
    meshOf(fronts, new THREE.MeshStandardMaterial({ color: front ? 0xffffff : 0xd9dde3, map: front, roughness: 0.5 }), "Venue_PitFront"),
  ];
  for (const m of meshes) if (m) group.add(m);

  // Woods: trees in clumps, a value-noise field deciding where the woods are, none within 22 m of a wall
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const s of samples) {
    minX = Math.min(minX, s.position.x);
    maxX = Math.max(maxX, s.position.x);
    minZ = Math.min(minZ, s.position.z);
    maxZ = Math.max(maxZ, s.position.z);
  }
  const pad = 260;
  minX -= pad; maxX += pad; minZ -= pad; maxZ += pad;
  const lattice = 90;
  const noise = new Map<string, number>();
  const node = (i: number, j: number) => {
    const key = `${i},${j}`;
    let v = noise.get(key);
    if (v === undefined) noise.set(key, (v = rng()));
    return v;
  };
  const woods = (x: number, z: number) => {
    const fx = (x - minX) / lattice, fz = (z - minZ) / lattice;
    const i = Math.floor(fx), j = Math.floor(fz);
    const tx = fx - i, tz = fz - j;
    const sx = tx * tx * (3 - 2 * tx), sz = tz * tz * (3 - 2 * tz);
    const a = node(i, j) + (node(i + 1, j) - node(i, j)) * sx;
    const b = node(i, j + 1) + (node(i + 1, j + 1) - node(i, j + 1)) * sx;
    return a + (b - a) * sz;
  };
  const wanted = Math.round((o.light ? 450 : 1100) * theme.treeDensity);
  const trees: { x: number; y: number; z: number; h: number; tone: number }[] = [];
  for (let tries = 0; tries < wanted * 12 && trees.length < wanted; tries++) {
    const x = minX + rng() * (maxX - minX);
    const z = minZ + rng() * (maxZ - minZ);
    const w = woods(x, z);
    if (w < 0.52 || rng() > (w - 0.52) * 3.2) continue;
    if (!grid.clear(x, z, 22)) continue;
    if (o.avoid?.(x, z)) continue;
    if (footprints.some((f) => Math.hypot(f.x - x, f.z - z) < f.r + 4)) continue;
    trees.push({ x, y: groundAt(x, z) - 0.15, z, h: 7 + rng() * 9, tone: rng() });
  }
  if (trees.length) {
    const trunkGeo = new THREE.CylinderGeometry(0.18, 0.28, 1, 6);
    trunkGeo.translate(0, 0.5, 0);
    const crownGeo = crownGeometry();
    const trunks = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ color: theme.trunk, roughness: 1 }), trees.length);
    const crowns = new THREE.InstancedMesh(crownGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92 }), trees.length);
    trunks.name = "Venue_TreeTrunks";
    crowns.name = "Venue_TreeCrowns";
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const v = new THREE.Vector3();
    const sc = new THREE.Vector3();
    const colour = new THREE.Color();
    trees.forEach((t, i) => {
      // the trunk (0.28 m at its foot, a little more for the roots)
      colliders.posts.push({ x: t.x, z: t.z, r: 0.35, y0: t.y, y1: t.y + t.h * 0.45 });
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), t.tone * Math.PI * 2);
      m.compose(v.set(t.x, t.y, t.z), q, sc.set(1, t.h * 0.45, 1));
      trunks.setMatrixAt(i, m);
      const r = t.h * (0.26 + t.tone * 0.08);
      m.compose(v.set(t.x, t.y + t.h * 0.62, t.z), q, sc.set(r, t.h * 0.42, r));
      crowns.setMatrixAt(i, m);
      // conifers darker and bluer, broadleaf lighter: one hue range across the woods
      colour.setHSL(theme.crownHue[0] + t.tone * (theme.crownHue[1] - theme.crownHue[0]), theme.crownSat + t.tone * 0.1, theme.crownLight + (1 - t.tone) * 0.1);
      crowns.setColorAt(i, colour);
    });
    for (const im of [trunks, crowns]) {
      im.castShadow = true;
      im.receiveShadow = true;
      im.instanceMatrix.needsUpdate = true;
      im.computeBoundingSphere();
      group.add(im);
    }
    if (crowns.instanceColor) crowns.instanceColor.needsUpdate = true;
  }
  group.userData.colliders = colliders;
  // the buildings' ground, for the land's flora to keep clear of (procedural-terrain.ts `plant`)
  group.userData.footprints = footprints;
  group.updateMatrixWorld(true);
  return group;
}

/**
 * Take one bay's garage out of the venue's merged pit buildings (its triangles collapsed to nothing), for the race to
 * put the player's team's own garage there. The neighbours' dividers stay, so the bay keeps its walls either side
 */
export function hideGarageBay(root: THREE.Object3D, boxIndex: number): boolean {
  let hidden = false;
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    const bays = m.userData?.bays as { index: number; start: number; end: number }[] | undefined;
    if (!m.isMesh || !bays) return;
    const bay = bays.find((b) => b.index === boxIndex);
    if (!bay || bay.end <= bay.start) return;
    const pos = m.geometry.getAttribute("position") as THREE.BufferAttribute;
    const kept = ((m.userData.hiddenBays ??= {}) as Record<number, Float32Array>);
    if (!kept[boxIndex]) kept[boxIndex] = (pos.array as Float32Array).slice(bay.start * 3, bay.end * 3);
    const x = pos.getX(bay.start), y = pos.getY(bay.start), z = pos.getZ(bay.start);
    for (let i = bay.start; i < bay.end; i++) pos.setXYZ(i, x, y, z);
    pos.needsUpdate = true;
    m.geometry.computeBoundingSphere();
    hidden = true;
  });
  return hidden;
}

/** Put a bay's garage back as the venue built it (the player's box moved to another bay) */
export function showGarageBay(root: THREE.Object3D, boxIndex: number): void {
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    const bays = m.userData?.bays as { index: number; start: number; end: number }[] | undefined;
    const kept = m.userData?.hiddenBays as Record<number, Float32Array> | undefined;
    const bay = bays?.find((b) => b.index === boxIndex);
    if (!m.isMesh || !bay || !kept?.[boxIndex]) return;
    const pos = m.geometry.getAttribute("position") as THREE.BufferAttribute;
    (pos.array as Float32Array).set(kept[boxIndex], bay.start * 3);
    delete kept[boxIndex];
    pos.needsUpdate = true;
    m.geometry.computeBoundingSphere();
  });
}

/** The venue's garage bay measurements, for a garage built to stand in one: distance from the box to the front, depth */
export const GARAGE_BAY = { frontM: GARAGE_FRONT_M, depthM: GARAGE_DEPTH_M, heightM: GARAGE_H_M };

