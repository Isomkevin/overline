/**
 * What a modern Formula garage hangs over and around its car, after how teams build theirs (the garage is built to the
 * same plan every weekend; see docs/garage-reference.md):
 *
 * - the overhead gantry: a modular truss over the car carrying the light bars, the coiled air lines that drop to the
 *   wheel guns, the extraction duct, the power panels, the driver's monitor hung in front of the cockpit, and the
 *   umbilical, the thick cable that plugs the car into the engineers' data;
 * - cooling fans on stands at the sidepods while the car sits in the garage;
 * - the back partition with its opening into the back of the garage (spares on shelves: wings, a floor, bodywork,
 *   under its own lights), and beside it the rack of headsets, each under a name;
 * - partner boards on the movable wall panels (invented partners: no real brand);
 *
 * Built in code from boxes, tubes and canvases. `lite` (the race's pit-lane bay) keeps the structure and drops the
 * lights, the fans and what plugs into a car that is out on track.
 */
import * as THREE from "three";
import type { ScreenKind } from "./garage-screens";
import { buildGarageBack, buildViewingArea } from "./garage-back";

export interface GarageRigMats {
  dark: THREE.Material;
  steel: THREE.Material;
  white: THREE.Material;
  team: THREE.Material;
  light: THREE.Material;
  rubber: THREE.Material;
  handle: THREE.Material;
}

export interface GarageRigOptions {
  group: THREE.Group;
  W: number;
  D: number;
  H: number;
  carSpot: THREE.Vector3;
  mats: GarageRigMats;
  keep: <T extends { dispose(): void }>(x: T) => T;
  lite: boolean;
  /** The car is in the garage (the umbilical, the extraction and the fans go to it) */
  carIn: boolean;
  /** Area lights on the gantry's bars (off on a weak device and in the race) */
  areaLights: boolean;
  accent: string;
  /** A screen's canvas, as the garage draws its own */
  screen: (kind: ScreenKind, title: string, owner: string) => THREE.CanvasTexture;
  /** The guests' viewing area's centre x on the back wall (under the big screen) */
  viewingX: number;
  /** The opening in the back wall into the back of the garage (its centre x, width, height) */
  doorway: { x: number; w: number; h: number };
}

export interface GarageRig {
  /** The driver's monitor, to draw on */
  readonly driverScreen: THREE.CanvasTexture | null;
  /** Where each air line's coupling hangs (the room's frame), front left, front right, rear left, rear right */
  readonly airDrops: THREE.Vector3[];
  /** The viewing area's floor (x0, x1, z0, z1), for the walking camera */
  readonly viewing: { x0: number; x1: number; z0: number; z1: number } | null;
  update(timeS: number): void;
}

/** Invented partners for the wall panels */
const PARTNERS = ["NIMBRA DATA", "HALVEN ENERGY", "ARKLITE", "VORTA TIMING", "CINDERLINE", "OKAPI CLOUD"];

function partnerBoard(name: string, accent: string, dark: boolean): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 160;
  const g = c.getContext("2d")!;
  g.fillStyle = dark ? "#16181d" : "#f2f3f5";
  g.fillRect(0, 0, 512, 160);
  g.fillStyle = accent;
  g.fillRect(0, 148, 512, 12);
  g.fillStyle = dark ? "#f2f3f5" : "#16181d";
  g.font = "italic 900 64px Inter, Arial, sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  // a mark: a slanted bar before the name
  g.save();
  g.translate(60, 76);
  g.transform(1, 0, -0.35, 1, 0, 0);
  g.fillStyle = accent;
  g.fillRect(-14, -30, 22, 60);
  g.restore();
  g.fillText(name, 280, 78, 400);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** A headset rack's label strip: names over the hooks */
function headsetLabels(names: string[]): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 64;
  const g = c.getContext("2d")!;
  g.fillStyle = "#101216";
  g.fillRect(0, 0, 1024, 64);
  g.fillStyle = "#e9ebee";
  g.font = "700 26px Inter, Arial, sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  const step = 1024 / names.length;
  names.forEach((n, i) => g.fillText(n, step * (i + 0.5), 33, step - 8));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function buildGarageRig(o: GarageRigOptions): GarageRig {
  const { group, W, D, H, carSpot, mats, keep, lite } = o;
  const shadows = !lite;
  const add = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = group) => {
    const mesh = new THREE.Mesh(keep(g), m);
    mesh.position.set(x, y, z);
    mesh.castShadow = shadows;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };
  const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number, parent?: THREE.Object3D) => add(new THREE.BoxGeometry(w, h, d), m, x, y, z, parent);
  const tube = (pts: THREE.Vector3[], r: number, m: THREE.Material, segs = 48, radial = 8) => {
    const mesh = add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), segs, r, radial, false), m, 0, 0, 0);
    mesh.castShadow = false;
    return mesh;
  };
  const truss = keep(new THREE.MeshStandardMaterial({ color: 0x2a2d33, roughness: 0.55, metalness: 0.6 }));
  const cable = keep(new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 0.6 }));
  const air = keep(new THREE.MeshStandardMaterial({ color: 0x1b4f9c, roughness: 0.45 }));
  const duct = keep(new THREE.MeshStandardMaterial({ color: 0xa9afb8, roughness: 0.35, metalness: 0.85 }));

  // ── The gantry: two box-truss rails down the car, cross members, drops to the ceiling ──
  const gy = H - 1.3;
  const z0 = carSpot.z - 3.1, z1 = carSpot.z + 3.6;
  const len = z1 - z0, zc = (z0 + z1) / 2;
  for (const sx of [-1, 1]) {
    const x = sx * 1.05;
    // the rail: top and bottom chords, the lacing between them
    box(0.06, 0.06, len, truss, x, gy + 0.14, zc);
    box(0.06, 0.06, len, truss, x, gy - 0.14, zc);
    const n = Math.round(len / 0.4);
    for (let k = 0; k < n; k++) {
      const lace = box(0.025, 0.4, 0.025, truss, x, gy, z0 + (k + 0.5) * (len / n));
      lace.rotation.x = k % 2 ? 0.78 : -0.78;
    }
    // drops to the ceiling
    for (const z of [z0 + 0.3, z1 - 0.3]) box(0.04, H - gy - 0.14, 0.04, truss, x, (H + gy + 0.14) / 2, z);
    // the light bar under the rail
    box(0.16, 0.05, len - 0.4, mats.dark, x, gy - 0.2, zc);
    const bar = new THREE.Mesh(keep(new THREE.PlaneGeometry(0.11, len - 0.5)), mats.light);
    bar.rotation.x = Math.PI / 2;
    bar.position.set(x, gy - 0.226, zc);
    group.add(bar);
    if (o.areaLights && !lite) {
      const l = new THREE.RectAreaLight(0xfffaf2, 2.4, 0.3, len - 0.5);
      l.position.set(x, gy - 0.24, zc);
      l.lookAt(x, 0, zc);
      group.add(l);
    }
    // power panels on the rail, a red emergency stop on one
    for (const z of [carSpot.z - 1.4, carSpot.z + 1.9]) {
      box(0.18, 0.26, 0.3, mats.white, x - sx * 0.12, gy - 0.02, z);
      box(0.02, 0.05, 0.05, keep(new THREE.MeshStandardMaterial({ color: sx > 0 ? 0xd8262a : 0xf2c018, roughness: 0.4 })), x - sx * 0.22, gy + 0.05, z);
    }
  }
  // cross members
  for (let k = 0; k <= 4; k++) box(2.1, 0.06, 0.06, truss, 0, gy + 0.14, z0 + 0.3 + k * ((len - 0.6) / 4));

  // ── The air lines: coiled hoses dropping from the gantry by each wheel, a coupling at the end ──
  const wheels = [
    [-1.05, carSpot.z + 1.75],
    [1.05, carSpot.z + 1.75],
    [-1.05, carSpot.z - 1.35],
    [1.05, carSpot.z - 1.35],
  ];
  const airDrops: THREE.Vector3[] = [];
  for (const [wx, wz] of wheels) {
    const pts: THREE.Vector3[] = [];
    const top = gy - 0.2, bottom = 2.0 + (wz > carSpot.z ? 0.15 : 0);
    const turns = 9;
    for (let i = 0; i <= turns * 12; i++) {
      const t = i / (turns * 12);
      const a = t * turns * Math.PI * 2;
      const rr = 0.085 * (1 - 0.15 * t);
      pts.push(new THREE.Vector3(wx + Math.cos(a) * rr, top - t * (top - bottom), wz + Math.sin(a) * rr));
    }
    tube(pts, 0.011, air, turns * 24, 6);
    box(0.03, 0.12, 0.03, mats.handle, wx, bottom - 0.06, wz);
    airDrops.push(new THREE.Vector3(wx, bottom - 0.12, wz));
  }

  let fans: THREE.Object3D[] = [];
  let linkLed: THREE.Mesh | null = null;
  let backRooms: { update(t: number): void } | null = null;
  let driverScreen: THREE.CanvasTexture | null = null;
  if (o.carIn && !lite) {
    // ── The umbilical: from the gantry down into the car's left sidepod, a team-colour plug ──
    const ux = 1.05, uz = carSpot.z + 0.15;
    tube(
      [new THREE.Vector3(ux - 0.05, gy - 0.1, uz + 0.5), new THREE.Vector3(ux + 0.1, gy - 0.9, uz + 0.4), new THREE.Vector3(ux + 0.25, 1.6, uz + 0.1), new THREE.Vector3(ux + 0.05, 0.95, uz - 0.1), new THREE.Vector3(0.62, 0.72, uz - 0.15)],
      0.028,
      cable
    );
    box(0.1, 0.08, 0.08, mats.team, 0.6, 0.72, uz - 0.15);
    // the plug's link light: green, flickering with the data
    linkLed = new THREE.Mesh(keep(new THREE.SphereGeometry(0.012, 8, 6)), keep(new THREE.MeshBasicMaterial({ color: 0x5cff7a, toneMapped: false })));
    linkLed.position.set(0.6, 0.77, uz - 0.11);
    group.add(linkLed);
    // ── The extraction duct: ribbed, from the gantry down behind the gearbox ──
    const dz = carSpot.z - 2.55;
    const ductPts = [new THREE.Vector3(0, gy - 0.05, dz + 0.4), new THREE.Vector3(0.05, gy - 1.0, dz + 0.1), new THREE.Vector3(0, 1.1, dz - 0.15), new THREE.Vector3(0, 0.62, dz + 0.05)];
    const ductMesh = tube(ductPts, 0.062, duct, 64, 14);
    // ribs: a slight ripple along the duct's length
    const pos = ductMesh.geometry.getAttribute("position");
    const curve = new THREE.CatmullRomCurve3(ductPts);
    const tmp = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      const seg = Math.floor(i / 15);
      const t = seg / 64;
      curve.getPointAt(Math.min(1, t), tmp);
      const v = new THREE.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i)).sub(tmp);
      const k = 1 + 0.08 * Math.sin(t * 64 * Math.PI);
      pos.setXYZ(i, tmp.x + v.x * k, tmp.y + v.y * k, tmp.z + v.z * k);
    }
    ductMesh.geometry.computeVertexNormals();
    box(0.24, 0.1, 0.24, mats.dark, 0, 0.6, dz + 0.05);
    // ── The driver's monitor: hung from the gantry in front of the cockpit, facing the driver ──
    driverScreen = o.screen("driver", "Driver's monitor", "Driver");
    const mz = carSpot.z + 2.05, my = 1.95;
    box(0.035, gy - 0.14 - my - 0.2, 0.035, truss, 0, (gy - 0.14 + my + 0.2) / 2, mz);
    box(0.54, 0.34, 0.05, mats.dark, 0, my, mz);
    const scr = new THREE.Mesh(keep(new THREE.PlaneGeometry(0.49, 0.29)), keep(new THREE.MeshBasicMaterial({ map: driverScreen, toneMapped: false })));
    scr.position.set(0, my, mz - 0.027);
    scr.rotation.y = Math.PI;
    group.add(scr);
    // ── Cooling fans on stands at the sidepods ──
    fans = [-1, 1].map((sx) => {
      const g = new THREE.Group();
      g.position.set(sx * 1.55, 0, carSpot.z - 0.05);
      g.rotation.y = sx > 0 ? -Math.PI / 2 : Math.PI / 2;
      group.add(g);
      box(0.06, 0.55, 0.06, mats.steel, 0, 0.28, 0, g);
      box(0.5, 0.03, 0.08, mats.steel, 0, 0.02, 0, g);
      box(0.08, 0.03, 0.5, mats.steel, 0, 0.02, 0, g);
      const housing = add(new THREE.CylinderGeometry(0.27, 0.27, 0.22, 28, 1, true), keep(new THREE.MeshStandardMaterial({ color: 0x23262c, roughness: 0.5, side: THREE.DoubleSide })), 0, 0.72, 0, g);
      housing.rotation.x = Math.PI / 2;
      const grille = add(new THREE.RingGeometry(0.05, 0.26, 28, 3), keep(new THREE.MeshStandardMaterial({ color: 0x9aa0a8, roughness: 0.4, metalness: 0.8, wireframe: true })), 0, 0.72, 0.112, g);
      void grille;
      const blades = new THREE.Group();
      blades.position.set(0, 0.72, 0.03);
      g.add(blades);
      for (let k = 0; k < 5; k++) {
        const b = box(0.06, 0.22, 0.012, mats.dark, 0, 0.12, 0, blades);
        b.rotation.y = 0.5;
        const holder = new THREE.Group();
        holder.rotation.z = (k / 5) * Math.PI * 2;
        holder.add(b);
        blades.add(holder);
      }
      box(0.09, 0.09, 0.05, mats.team, 0, 0.72, 0.02, g);
      return blades;
    });
  }

  // ── The back partition: an opening into the back of the garage, spares on shelves under their own light ──
  const { x: doorX, w: dw, h: dh } = o.doorway;
  const back = -D / 2;
  // the jambs and head, white, standing proud of the wall
  box(0.1, dh, 0.16, mats.white, doorX - dw / 2 - 0.05, dh / 2, back + 0.08);
  box(0.1, dh, 0.16, mats.white, doorX + dw / 2 + 0.05, dh / 2, back + 0.08);
  box(dw + 0.2, 0.12, 0.16, mats.white, doorX, dh + 0.06, back + 0.08);
  if (!lite) {
    // the back of the garage through the opening: a corridor, the engine room, the data room, the kitchen, the spares
    backRooms = buildGarageBack({ group, W, D, keep, mats, doorway: o.doorway, areaLights: o.areaLights, screen: o.screen, accent: o.accent });
  } else {
    // the opening: a short corridor beyond (the garage leaves the back wall open here: `doorway`)
    const roomD = 2.4;
    const inside = keep(new THREE.MeshStandardMaterial({ color: 0xd9dce1, roughness: 0.7, side: THREE.BackSide }));
    const corridor = add(new THREE.BoxGeometry(dw, dh, roomD), inside, doorX, dh / 2, back - roomD / 2 - 0.01);
    corridor.castShadow = false;
    // its open end: no face toward the garage (the box's +Z face taken out)
    const g = corridor.geometry as THREE.BufferGeometry;
    const idx = g.getIndex()!;
    const keepIdx: number[] = [];
    const ng = g.getAttribute("normal");
    for (let i = 0; i < idx.count; i += 3) if (ng.getZ(idx.getX(i)) < 0.5) keepIdx.push(idx.getX(i), idx.getX(i + 1), idx.getX(i + 2));
    g.setIndex(keepIdx);
    // shelves of spares inside: wings, a floor's edge, bodywork shapes in carbon
    const carbon = keep(new THREE.MeshStandardMaterial({ color: 0x1c1d20, roughness: 0.35, metalness: 0.3 }));
    for (let k = 0; k < 3; k++) {
      const y = 0.45 + k * 0.62;
      box(0.5, 0.03, roomD - 0.4, mats.steel, doorX - dw / 2 + 0.27, y, back - roomD / 2);
      for (let j = 0; j < 3; j++) box(0.42, 0.06 + (k === 1 ? 0.18 : 0), 0.5, carbon, doorX - dw / 2 + 0.27, y + 0.06 + (k === 1 ? 0.09 : 0), back - 0.55 - j * 0.6);
    }
    // a spare front wing standing on its end
    box(0.05, 0.9, 1.4, carbon, doorX + dw / 2 - 0.15, 0.5, back - roomD + 0.9);
    const inLight = new THREE.Mesh(keep(new THREE.PlaneGeometry(dw * 0.6, roomD * 0.7)), mats.light);
    inLight.rotation.x = Math.PI / 2;
    inLight.position.set(doorX, dh - 0.01, back - roomD / 2);
    group.add(inLight);
  }
  // ── The headset rack beside the opening: a row of headsets on hooks, each under a name ──
  const rackX = doorX + (doorX > 0 ? -(dw / 2 + 1.3) : dw / 2 + 1.3);
  const names = ["DRIVER", "RACE ENG", "PERF ENG", "CHIEF MECH", "NO.1 MECH", "FRONT", "REAR", "TYRES", "DATA", "GUEST"];
  box(2.1, 0.07, 0.03, mats.dark, rackX, 1.92, back + 0.03);
  const label = new THREE.Mesh(keep(new THREE.PlaneGeometry(2.0, 0.06)), keep(new THREE.MeshBasicMaterial({ map: keep(headsetLabels(names)), toneMapped: false })));
  label.position.set(rackX, 1.92, back + 0.047);
  group.add(label);
  const cupGeo = keep(new THREE.CylinderGeometry(0.042, 0.042, 0.03, 16));
  const bandGeo = keep(new THREE.TorusGeometry(0.07, 0.008, 6, 18, Math.PI));
  for (let i = 0; i < names.length; i++) {
    const x = rackX - 0.9 + i * 0.2;
    box(0.012, 0.012, 0.05, mats.handle, x, 1.8, back + 0.04);
    const hs = new THREE.Group();
    hs.position.set(x, 1.73, back + 0.07);
    group.add(hs);
    const band = new THREE.Mesh(bandGeo, mats.dark);
    hs.add(band);
    for (const sx of [-1, 1]) {
      const cup = new THREE.Mesh(cupGeo, i === 0 ? mats.team : mats.dark);
      cup.rotation.z = Math.PI / 2;
      cup.position.set(sx * 0.07, -0.02, 0);
      hs.add(cup);
    }
  }

  // ── The guests' viewing area at the rear, on the centreline under the big screen ──
  const viewing = !lite ? buildViewingArea({ group, D, x: o.viewingX, keep, mats, screen: o.screen, accent: o.accent }) : null;

  // ── Partner boards on the side walls' panels, above the band ──
  if (typeof document !== "undefined") {
    let p = 0;
    for (const sx of [-1, 1]) {
      for (const z of [-D / 2 + 3.2, -D / 2 + 7.4]) {
        const tex = keep(partnerBoard(PARTNERS[p++ % PARTNERS.length], o.accent, p % 2 === 0));
        const board = new THREE.Mesh(keep(new THREE.PlaneGeometry(2.6, 0.81)), keep(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5 })));
        board.position.set(sx * (W / 2 - 0.02), 3.05, z);
        board.rotation.y = -sx * (Math.PI / 2);
        group.add(board);
      }
    }
  }

  return {
    driverScreen,
    airDrops,
    viewing,
    update(timeS) {
      for (const f of fans) f.rotation.z = timeS * 28;
      if (linkLed) linkLed.visible = Math.sin(timeS * 23) + Math.sin(timeS * 7.3) > -0.6;
      backRooms?.update(timeS);
    },
  };
}
