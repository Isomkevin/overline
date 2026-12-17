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
  mats: { dark: THREE.Material; steel: THREE.Material; white: THREE.Material; team: THREE.Material; light: THREE.Material; handle: THREE.Material; red?: THREE.Material };
  doorway: { x: number; w: number; h: number };
  areaLights: boolean;
  screen: (kind: ScreenKind, title: string, owner: string) => THREE.CanvasTexture;
  accent: string;
}

/** The back area's depth behind the back wall, and its height */
export const BACK_DEPTH = 8.6;
/** The hall's far side: the partition to the composite workshop and the oil lab */
export const HALL_DEPTH = 4.8;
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
    // the composite workshop's door and floor, the oil lab's door and floor
    [-1.2, -0.45, -5.4, -4.2],
    [-5.4, -0.3, -7.9, -5.3],
    [1.3, 1.95, -5.4, -4.2],
    [0.7, 3.3, -7.9, -5.3],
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

export function buildGarageBack(o: GarageBackOptions): { update(t: number): void } {
  const { group, W, D, keep, mats, doorway } = o;
  const back = -D / 2;
  const zB = back - BACK_DEPTH;
  const hallFar = back - HALL_DEPTH;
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
    [-3.6, hallFar + 0.9],
    [0, hallFar + 0.9],
    [3.6, hallFar + 0.9],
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
  // (the stripe runs along the hall's far side: see the partition below)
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
    if (x < 3.7) continue; // the bins stand beside the lab, along the hall
    box(0.04, 1.6, 0.5, mats.steel, x - 0.38, 0.8, hallFar + 0.3);
    for (let j = 0; j < 3; j++) box(0.66, 0.3, 0.42, keep(new THREE.MeshStandardMaterial({ color: j === 1 ? 0x2a5fa8 : 0x30343b, roughness: 0.7 })), x, 0.25 + j * 0.5, hallFar + 0.3);
  }
  void sx0;
  return buildWorkshopAndLab({ ...o, back, hallFar, zB, box, cyl, plane, signAt, add, wall, glass, carbon, metal, whiteGoods });
}

interface RoomKit {
  back: number;
  hallFar: number;
  zB: number;
  box: (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number, parent?: THREE.Object3D) => THREE.Mesh;
  cyl: (r: number, h: number, m: THREE.Material, x: number, y: number, z: number, seg?: number) => THREE.Mesh;
  plane: (w: number, h: number, m: THREE.Material, x: number, y: number, z: number, ry?: number) => THREE.Mesh;
  signAt: (text: string, w: number, h: number, x: number, y: number, z: number, ry?: number, accent?: boolean) => void;
  add: (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, parent?: THREE.Object3D) => THREE.Mesh;
  wall: THREE.Material;
  glass: THREE.Material;
  carbon: THREE.Material;
  metal: THREE.Material;
  whiteGoods: THREE.Material;
}

/**
 * Beyond the hall: the composite workshop (bodywork repaired and remade: the curing oven and its cycle, the pre-preg
 * freezer, the cutting table with its mat and a sheet of carbon cloth, the racks of cloth and release film, a wing's
 * endplate under a vacuum bag on the repair bench with its pump and gauge, the dust extraction arm, a board of tools,
 * respirators) and the oil-analysis lab (the spectrometer and its screen, racks of sample bottles, a fume cupboard,
 * a microscope, a centrifuge, a lab fridge). The partition between them and the hall has their doors and windows
 */
function buildWorkshopAndLab(o: GarageBackOptions & RoomKit): { update(t: number): void } {
  const { box, cyl, plane, signAt, add, keep, mats, back, hallFar, zB, W, wall, glass, carbon, metal, whiteGoods } = o;
  const H = BACK_H;
  // ── The partition along the hall's far side: the workshop's window and door, the lab's door and window ──
  const pz = hallFar;
  const solid = (x0: number, x1: number, y0: number, y1: number) => box(x1 - x0, y1 - y0, 0.1, mats.white, (x0 + x1) / 2, (y0 + y1) / 2, pz);
  const pane = (x0: number, x1: number, y0: number, y1: number) => {
    box(x1 - x0, y1 - y0, 0.02, glass, (x0 + x1) / 2, (y0 + y1) / 2, pz);
    box(x1 - x0, 0.04, 0.12, mats.steel, (x0 + x1) / 2, y0, pz);
  };
  solid(-W / 2, -5.0, 0, H);
  solid(-5.0, -1.6, 0, 0.9);
  pane(-5.0, -1.6, 0.9, 2.2);
  solid(-5.0, -1.6, 2.2, H);
  solid(-1.6, -1.3, 0, H);
  solid(-1.3, -0.3, 2.3, H); // the workshop's door
  solid(-0.3, 1.2, 0, H);
  solid(1.2, 2.0, 2.3, H); // the lab's door
  solid(2.0, 2.2, 0, H);
  solid(2.2, 3.4, 0, 0.9);
  pane(2.2, 3.4, 0.9, 2.2);
  solid(2.2, 3.4, 2.2, H);
  solid(3.4, W / 2, 0, H);
  box(W - 0.2, 0.12, 0.02, mats.team, 0, 2.6, pz + 0.06);
  signAt("COMPOSITES", 1.4, 0.22, -3.3, 2.42, pz + 0.07, 0);
  signAt("OIL ANALYSIS LAB", 1.6, 0.22, 2.3, 2.42, pz + 0.07, 0);
  // the wall between the two rooms
  box(0.1, H, hallFar - zB, mats.white, 0.25, H / 2, (hallFar + zB) / 2);
  // each room's own ceiling light (area lights where the garage has them), and its floor
  const roomFloor = (x0: number, x1: number, c: number) => {
    const f = plane(x1 - x0, hallFar - zB, keep(new THREE.MeshStandardMaterial({ color: c, roughness: 0.3 })), (x0 + x1) / 2, 0.004, (hallFar + zB) / 2);
    f.rotation.x = -Math.PI / 2;
  };
  roomFloor(-W / 2, 0.2, 0xb9bec6);
  roomFloor(0.3, W / 2, 0xd9dde2);
  for (const [x, w] of [[-2.9, 2.6], [1.9, 1.6]] as const) {
    const lp = plane(w, 0.6, mats.light, x, H - 0.01, (hallFar + zB) / 2);
    lp.rotation.x = Math.PI / 2;
    if (o.areaLights) {
      const l = new THREE.RectAreaLight(0xffffff, 3.6, w, 0.6);
      l.position.set(x, H - 0.02, (hallFar + zB) / 2);
      l.lookAt(x, 0, (hallFar + zB) / 2);
      o.group.add(l);
    }
  }

  // ── The composite workshop ──
  // the curing oven against the far wall: steel box, door with its window, control panel (a live screen), beacon
  const ovX = -4.7, ovZ = zB + 0.75;
  box(1.7, 1.9, 1.2, metal, ovX, 0.95, ovZ);
  box(1.5, 1.6, 0.04, keep(new THREE.MeshStandardMaterial({ color: 0x9aa1ab, roughness: 0.3, metalness: 0.9 })), ovX, 1.0, ovZ + 0.62);
  box(0.5, 0.3, 0.02, glass, ovX, 1.35, ovZ + 0.645);
  box(0.05, 0.5, 0.06, mats.handle, ovX + 0.6, 1.0, ovZ + 0.67);
  box(0.36, 0.5, 0.12, mats.dark, ovX + 1.08, 1.3, ovZ + 0.1);
  const cure = o.screen("cure", "Oven · cure cycle", "Composite technician");
  const cs = plane(0.3, 0.19, keep(new THREE.MeshBasicMaterial({ map: cure, toneMapped: false })), ovX + 1.08, 1.42, ovZ + 0.161);
  void cs;
  const beacon = cyl(0.06, 0.1, keep(new THREE.MeshBasicMaterial({ color: 0xffa020, toneMapped: false })), ovX + 0.6, 1.95, ovZ);
  signAt("OVEN · HOT", 0.6, 0.12, ovX, 1.86, ovZ + 0.645, 0, false);
  // the pre-preg freezer: a white chest, its display
  box(1.1, 0.85, 0.65, whiteGoods, -2.6, 0.43, zB + 0.4);
  box(0.16, 0.06, 0.01, keep(new THREE.MeshBasicMaterial({ color: 0x29d8ff, toneMapped: false })), -2.25, 0.7, zB + 0.73);
  signAt("PRE-PREG · −18 °C", 0.6, 0.1, -2.7, 0.7, zB + 0.73, 0, false);
  // racks of cloth on the wall: carbon rolls and a yellow release film
  for (let k = 0; k < 4; k++) {
    const r = add(new THREE.CylinderGeometry(0.09, 0.09, 1.3, 16), k === 3 ? keep(new THREE.MeshStandardMaterial({ color: 0xe8c23a, roughness: 0.5 })) : carbon, -W / 2 + 0.2, 1.0 + k * 0.32, zB + 2.2);
    r.rotation.x = Math.PI / 2;
  }
  box(0.06, 1.4, 0.06, mats.steel, -W / 2 + 0.06, 1.5, zB + 1.5);
  box(0.06, 1.4, 0.06, mats.steel, -W / 2 + 0.06, 1.5, zB + 2.9);
  // the cutting table: a white top, the green cutting mat (its grid), a sheet of carbon cloth, a template, shears
  box(2.4, 0.06, 1.2, mats.white, -3.2, 0.9, hallFar - 1.25);
  for (const [x, z] of [[-4.3, -0.55], [-2.1, -0.55], [-4.3, 0.55], [-2.1, 0.55]]) box(0.06, 0.88, 0.06, mats.steel, x, 0.44, hallFar - 1.25 + z);
  if (typeof document !== "undefined") {
    const c = document.createElement("canvas");
    c.width = 512;
    c.height = 256;
    const g = c.getContext("2d")!;
    g.fillStyle = "#1e6b45";
    g.fillRect(0, 0, 512, 256);
    g.strokeStyle = "rgba(255,255,255,.35)";
    for (let i = 0; i < 512; i += 16) {
      g.beginPath();
      g.moveTo(i, 0);
      g.lineTo(i, 256);
      g.stroke();
    }
    for (let j = 0; j < 256; j += 16) {
      g.beginPath();
      g.moveTo(0, j);
      g.lineTo(512, j);
      g.stroke();
    }
    const t = keep(new THREE.CanvasTexture(c));
    t.colorSpace = THREE.SRGBColorSpace;
    const mat = plane(2.2, 1.05, keep(new THREE.MeshStandardMaterial({ map: t, roughness: 0.8 })), -3.2, 0.935, hallFar - 1.25);
    mat.rotation.x = -Math.PI / 2;
    // carbon cloth: a woven dark sheet with a sheen
    const w = document.createElement("canvas");
    w.width = w.height = 64;
    const wg = w.getContext("2d")!;
    for (let y = 0; y < 64; y += 8) for (let x = 0; x < 64; x += 8) {
      wg.fillStyle = ((x + y) / 8) % 2 ? "#202227" : "#121316";
      wg.fillRect(x, y, 8, 8);
    }
    const wt = keep(new THREE.CanvasTexture(w));
    wt.wrapS = wt.wrapT = THREE.RepeatWrapping;
    wt.repeat.set(12, 8);
    wt.colorSpace = THREE.SRGBColorSpace;
    const cloth = plane(1.2, 0.8, keep(new THREE.MeshStandardMaterial({ map: wt, roughness: 0.35, metalness: 0.2 })), -3.6, 0.94, hallFar - 1.2);
    cloth.rotation.x = -Math.PI / 2;
    cloth.rotation.z = 0.15;
  }
  const tpl = plane(0.5, 0.3, keep(new THREE.MeshStandardMaterial({ color: 0xf3f3f0, roughness: 0.7 })), -2.6, 0.942, hallFar - 1.35);
  tpl.rotation.x = -Math.PI / 2;
  box(0.22, 0.015, 0.05, mats.red ?? mats.dark, -2.35, 0.945, hallFar - 0.95);
  // the repair bench: an endplate in its fixture under a vacuum bag, the hose to the pump, the pump's gauge
  const bx = -1.9, bz = zB + 1.0;
  box(1.6, 0.9, 0.8, mats.white, bx, 0.45, bz);
  box(1.62, 0.04, 0.82, keep(new THREE.MeshStandardMaterial({ color: 0x5b4a3a, roughness: 0.7 })), bx, 0.92, bz);
  box(0.9, 0.06, 0.3, mats.steel, bx - 0.1, 0.97, bz);
  const plate = box(0.75, 0.32, 0.02, carbon, bx - 0.1, 1.15, bz);
  plate.rotation.x = -0.25;
  const bag = box(0.86, 0.42, 0.08, keep(new THREE.MeshStandardMaterial({ color: 0xd8e6f0, roughness: 0.05, transparent: true, opacity: 0.28, depthWrite: false })), bx - 0.1, 1.15, bz);
  bag.rotation.x = -0.25;
  box(0.3, 0.26, 0.24, mats.dark, bx + 0.6, 0.18, bz + 0.6);
  const gauge = cyl(0.05, 0.02, mats.white, bx + 0.6, 0.38, bz + 0.6, 16);
  gauge.rotation.x = Math.PI / 2;
  const needle = box(0.004, 0.04, 0.004, mats.red ?? mats.dark, bx + 0.6, 0.39, bz + 0.612);
  const vac = new THREE.Mesh(
    keep(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(bx + 0.6, 0.3, bz + 0.48), new THREE.Vector3(bx + 0.55, 0.6, bz + 0.3), new THREE.Vector3(bx + 0.3, 1.0, bz + 0.05), new THREE.Vector3(bx + 0.2, 1.18, bz)]), 20, 0.012, 6, false)),
    keep(new THREE.MeshStandardMaterial({ color: 0xe8edf2, roughness: 0.2, transparent: true, opacity: 0.7 }))
  );
  o.group.add(vac);
  // the dust extraction arm over the bench
  const arm = new THREE.Mesh(
    keep(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(bx - 0.8, H, bz - 0.3), new THREE.Vector3(bx - 0.6, 2.1, bz - 0.2), new THREE.Vector3(bx - 0.2, 1.7, bz), new THREE.Vector3(bx - 0.1, 1.45, bz + 0.05)]), 24, 0.06, 10, false)),
    keep(new THREE.MeshStandardMaterial({ color: 0xf2c018, roughness: 0.5 }))
  );
  o.group.add(arm);
  cyl(0.1, 0.12, mats.dark, bx - 0.1, 1.4, bz + 0.05, 14);
  // a board of tools on the wall between the rooms (outlined, as a shadow board), respirators on hooks
  const board = box(0.04, 1.0, 1.6, mats.white, 0.18, 1.55, zB + 1.3);
  void board;
  for (let k = 0; k < 9; k++) box(0.012, 0.1 + (k % 3) * 0.08, 0.05 + (k % 2) * 0.04, mats.dark, 0.15, 1.3 + Math.floor(k / 3) * 0.3, zB + 0.75 + (k % 3) * 0.45);
  for (let k = 0; k < 3; k++) {
    const m = add(new THREE.SphereGeometry(0.07, 12, 8, 0, Math.PI), keep(new THREE.MeshStandardMaterial({ color: 0x3f4752, roughness: 0.6 })), 0.14, 1.0, zB + 2.3 + k * 0.22);
    m.rotation.y = -Math.PI / 2;
  }

  // ── The oil-analysis lab ──
  const lz = zB + 0.45;
  box(3.0, 0.9, 0.7, whiteGoods, 1.95, 0.45, lz);
  box(3.02, 0.04, 0.72, keep(new THREE.MeshStandardMaterial({ color: 0x202328, roughness: 0.25 })), 1.95, 0.92, lz);
  // the spectrometer: an instrument with its sample stage and a screen
  box(0.6, 0.45, 0.5, keep(new THREE.MeshStandardMaterial({ color: 0xe9ecef, roughness: 0.35 })), 1.0, 1.17, lz);
  box(0.12, 0.08, 0.12, metal, 1.0, 1.43, lz + 0.05);
  const oilTex = o.screen("oil", "Oil analysis · spectrometer", "Lab technician");
  box(0.56, 0.36, 0.05, mats.dark, 1.6, 1.32, lz - 0.12);
  plane(0.52, 0.32, keep(new THREE.MeshBasicMaterial({ map: oilTex, toneMapped: false })), 1.6, 1.32, lz - 0.094);
  // racks of sample bottles, amber with white caps
  const amber = keep(new THREE.MeshStandardMaterial({ color: 0x8a4b12, roughness: 0.15, transparent: true, opacity: 0.85 }));
  const cap = keep(new THREE.MeshStandardMaterial({ color: 0xf1f1f1, roughness: 0.5 }));
  for (let r = 0; r < 2; r++)
    for (let c = 0; c < 8; c++) {
      cyl(0.018, 0.07, amber, 2.0 + c * 0.05, 0.98, lz - 0.15 + r * 0.06, 10);
      cyl(0.019, 0.015, cap, 2.0 + c * 0.05, 1.022, lz - 0.15 + r * 0.06, 10);
    }
  // a microscope, a centrifuge
  box(0.14, 0.04, 0.18, mats.dark, 2.75, 0.96, lz);
  const scope = cyl(0.025, 0.28, mats.dark, 2.75, 1.12, lz - 0.02, 12);
  scope.rotation.x = 0.35;
  cyl(0.14, 0.16, whiteGoods, 3.2, 1.02, lz, 20);
  // the fume cupboard on the side wall, its glass sash
  box(0.8, 2.2, 1.1, whiteGoods, W / 2 - 0.45, 1.1, zB + 2.2);
  box(0.02, 0.7, 0.9, glass, W / 2 - 0.86, 1.3, zB + 2.2);
  box(0.6, 0.05, 0.9, mats.dark, W / 2 - 0.5, 0.92, zB + 2.2);
  // the lab fridge, glass-fronted, samples in it
  box(0.6, 0.85, 0.6, whiteGoods, 3.6, 0.43, zB + 1.5);
  box(0.02, 0.6, 0.5, glass, 3.29, 0.48, zB + 1.5);
  for (let k = 0; k < 6; k++) cyl(0.018, 0.07, amber, 3.4, 0.3 + Math.floor(k / 3) * 0.25, zB + 1.35 + (k % 3) * 0.1, 8);

  return {
    update(t) {
      // the oven's beacon turns while it cures; the vacuum gauge's needle trembles at full vacuum
      beacon.visible = Math.sin(t * 6) > -0.2;
      needle.rotation.z = -0.9 + Math.sin(t * 13) * 0.02;
    },
  };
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
