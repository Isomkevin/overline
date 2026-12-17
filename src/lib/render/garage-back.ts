/**
 * The back of the garage, through the opening in the back partition (larger than the front in a real garage, and out
 * of the cameras' sight): a corridor from the opening, and off a hall along the far wall:
 *
 * - the engine room behind glass: a power unit on its stand (block, turbo, exhausts, the energy store), a bench, a
 *   diagnostics screen, "authorised only";
 * - the data room: a wall of monitors stacked two high, a desk, chairs;
 * - the kitchen: a counter with a coffee machine and a kettle, cups, a fridge, snacks, a table with stools;
 * - the spares: shelves of carbon parts (wings, floor edges, bodywork), a spare front wing on its stand, storage bins
 *   along the far wall;
 *
 * and in the garage itself, at the rear on the centreline, the guests' viewing area: a railed pen under the big timing
 * screen with its own timing monitor, a comms panel with two guest headsets, stools.
 *
 * Built in code; lit by its ceiling panels (area lights when the garage has them). The walkable part (the corridor
 * and the hall) is `BACK_WALK`, for the garage's walking camera.
 */
import * as THREE from "three";
import type { ScreenKind } from "./garage-screens";

export interface GarageBackOptions {
  group: THREE.Group;
  W: number;
  D: number;
  keep: <T extends { dispose(): void }>(x: T) => T;
  mats: { dark: THREE.Material; steel: THREE.Material; white: THREE.Material; team: THREE.Material; light: THREE.Material; handle: THREE.Material };
  doorway: { x: number; w: number; h: number };
  areaLights: boolean;
  screen: (kind: ScreenKind, title: string, owner: string) => THREE.CanvasTexture;
  accent: string;
}

/** The back area's depth behind the back wall, and its height */
export const BACK_DEPTH = 4.8;
export const BACK_H = 3.0;

/**
 * Where a walker may stand behind the back wall, as rectangles [x0, x1, z0, z1] relative to the back wall (z = 0 at the
 * wall, negative behind it), for a doorway centred at `doorX`: the corridor from the opening, the hall along the far
 * wall
 */
export function backWalk(doorX: number, W: number): [number, number, number, number][] {
  return [
    [doorX - 0.55, doorX + 0.75, -3.0, 0.4],
    [-W / 2 + 0.5, W / 2 - 1.3, -4.45, -2.85],
  ];
}

function sign(text: string, w: number, h: number, bg = "#16181d", fg = "#f2f3f5", accent?: string): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = Math.round((512 * h) / w);
  const g = c.getContext("2d")!;
  g.fillStyle = bg;
  g.fillRect(0, 0, c.width, c.height);
  if (accent) {
    g.fillStyle = accent;
    g.fillRect(0, c.height - 8, c.width, 8);
  }
  g.fillStyle = fg;
  g.font = `800 ${Math.round(c.height * 0.42)}px Inter, Arial, sans-serif`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text, c.width / 2, c.height * 0.48, c.width - 30);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function buildGarageBack(o: GarageBackOptions): void {
  const { group, W, D, keep, mats, doorway } = o;
  const back = -D / 2;
  const zB = back - BACK_DEPTH;
  const canDraw = typeof document !== "undefined";
  const add = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = group) => {
    const mesh = new THREE.Mesh(keep(g), m);
    mesh.position.set(x, y, z);
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };
  const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number, parent?: THREE.Object3D) => add(new THREE.BoxGeometry(w, h, d), m, x, y, z, parent);
  const cyl = (r: number, h: number, m: THREE.Material, x: number, y: number, z: number, seg = 18) => add(new THREE.CylinderGeometry(r, r, h, seg), m, x, y, z);
  const plane = (w: number, h: number, m: THREE.Material, x: number, y: number, z: number, ry = 0) => {
    const p = add(new THREE.PlaneGeometry(w, h), m, x, y, z);
    p.rotation.y = ry;
    return p;
  };
  const signAt = (text: string, w: number, h: number, x: number, y: number, z: number, ry = 0, accent = true) => {
    if (!canDraw) return;
    plane(w, h, keep(new THREE.MeshBasicMaterial({ map: keep(sign(text, w, h, "#16181d", "#f2f3f5", accent ? o.accent : undefined)), toneMapped: false })), x, y, z, ry);
  };
  const wall = keep(new THREE.MeshStandardMaterial({ color: 0xd4d7dc, roughness: 0.75 }));
  const floorM = keep(new THREE.MeshStandardMaterial({ color: 0x8e939b, roughness: 0.4 }));
  const ceilM = keep(new THREE.MeshStandardMaterial({ color: 0x2a2d33, roughness: 0.8 }));
  const glass = keep(new THREE.MeshStandardMaterial({ color: 0xbfd6e6, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide }));
  const carbon = keep(new THREE.MeshStandardMaterial({ color: 0x1c1d20, roughness: 0.32, metalness: 0.3 }));
  const metal = keep(new THREE.MeshStandardMaterial({ color: 0x5b6068, roughness: 0.35, metalness: 0.85 }));
  const hot = keep(new THREE.MeshStandardMaterial({ color: 0x8a5a3a, roughness: 0.4, metalness: 0.8 }));
  const whiteGoods = keep(new THREE.MeshStandardMaterial({ color: 0xf1f2f4, roughness: 0.3 }));
  const wood = keep(new THREE.MeshStandardMaterial({ color: 0x9a7350, roughness: 0.6 }));

  // ── The shell: floor, ceiling, walls (inward), and the back of the partition facing in, cut for the opening ──
  const cx = 0, cz = (back + zB) / 2;
  const fl = plane(W, BACK_DEPTH, floorM, cx, 0, cz);
  fl.rotation.x = -Math.PI / 2;
  const ce = plane(W, BACK_DEPTH, ceilM, cx, BACK_H, cz);
  ce.rotation.x = Math.PI / 2;
  plane(W, BACK_H, wall, cx, BACK_H / 2, zB); // the far wall, facing the garage
  plane(BACK_DEPTH, BACK_H, wall, -W / 2, BACK_H / 2, cz, Math.PI / 2);
  plane(BACK_DEPTH, BACK_H, wall, W / 2, BACK_H / 2, cz, -Math.PI / 2);
  const dx0 = doorway.x - doorway.w / 2, dx1 = doorway.x + doorway.w / 2;
  const inner = (x0: number, x1: number, y0: number, y1: number) => plane(x1 - x0, y1 - y0, wall, (x0 + x1) / 2, (y0 + y1) / 2, back - 0.01, Math.PI);
  inner(-W / 2, dx0, 0, BACK_H);
  inner(dx1, W / 2, 0, BACK_H);
  inner(dx0, dx1, doorway.h, BACK_H);
  // the ceiling's light panels down the corridor and the hall
  const lightAt: THREE.Vector3[] = [];
  for (const [x, z] of [
    [doorway.x, back - 1.4],
    [-3.6, zB + 0.9],
    [0, zB + 0.9],
    [3.6, zB + 0.9],
    [-3.6, back - 1.3],
    [0.8, back - 1.3],
  ]) {
    const lp = plane(1.2, 0.5, mats.light, x, BACK_H - 0.01, z);
    lp.rotation.x = Math.PI / 2;
    lightAt.push(new THREE.Vector3(x, BACK_H - 0.02, z));
  }
  // (area lights shine down only, so none of this light reaches the garage through its wall)
  if (o.areaLights) {
    for (const p of [lightAt[0], lightAt[2], lightAt[4], lightAt[5]]) {
      const l = new THREE.RectAreaLight(0xfff6ec, 3.2, 1.6, 1.0);
      l.position.copy(p);
      l.lookAt(p.x, 0, p.z);
      group.add(l);
    }
  }

  // the rooms' partitions: a run of walls 2.6 m high between the rooms and the hall
  const roomFront = back - 2.7; // the rooms' open side, onto the hall
  const roomFloor = (x0: number, x1: number, c: number, r: number) => {
    const f = plane(x1 - x0, 2.7, keep(new THREE.MeshStandardMaterial({ color: c, roughness: r })), (x0 + x1) / 2, 0.004, back - 1.35);
    f.rotation.x = -Math.PI / 2;
  };
  roomFloor(-W / 2, -3.47, 0x7a5a3f, 0.55);
  roomFloor(-3.41, -1.03, 0x2b2e35, 0.95);
  roomFloor(-0.97, doorway.x - doorway.w / 2 - 0.15, 0xc3c7cd, 0.25);
  // a team-colour stripe along the hall's far wall, above the bins
  box(W - 0.2, 0.12, 0.02, mats.team, 0, 2.15, zB + 0.012);
  const part = (x0: number, x1: number, z0: number, z1: number, m: THREE.Material = mats.white) => box(Math.max(0.06, x1 - x0), 2.6, Math.max(0.06, z1 - z0), m, (x0 + x1) / 2, 1.3, (z0 + z1) / 2);
  // the corridor's walls: on its left the engine room's glass, on its right the spares
  const engX0 = -1.0, engX1 = dx0 - 0.12;
  part(engX1 - 0.03, engX1 + 0.03, roomFront, back - 0.02, glass);
  box(0.06, 0.06, 2.68, mats.steel, engX1, 2.6, back - 1.35);
  part(dx1 + 0.12, dx1 + 0.18, roomFront, back - 0.02);
  // between the rooms
  part(engX0 - 0.03, engX0 + 0.03, roomFront, back - 0.02);
  part(-3.5, -3.44, roomFront, back - 0.02);
  // the engine room's front onto the hall: glass, a door gap
  part(engX0, engX1 - 0.9, roomFront - 0.03, roomFront + 0.03, glass);
  box(engX1 - engX0, 0.06, 0.06, mats.steel, (engX0 + engX1) / 2, 2.6, roomFront);

  // ── The engine room: the power unit on its stand ──
  const pu = new THREE.Group();
  pu.position.set((engX0 + engX1) / 2, 0, back - 1.35);
  group.add(pu);
  box(1.2, 0.05, 0.8, mats.steel, 0, 0.42, 0, pu);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    box(0.05, 0.4, 0.05, mats.steel, sx * 0.55, 0.2, sz * 0.35, pu);
    const w = box(0.08, 0.08, 0.04, mats.dark, sx * 0.55, 0.04, sz * 0.35, pu);
    void w;
  }
  box(0.62, 0.42, 0.5, metal, 0, 0.66, 0, pu); // the block
  for (const sx of [-1, 1]) {
    const head = box(0.6, 0.14, 0.2, metal, 0, 0.92, sx * 0.17, pu);
    head.rotation.x = -sx * 0.35;
    // exhausts: three primaries each side into a collector
    for (let k = 0; k < 3; k++) {
      const pts = [new THREE.Vector3(-0.2 + k * 0.2, 0.78, sx * 0.27), new THREE.Vector3(-0.15 + k * 0.17, 0.62, sx * 0.4), new THREE.Vector3(0.38, 0.55, sx * 0.3)];
      add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 12, 0.022, 8), hot, 0, 0, 0, pu);
    }
  }
  const turbo = add(new THREE.CylinderGeometry(0.12, 0.12, 0.16, 20), hot, 0.42, 0.62, 0, pu);
  turbo.rotation.z = Math.PI / 2;
  box(0.3, 0.18, 0.36, mats.team, -0.42, 0.6, 0, pu); // the energy store's housing, in the team's colour
  box(0.16, 0.1, 0.2, mats.dark, -0.1, 1.0, 0, pu); // the airbox
  // the bench and its diagnostics screen
  box(0.7, 0.9, 1.6, mats.white, engX0 + 0.4, 0.45, back - 1.3);
  box(0.72, 0.04, 1.62, mats.dark, engX0 + 0.4, 0.92, back - 1.3);
  if (canDraw) {
    const t = o.screen("engine", "Power unit · dyno run", "Power unit engineer");
    box(0.04, 0.42, 0.66, mats.dark, engX0 + 0.12, 1.3, back - 1.3);
    plane(0.6, 0.36, keep(new THREE.MeshBasicMaterial({ map: t, toneMapped: false })), engX0 + 0.145, 1.3, back - 1.3, Math.PI / 2);
  }
  signAt("ENGINE ROOM · AUTHORISED ONLY", 1.6, 0.22, (engX0 + engX1) / 2 - 0.3, 2.3, roomFront - 0.04, Math.PI);

  // ── The data room: a wall of monitors stacked two high, a desk, two chairs ──
  const dataX0 = -3.44, dataX1 = engX0;
  box(dataX1 - dataX0 - 0.2, 0.05, 0.75, mats.dark, (dataX0 + dataX1) / 2, 0.75, back - 0.5);
  box(0.05, 0.72, 0.6, mats.steel, dataX0 + 0.2, 0.37, back - 0.5);
  box(0.05, 0.72, 0.6, mats.steel, dataX1 - 0.2, 0.37, back - 0.5);
  if (canDraw) {
    const kinds: [ScreenKind, string, string][] = [
      ["timing", "Live timing", "Data engineer"],
      ["telemetry", "Telemetry", "Data engineer"],
      ["map", "Track", "Data engineer"],
      ["umbilical", "Car 01 · umbilical", "Systems engineer"],
      ["terminal", "Data jobs", "Data engineer"],
      ["sectors", "Sectors", "Data engineer"],
    ];
    for (let i = 0; i < 6; i++) {
      const x = dataX0 + 0.45 + (i % 3) * 0.78, y = 1.25 + Math.floor(i / 3) * 0.48;
      box(0.74, 0.44, 0.04, mats.dark, x, y, back - 0.05);
      plane(0.68, 0.38, keep(new THREE.MeshBasicMaterial({ map: o.screen(...kinds[i]), toneMapped: false })), x, y, back - 0.075, Math.PI);
      void 0;
    }
  }
  for (const x of [dataX0 + 0.8, dataX1 - 0.8]) {
    cyl(0.24, 0.07, mats.dark, x, 0.48, back - 1.15);
    box(0.44, 0.5, 0.06, mats.dark, x, 0.78, back - 1.38);
    cyl(0.03, 0.42, mats.steel, x, 0.24, back - 1.15, 8);
  }
  signAt("DATA", 0.8, 0.22, (dataX0 + dataX1) / 2, 2.3, roomFront - 0.04, Math.PI);

  // ── The kitchen: a counter, a coffee machine and a kettle, cups, a fridge, snacks, a table ──
  const kx = -W / 2;
  box(0.65, 0.9, 2.2, mats.white, kx + 0.35, 0.45, back - 1.25);
  box(0.67, 0.04, 2.22, wood, kx + 0.35, 0.92, back - 1.25);
  box(0.34, 0.42, 0.34, mats.dark, kx + 0.3, 1.15, back - 0.55); // the coffee machine
  box(0.06, 0.06, 0.1, mats.steel, kx + 0.48, 1.05, back - 0.55);
  for (let k = 0; k < 4; k++) cyl(0.035, 0.08, whiteGoods, kx + 0.55, 0.98, back - 0.85 - k * 0.1, 12);
  cyl(0.08, 0.2, mats.steel, kx + 0.3, 1.04, back - 1.25, 16); // the kettle
  for (const [k, c] of [0xe2312b, 0xf3c41b, 0x2f8f4e].entries()) box(0.16, 0.22, 0.1, keep(new THREE.MeshStandardMaterial({ color: c, roughness: 0.6 })), kx + 0.3, 1.05, back - 1.7 - k * 0.14); // snacks
  box(0.7, 1.85, 0.68, whiteGoods, kx + 0.38, 0.925, back - 2.0 + 0.0);
  box(0.03, 0.5, 0.03, mats.handle, kx + 0.74, 1.2, back - 1.75);
  cyl(0.45, 0.04, wood, -4.6, 0.74, back - 1.4, 28);
  cyl(0.04, 0.72, mats.steel, -4.6, 0.37, back - 1.4, 8);
  for (const [sx, sz] of [[-0.6, 0], [0.55, 0.3]]) {
    cyl(0.17, 0.05, mats.dark, -4.6 + sx, 0.62, back - 1.4 + sz, 16);
    cyl(0.025, 0.6, mats.steel, -4.6 + sx, 0.31, back - 1.4 + sz, 8);
  }
  signAt("KITCHEN", 0.9, 0.22, -4.6, 2.3, roomFront - 0.04, Math.PI);

  // ── The spares: shelves of carbon parts beside the corridor, bins along the far wall, a wing on its stand ──
  const sx0 = dx1 + 0.25;
  for (let k = 0; k < 4; k++) {
    const y = 0.35 + k * 0.55;
    box(W / 2 - sx0 - 0.1, 0.03, 0.55, mats.steel, (sx0 + W / 2) / 2, y, back - 0.45);
    for (let j = 0; j < 2; j++) box(0.5, 0.05 + (k === 2 ? 0.16 : 0), 0.45, carbon, sx0 + 0.4 + j * 0.62, y + 0.05 + (k === 2 ? 0.08 : 0), back - 0.45);
  }
  box(0.05, 0.9, 1.4, carbon, W / 2 - 0.4, 0.55, back - 1.8);
  box(0.4, 0.06, 0.4, mats.steel, W / 2 - 0.4, 0.03, back - 1.8);
  signAt("SPARES", 0.9, 0.22, (sx0 + W / 2) / 2, 2.3, back - 0.02, Math.PI);
  for (let k = 0; k < 12; k++) {
    const x = -W / 2 + 0.6 + k * 0.85;
    if (x > W / 2 - 1.5) break;
    box(0.04, 1.6, 0.5, mats.steel, x - 0.38, 0.8, zB + 0.3);
    for (let j = 0; j < 3; j++) box(0.66, 0.3, 0.42, keep(new THREE.MeshStandardMaterial({ color: j === 1 ? 0x2a5fa8 : 0x30343b, roughness: 0.7 })), x, 0.25 + j * 0.5, zB + 0.3);
  }
  void sx0;
}

/** The guests' viewing area at the garage's rear, on the centreline under the big screen */
export function buildViewingArea(o: { group: THREE.Group; D: number; x: number; keep: GarageBackOptions["keep"]; mats: GarageBackOptions["mats"]; screen: GarageBackOptions["screen"]; accent: string }): { x0: number; x1: number; z0: number; z1: number } {
  const { group, keep, mats } = o;
  const back = -o.D / 2;
  const x0 = o.x - 1.45, x1 = o.x + 1.45, z1 = back + 1.45;
  const add = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(keep(g), m);
    mesh.position.set(x, y, z);
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };
  const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number) => add(new THREE.BoxGeometry(w, h, d), m, x, y, z);
  // a mat, the rail round its open sides (posts and a top bar)
  box(x1 - x0, 0.02, z1 - back, keep(new THREE.MeshStandardMaterial({ color: 0x23262c, roughness: 0.9 })), o.x, 0.01, (back + z1) / 2);
  const rail = keep(new THREE.MeshStandardMaterial({ color: 0xc9ced5, roughness: 0.3, metalness: 0.8 }));
  for (let k = 0; k <= 4; k++) box(0.04, 1.0, 0.04, rail, x0 + (k * (x1 - x0)) / 4, 0.5, z1);
  for (const x of [x0, x1]) box(0.04, 1.0, 0.04, rail, x, 0.5, (back + z1) / 2);
  box(x1 - x0, 0.04, 0.05, rail, o.x, 1.0, z1);
  box(x1 - x0, 0.03, 0.04, rail, o.x, 0.55, z1);
  for (const x of [x0, x1]) {
    box(0.05, 0.04, z1 - back, rail, x, 1.0, (back + z1) / 2);
    box(0.05, 0.03, z1 - back, rail, x, 0.55, (back + z1) / 2);
  }
  // the timing monitor on a pole, the comms panel with two guest headsets, stools
  box(0.05, 1.5, 0.05, mats.steel, o.x + 1.1, 0.75, back + 0.5);
  box(0.62, 0.38, 0.05, mats.dark, o.x + 1.1, 1.55, back + 0.5);
  if (typeof document !== "undefined") {
    const t = o.screen("timing", "Guests' timing", "Guests");
    const s = add(new THREE.PlaneGeometry(0.56, 0.32), keep(new THREE.MeshBasicMaterial({ map: t, toneMapped: false })), o.x + 1.1, 1.55, back + 0.53);
    s.castShadow = false;
  }
  box(0.5, 0.32, 0.06, mats.white, o.x - 1.0, 1.25, back + 0.04);
  for (let k = 0; k < 2; k++) {
    box(0.03, 0.03, 0.05, mats.dark, o.x - 1.15 + k * 0.3, 1.2, back + 0.08);
    const band = add(new THREE.TorusGeometry(0.065, 0.008, 6, 16, Math.PI), mats.dark, o.x - 1.15 + k * 0.3, 1.08, back + 0.1);
    void band;
    for (const sx of [-1, 1]) {
      const cup = add(new THREE.CylinderGeometry(0.035, 0.035, 0.025, 14), mats.team, o.x - 1.15 + k * 0.3 + sx * 0.065, 1.06, back + 0.1);
      cup.rotation.z = Math.PI / 2;
    }
  }
  for (let k = 0; k < 3; k++) {
    const x = o.x - 0.8 + k * 0.6;
    add(new THREE.CylinderGeometry(0.17, 0.17, 0.05, 16), mats.dark, x, 0.72, back + 0.85);
    add(new THREE.CylinderGeometry(0.025, 0.025, 0.7, 8), mats.steel, x, 0.35, back + 0.85);
    add(new THREE.CylinderGeometry(0.18, 0.2, 0.02, 16), mats.steel, x, 0.01, back + 0.85);
  }
  if (typeof document !== "undefined") {
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = 48;
    const g = c.getContext("2d")!;
    g.fillStyle = "#16181d";
    g.fillRect(0, 0, 256, 48);
    g.fillStyle = o.accent;
    g.fillRect(0, 42, 256, 6);
    g.fillStyle = "#f2f3f5";
    g.font = "800 24px Inter, Arial, sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText("GUESTS", 128, 22);
    const t = keep(new THREE.CanvasTexture(c));
    t.colorSpace = THREE.SRGBColorSpace;
    add(new THREE.PlaneGeometry(0.6, 0.11), keep(new THREE.MeshBasicMaterial({ map: t, toneMapped: false })), o.x, 1.1, z1 + 0.03);
  }
  return { x0, x1, z0: back, z1 };
}
