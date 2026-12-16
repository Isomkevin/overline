/**
 * The pit crew's people and kit, home-made and licence-clean: a jointed figure in a team race suit (pelvis, torso,
 * neck, helmet with visor, upper arms, forearms, gloves, thighs, shins, boots, a belt and collar), and the kit they
 * work with (wheel guns, tyres on rims with the compound's band, front and rear jacks, the release light).
 *
 * Every figure is posed by forward kinematics from a handful of joint angles (`Pose`), so a role's work is a set of
 * poses its animation eases between; nothing is canned. Each part is one instanced mesh for every figure of every crew:
 * a whole pit lane of crews is a couple of dozen draws.
 *
 * Proportions are an adult's of 1.78 m: hips at 0.95 m, shoulders at 1.47 m, the helmet's top at 1.86 m.
 *
 * Frames: a figure stands at its root, +Y up, facing +Z; its left is +X. Limbs hang down their own -Y from their joint.
 */
import * as THREE from "three";
import { mergeGeometries, mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

// ── Proportions (m) ──
export const HIP_H = 0.95;
const HIP_X = 0.095;
const THIGH = 0.44;
const SHIN = 0.43;
const FOOT_H = 0.08;
const TORSO = 0.5;
const SHOULDER_X = 0.2;
const SHOULDER_Y = 0.44;
const UPPER_ARM = 0.29;
const FOREARM = 0.26;
const NECK_Y = 0.53;

/** The joint angles a figure is posed by (rad; m for the hips' height) */
export interface Pose {
  /** Hips above the ground */
  hipH: number;
  /** The torso's lean forward from upright */
  lean: number;
  /** The torso's turn about its own up axis (+ to its left) */
  twist: number;
  /** The head's nod forward */
  nod: number;
  /** The head's turn on the neck (+ to its left, as `twist`): where it looks, past the torso */
  look: number;
  /** Each shoulder: forward raise, out-to-the-side raise; each elbow's bend */
  lArm: number;
  lOut: number;
  lElbow: number;
  rArm: number;
  rOut: number;
  rElbow: number;
  /** Each hip's forward raise of the thigh, each knee's bend */
  lHip: number;
  lKnee: number;
  rHip: number;
  rKnee: number;
}

export const STAND: Pose = { hipH: HIP_H, lean: 0.04, twist: 0, nod: 0.05, look: 0, lArm: 0.08, lOut: 0.12, lElbow: 0.2, rArm: 0.08, rOut: 0.12, rElbow: 0.2, lHip: 0, lKnee: 0, rHip: 0, rKnee: 0 };

const POSE_KEYS = Object.keys(STAND) as (keyof Pose)[];

/** `a` eased toward `b` at `rate` per second (a critically damped look without the state) */
export function easePose(a: Pose, b: Pose, dt: number, rate = 9): void {
  const k = 1 - Math.exp(-rate * dt);
  for (const key of POSE_KEYS) a[key] += (b[key] - a[key]) * k;
}

/**
 * `a` driven toward `b` by a spring with its own velocity `vel`: a touch underdamped (`zeta` < 1), so a move starts
 * with weight, overshoots a little and settles, as a body does, where `easePose` only slides. `omega`: how brisk (rad/s)
 */
export function springPose(a: Pose, vel: Pose, b: Pose, dt: number, omega = 14, zeta = 0.72): void {
  // sub-steps keep it stable at a long frame
  const steps = Math.max(1, Math.ceil(dt / (1 / 120)));
  const h = Math.min(dt, 0.25) / steps;
  for (let i = 0; i < steps; i++) {
    for (const key of POSE_KEYS) {
      const acc = omega * omega * (b[key] - a[key]) - 2 * zeta * omega * vel[key];
      vel[key] += acc * h;
      a[key] += vel[key] * h;
    }
  }
}

/** A pose of zeros: a spring's velocity at rest */
export const stillPose = (): Pose => Object.fromEntries(POSE_KEYS.map((k) => [k, 0])) as unknown as Pose;

const _att = new THREE.Vector3();
/**
 * Where a person in a room looks (a head turn for `Pose.look`): at the camera when it comes within `nearM` and is in
 * front of them (someone walking up is noticed), else a glance aside now and then, held, and back to the work
 */
export function attention(person: THREE.Object3D, cam: THREE.Vector3, timeS: number, phase: number, nearM: number): number {
  person.getWorldPosition(_att);
  const dx = cam.x - _att.x, dz = cam.z - _att.z;
  if (dx * dx + dz * dz < nearM * nearM) {
    let d = Math.atan2(dx, dz) - person.rotation.y;
    d = ((d + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
    if (Math.abs(d) < 2.0) return Math.max(-1.0, Math.min(1.0, d * 0.8));
  }
  const g = Math.sin(timeS * 0.21 + phase * 3);
  return g > 0.8 ? (g - 0.8) * 3.5 * Math.sign(Math.sin(timeS * 0.05 + phase)) : 0;
}

export function copyPose(p: Pose): Pose {
  return { ...p };
}

/** A pose `t` (0..1) of the way from `a` to `b` */
export function mixPose(a: Pose, b: Pose, t: number, out: Pose = { ...a }): Pose {
  for (const key of POSE_KEYS) out[key] = a[key] + (b[key] - a[key]) * t;
  return out;
}

// ── Geometry ──

/** A limb along -Y from its joint, tapering from `r0` to `r1` over `len`, its ends rounded */
function limbGeometry(r0: number, r1: number, len: number, flatten = 1): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  const steps = 7;
  pts.push(new THREE.Vector2(0, 0.02 + r0 * 0.15));
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * (Math.PI / 2);
    pts.push(new THREE.Vector2(Math.sin(a) * r0, Math.cos(a) * r0 * 0.6));
  }
  // a muscle's swell a third of the way down
  pts.push(new THREE.Vector2(r0 * 1.04, -len * 0.3));
  pts.push(new THREE.Vector2(r1 * 1.02, -len * 0.78));
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * (Math.PI / 2);
    pts.push(new THREE.Vector2(Math.cos(a) * r1, -len - Math.sin(a) * r1 * 0.6));
  }
  const g = new THREE.LatheGeometry(pts, 14);
  g.scale(1, 1, flatten);
  return g;
}

function torsoGeometry(): THREE.BufferGeometry {
  // waist → ribs → chest → shoulders, an oval across (deeper than a cylinder at the chest)
  const prof: [number, number][] = [
    [0.0, 0.0],
    [0.14, 0.0],
    [0.155, 0.08],
    [0.145, 0.18],
    [0.17, 0.3],
    [0.19, 0.4],
    [0.175, 0.46],
    [0.12, 0.52],
    [0.06, 0.54],
    [0.0, 0.545],
  ];
  const g = new THREE.LatheGeometry(prof.map(([r, y]) => new THREE.Vector2(r, y)), 24);
  g.scale(1, 1, 0.66);
  return panelled(g, 0.13);
}

/**
 * A race suit's two tones, as vertex colours the suit's colour multiplies: dark panels down the sides (where the
 * surface faces left or right) under a band at the shoulders, the rest the suit's own colour
 */
function panelled(g: THREE.BufferGeometry, sideFrom: number): THREE.BufferGeometry {
  g.computeVertexNormals();
  const pos = g.getAttribute("position");
  const nrm = g.getAttribute("normal");
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const side = Math.abs(nrm.getX(i)) > 0.78 && Math.abs(pos.getX(i)) > sideFrom && pos.getY(i) < 0.42;
    const v = side ? 0.32 : 1;
    col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = v;
  }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return g;
}

/** The chest's sponsor patch and the back's number panel: thin plates on the torso's front and back */
function patchGeometry(): THREE.BufferGeometry {
  const front = new RoundedBoxGeometry(0.2, 0.09, 0.012, 2, 0.004);
  front.rotateX(-0.12);
  front.translate(0, 0.36, 0.122);
  const back = new RoundedBoxGeometry(0.22, 0.16, 0.012, 2, 0.004);
  back.rotateX(0.1);
  back.translate(0, 0.33, -0.122);
  return mergeGeometries([front.toNonIndexed(), back.toNonIndexed()])!;
}

/** A knee pad (a gunner's kneels on concrete), at the top of the shin, forward */
function kneePadGeometry(): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(0.06, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.6);
  g.rotateX(Math.PI / 2);
  g.scale(1, 1.4, 0.7);
  g.translate(0, -0.05, 0.035);
  return g;
}

function pelvisGeometry(): THREE.BufferGeometry {
  const g = new RoundedBoxGeometry(0.31, 0.2, 0.21, 3, 0.07);
  g.translate(0, 0.02, 0);
  return g;
}

function helmetGeometry(): THREE.BufferGeometry {
  const shell = new THREE.SphereGeometry(0.128, 20, 14);
  shell.scale(1, 1.05, 1.14);
  // the chin bar, forward and down
  const chin = new THREE.SphereGeometry(0.09, 12, 8, 0, Math.PI * 2, Math.PI * 0.45, Math.PI * 0.55);
  chin.scale(1.15, 0.8, 1.1);
  chin.translate(0, -0.06, 0.05);
  const g = mergeGeometries([shell.toNonIndexed(), chin.toNonIndexed()])!;
  g.translate(0, 0.12, 0.01);
  return g;
}

function visorGeometry(): THREE.BufferGeometry {
  // a band of the shell across the eyes, a little proud of it
  const v = new THREE.SphereGeometry(0.133, 20, 6, -Math.PI * 0.36, Math.PI * 0.72, Math.PI * 0.36, Math.PI * 0.2);
  v.scale(1, 1.05, 1.14);
  v.rotateY(Math.PI);
  v.rotateY(Math.PI);
  v.translate(0, 0.12, 0.012);
  return v;
}

function bootGeometry(): THREE.BufferGeometry {
  const g = new RoundedBoxGeometry(0.105, FOOT_H + 0.02, 0.27, 2, 0.04);
  g.translate(0, -(FOOT_H + 0.02) / 2 + 0.01, 0.055);
  return g;
}

function gloveGeometry(): THREE.BufferGeometry {
  const palm = new RoundedBoxGeometry(0.085, 0.1, 0.045, 2, 0.02);
  palm.translate(0, -0.05, 0.005);
  const thumb = new THREE.CapsuleGeometry(0.016, 0.04, 3, 6);
  thumb.rotateX(0.6);
  thumb.translate(0.035, -0.035, 0.03);
  return mergeGeometries([palm.toNonIndexed(), thumb.toNonIndexed()])!;
}

/** The suit's belt and collar: thin rings, the suit's second colour */
function ringGeometry(r: number, tube: number, sz = 0.66): THREE.BufferGeometry {
  const g = new THREE.TorusGeometry(r, tube, 6, 20);
  g.rotateX(Math.PI / 2);
  g.scale(1, 1, sz);
  return g;
}

/** A wheel gun: its body along +Z from the grip, the socket forward, the handle under, the air hose's stub behind */
function gunGeometry(): THREE.BufferGeometry {
  // A pit wheel gun as the top teams' look: a fat motor body along the axle, a collar and a short nose to the socket,
  // a raked pistol grip with its trigger guard, a D-handle on top for the second hand, the hose port at the back
  const parts: THREE.BufferGeometry[] = [];
  const cyl = (r0: number, r1: number, len: number, z: number, seg = 16) => {
    const g = new THREE.CylinderGeometry(r0, r1, len, seg);
    g.rotateX(Math.PI / 2);
    g.translate(0, 0.03, z);
    parts.push(g);
  };
  cyl(0.058, 0.064, 0.2, 0.05);
  cyl(0.07, 0.07, 0.03, 0.16); // the collar
  cyl(0.044, 0.05, 0.08, 0.215);
  cyl(0.033, 0.033, 0.06, 0.285, 6); // the socket's hex
  cyl(0.05, 0.058, 0.05, -0.07); // the motor's back
  cyl(0.022, 0.022, 0.07, -0.125, 10); // the hose port
  const grip = new RoundedBoxGeometry(0.042, 0.15, 0.055, 2, 0.016);
  grip.rotateX(-0.28);
  grip.translate(0, -0.075, 0.0);
  parts.push(grip);
  const guard = new THREE.TorusGeometry(0.034, 0.007, 6, 12, Math.PI);
  guard.rotateY(Math.PI / 2);
  guard.rotateX(Math.PI);
  guard.translate(0, -0.03, 0.045);
  parts.push(guard);
  const dHandle = new THREE.TorusGeometry(0.055, 0.011, 6, 14, Math.PI);
  dHandle.rotateY(Math.PI / 2);
  dHandle.translate(0, 0.085, 0.07);
  parts.push(dHandle);
  return mergeGeometries(parts.map((g) => g.toNonIndexed()))!;
}

/** A hose's length, 1 m along +Y from its start: stretched to each piece of a hose's curve */
function hoseGeometry(): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(0.017, 0.017, 1, 7, 1, true);
  g.translate(0, 0.5, 0);
  return g;
}

/** Above each hub, where a gun's hose comes down from the gantry (box frame: x across, the garages on +x; z along) */
export const GANTRY_Y = 3.35;
export const GANTRY_ARMS_Z = [1.86, -1.54];

/**
 * The air gantry over the box: an arm over each axle from the garage front out past the car, a tie between them at the
 * garage end, the hose reels hanging over the hubs and a light bar along the tie. Origin at the box, garages on +x
 */
function gantryGeometry(mirror: boolean): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const sx = mirror ? -1 : 1;
  const beam = (w: number, h: number, d: number, x: number, y: number, z: number) => {
    const g = new RoundedBoxGeometry(w, h, d, 1, 0.01);
    g.translate(sx * x, y, z);
    parts.push(g);
  };
  const x0 = -1.15, x1 = 7.0; // out past the car to the garage front (procedural-venue's GARAGE_BAY.frontM)
  for (const z of GANTRY_ARMS_Z) {
    beam(x1 - x0, 0.14, 0.12, (x0 + x1) / 2, GANTRY_Y + 0.12, z);
    // the reels over each hub
    for (const hx of [0.74, -0.74]) {
      const reel = new THREE.CylinderGeometry(0.09, 0.09, 0.07, 14);
      reel.rotateZ(Math.PI / 2);
      reel.translate(sx * hx, GANTRY_Y + 0.02, z);
      parts.push(reel);
      const hanger = new THREE.CylinderGeometry(0.012, 0.012, 0.12, 6);
      hanger.translate(sx * hx, GANTRY_Y + 0.08, z);
      parts.push(hanger);
    }
  }
  beam(0.14, 0.14, GANTRY_ARMS_Z[0] - GANTRY_ARMS_Z[1] + 0.12, x1 - 0.07, GANTRY_Y + 0.12, (GANTRY_ARMS_Z[0] + GANTRY_ARMS_Z[1]) / 2);
  beam(0.1, 0.1, GANTRY_ARMS_Z[0] - GANTRY_ARMS_Z[1], 1.3, GANTRY_Y + 0.12, (GANTRY_ARMS_Z[0] + GANTRY_ARMS_Z[1]) / 2);
  return mergeGeometries(parts.map((g) => g.toNonIndexed()))!;
}

/** A tyre on its rim, its axle along X, centred: 13-inch-class proportions of a modern open-wheeler (18" rim, 720 mm) */
function tyreGeometry(): THREE.BufferGeometry {
  const R = 0.36;
  const rim = 0.23;
  const W = 0.19;
  const pts: THREE.Vector2[] = [];
  // the cross-section, swept round the axle: inner bead, sidewall, rounded shoulder, tread, and back
  const prof: [number, number][] = [
    [rim, -W * 0.92],
    [0.29, -W],
    [R - 0.03, -W * 0.98],
    [R - 0.006, -W * 0.86],
    [R, -W * 0.7],
    [R, W * 0.7],
    [R - 0.006, W * 0.86],
    [R - 0.03, W * 0.98],
    [0.29, W],
    [rim, W * 0.92],
  ];
  for (const [r, y] of prof) pts.push(new THREE.Vector2(r, y));
  const g = new THREE.LatheGeometry(pts, 28);
  g.rotateZ(Math.PI / 2);
  return g;
}

function rimGeometry(): THREE.BufferGeometry {
  const disc = new THREE.CylinderGeometry(0.232, 0.232, 0.33, 24, 1, true);
  disc.rotateZ(Math.PI / 2);
  const face = new THREE.CylinderGeometry(0.2, 0.2, 0.02, 24);
  face.rotateZ(Math.PI / 2);
  face.translate(0.13, 0, 0);
  const nut = new THREE.CylinderGeometry(0.045, 0.045, 0.06, 6);
  nut.rotateZ(Math.PI / 2);
  nut.translate(0.16, 0, 0);
  return mergeGeometries([disc, face, nut].map((g) => g.toNonIndexed()))!;
}

/** The compound's band on each sidewall */
function bandGeometry(): THREE.BufferGeometry {
  const a = new THREE.TorusGeometry(0.3, 0.008, 4, 32);
  a.rotateY(Math.PI / 2);
  const b = a.clone();
  a.translate(0.19, 0, 0);
  b.translate(-0.19, 0, 0);
  return mergeGeometries([a.toNonIndexed(), b.toNonIndexed()])!;
}

/**
 * A jack: its lifting head at the origin (under the nose or the crash structure), the handle rising back along +Z to
 * the grip at about (0, 0.72, 1.2), two wheels under the head
 */
function jackGeometry(): THREE.BufferGeometry {
  const head = new RoundedBoxGeometry(0.34, 0.1, 0.16, 2, 0.03);
  head.translate(0, 0.08, 0);
  const frame = new RoundedBoxGeometry(0.12, 0.08, 0.5, 2, 0.02);
  frame.translate(0, 0.06, 0.25);
  const handle = new THREE.CylinderGeometry(0.022, 0.022, 1.25, 10);
  handle.rotateX(-(Math.PI / 2 - 0.55));
  handle.translate(0, 0.38, 0.75);
  const grip = new THREE.CylinderGeometry(0.02, 0.02, 0.42, 10);
  grip.rotateZ(Math.PI / 2);
  grip.translate(0, 0.72, 1.27);
  const wheels = [-0.12, 0.12].map((x) => {
    const w = new THREE.CylinderGeometry(0.045, 0.045, 0.04, 12);
    w.rotateZ(Math.PI / 2);
    w.translate(x, 0.045, 0.42);
    return w;
  });
  return mergeGeometries([head, frame, handle, grip, ...wheels].map((g) => g.toNonIndexed()))!;
}

/**
 * A front wing as the nose crew carries it: the main plane and two flaps swept across, the endplates, the two pylons
 * that bolt it to the nose. Origin at its middle, +Z its front, about 1.9 m wide
 */
function wingGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const plane = (w: number, d: number, y: number, z: number, tilt: number) => {
    const g = new RoundedBoxGeometry(w, 0.022, d, 2, 0.008);
    g.rotateX(tilt);
    g.translate(0, y, z);
    parts.push(g);
  };
  plane(1.86, 0.3, 0.0, 0.1, -0.05);
  plane(1.7, 0.16, 0.06, -0.1, -0.35);
  plane(1.55, 0.12, 0.12, -0.24, -0.6);
  for (const sx of [-1, 1]) {
    const ep = new RoundedBoxGeometry(0.02, 0.26, 0.52, 2, 0.006);
    ep.translate(sx * 0.93, 0.08, 0.0);
    parts.push(ep);
    const py = new RoundedBoxGeometry(0.025, 0.2, 0.08, 1, 0.005);
    py.translate(sx * 0.12, 0.13, -0.05);
    parts.push(py);
  }
  return mergeGeometries(parts.map((g) => g.toNonIndexed()))!;
}

/** The release light on its stand: pole, housing, and the lamp face (its colour set per instance) */
function lightStandGeometry(): THREE.BufferGeometry {
  const pole = new THREE.CylinderGeometry(0.03, 0.035, 2.1, 8);
  pole.translate(0, 1.05, 0);
  const base = new THREE.CylinderGeometry(0.22, 0.25, 0.05, 16);
  base.translate(0, 0.025, 0);
  const housing = new RoundedBoxGeometry(0.34, 0.5, 0.16, 2, 0.03);
  housing.translate(0, 2.25, 0);
  return mergeGeometries([pole, base, housing].map((g) => g.toNonIndexed()))!;
}

function lampGeometry(): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(0.11, 0.11, 0.03, 20);
  g.rotateX(Math.PI / 2);
  g.translate(0, 2.25, 0.085);
  return g;
}

// ── The instanced parts ──

export type Part =
  | "pelvis"
  | "torso"
  | "patch"
  | "kneePad"
  | "belt"
  | "collar"
  | "neck"
  | "helmet"
  | "visor"
  | "upperArm"
  | "forearm"
  | "glove"
  | "thigh"
  | "shin"
  | "boot"
  | "gun"
  | "tyre"
  | "rim"
  | "band"
  | "jack"
  | "stand"
  | "lamp"
  | "wing"
  | "hose"
  | "gantry"
  | "gantryMirror";

interface PartDef {
  geo: () => THREE.BufferGeometry;
 mat: "suit" | "suitPanelled" | "patch" | "suit2" | "dark" | "helmet" | "visor" | "gun" | "rubber" | "rim" | "band" | "steel" | "lamp" | "carbon";
  /** Instances per figure (limbs: two); kit is counted per crew */
  per: number;
  colour?: boolean;
}

const PARTS: Record<Part, PartDef> = {
  pelvis: { geo: pelvisGeometry, mat: "suit", per: 1, colour: true },
  torso: { geo: torsoGeometry, mat: "suitPanelled", per: 1, colour: true },
  patch: { geo: patchGeometry, mat: "patch", per: 1 },
  kneePad: { geo: kneePadGeometry, mat: "dark", per: 2 },
  belt: { geo: () => ringGeometry(0.15, 0.018), mat: "suit2", per: 1, colour: true },
  collar: { geo: () => ringGeometry(0.075, 0.018, 0.85), mat: "suit2", per: 1, colour: true },
  neck: { geo: () => limbGeometry(0.05, 0.052, 0.07), mat: "dark", per: 1 },
  helmet: { geo: helmetGeometry, mat: "helmet", per: 1, colour: true },
  visor: { geo: visorGeometry, mat: "visor", per: 1 },
  upperArm: { geo: () => limbGeometry(0.056, 0.045, UPPER_ARM, 0.92), mat: "suit", per: 2, colour: true },
  forearm: { geo: () => limbGeometry(0.046, 0.036, FOREARM, 0.88), mat: "suit", per: 2, colour: true },
  glove: { geo: gloveGeometry, mat: "dark", per: 2 },
  thigh: { geo: () => limbGeometry(0.083, 0.06, THIGH, 0.95), mat: "suit", per: 2, colour: true },
  shin: { geo: () => limbGeometry(0.058, 0.044, SHIN), mat: "suit", per: 2, colour: true },
  boot: { geo: bootGeometry, mat: "dark", per: 2 },
  gun: { geo: gunGeometry, mat: "gun", per: 1 },
  tyre: { geo: tyreGeometry, mat: "rubber", per: 1 },
  rim: { geo: rimGeometry, mat: "rim", per: 1 },
  band: { geo: bandGeometry, mat: "band", per: 1, colour: true },
  jack: { geo: jackGeometry, mat: "steel", per: 1 },
  stand: { geo: lightStandGeometry, mat: "dark", per: 1 },
  lamp: { geo: lampGeometry, mat: "lamp", per: 1, colour: true },
  wing: { geo: wingGeometry, mat: "carbon", per: 1 },
  hose: { geo: hoseGeometry, mat: "rubber", per: 1 },
  gantry: { geo: () => gantryGeometry(false), mat: "dark", per: 1 },
  gantryMirror: { geo: () => gantryGeometry(true), mat: "dark", per: 1 },
};

export interface CrewMeshes {
  readonly group: THREE.Group;
  /** Starts a frame: every part's count back to 0 */
  begin(): void;
  /** One more instance of `part` at `m`, in `colour` where the part takes one */
  add(part: Part, m: THREE.Matrix4, colour?: THREE.Color): void;
  /** Ends a frame: counts and buffers to the GPU */
  end(): void;
  dispose(): void;
}

export function createCrewMeshes(maxFigures: number, maxKit: number): CrewMeshes {
  const group = new THREE.Group();
  group.name = "pit-crew-meshes";
  const mats = {
    suit: new THREE.MeshStandardMaterial({ roughness: 0.78, metalness: 0.0 }),
    suitPanelled: new THREE.MeshStandardMaterial({ roughness: 0.78, metalness: 0.0, vertexColors: true }),
    patch: new THREE.MeshStandardMaterial({ color: 0xeef0f3, roughness: 0.55 }),
    suit2: new THREE.MeshStandardMaterial({ roughness: 0.7, metalness: 0.0 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x15171c, roughness: 0.82 }),
    helmet: new THREE.MeshStandardMaterial({ roughness: 0.22, metalness: 0.15 }),
    visor: new THREE.MeshStandardMaterial({ color: 0x0a0c10, roughness: 0.06, metalness: 0.85 }),
    gun: new THREE.MeshStandardMaterial({ color: 0x8e959f, roughness: 0.32, metalness: 0.85 }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x101113, roughness: 0.9 }),
    rim: new THREE.MeshStandardMaterial({ color: 0x1c1e22, roughness: 0.3, metalness: 0.85 }),
    band: new THREE.MeshStandardMaterial({ roughness: 0.5 }),
    steel: new THREE.MeshStandardMaterial({ color: 0x9aa1ab, roughness: 0.35, metalness: 0.85 }),
    lamp: new THREE.MeshBasicMaterial({ toneMapped: false }),
    carbon: new THREE.MeshStandardMaterial({ color: 0x1b1d22, roughness: 0.32, metalness: 0.35 }),
  };
  const meshes = new Map<Part, THREE.InstancedMesh>();
  const counts = new Map<Part, number>();
  const geos: THREE.BufferGeometry[] = [];
  for (const [name, def] of Object.entries(PARTS) as [Part, PartDef][]) {
    let geo = def.geo();
    // shared vertices, so the normals average across faces: smooth shapes, not faceted (the merged parts come unindexed)
    if (!geo.index) {
      geo.deleteAttribute("normal");
      geo.deleteAttribute("uv");
      geo = mergeVertices(geo, 1e-4);
    }
    if (!geo.getAttribute("color")) geo.computeVertexNormals();
    geos.push(geo);
    const figurePart = !["gun", "tyre", "rim", "band", "jack", "stand", "lamp", "wing", "hose", "gantry", "gantryMirror"].includes(name);
    // per crew: up to eight wheels, four guns, four hoses of five pieces
    const cap = figurePart ? maxFigures * def.per : maxKit * (name === "tyre" || name === "rim" || name === "band" ? 4 : name === "gun" ? 2 : name === "hose" ? 10 : 1);
    const m = new THREE.InstancedMesh(geo, mats[def.mat] as THREE.Material, Math.max(1, cap));
    m.name = `PitCrew_${name}`;
    m.count = 0;
    m.frustumCulled = false;
    m.castShadow = true;
    m.receiveShadow = true;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    if (def.colour || mats[def.mat] === mats.suit) m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, cap) * 3), 3);
    meshes.set(name, m);
    counts.set(name, 0);
    group.add(m);
  }
  const white = new THREE.Color(1, 1, 1);
  return {
    group,
    begin() {
      for (const k of counts.keys()) counts.set(k, 0);
    },
    add(part, m, colour) {
      const mesh = meshes.get(part)!;
      const i = counts.get(part)!;
      if (i >= mesh.instanceMatrix.count) return;
      mesh.setMatrixAt(i, m);
      if (mesh.instanceColor) mesh.setColorAt(i, colour ?? white);
      counts.set(part, i + 1);
    },
    end() {
      let any = false;
      for (const [k, mesh] of meshes) {
        mesh.count = counts.get(k)!;
        if (mesh.count) any = true;
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
      group.visible = any;
    },
    dispose() {
      group.removeFromParent();
      for (const g of geos) g.dispose();
      for (const m of Object.values(mats)) m.dispose();
      for (const m of meshes.values()) m.dispose();
    },
  };
}

// ── Posing ──

export interface FigureLook {
  /** The suit's colour, its trim (belt, collar), the helmet's */
  suit: THREE.Color;
  trim: THREE.Color;
  helmet: THREE.Color;
}

/** Where a posed figure's hands ended up (world), for the kit it holds */
export interface Hands {
  left: THREE.Vector3;
  right: THREE.Vector3;
  /** The right forearm's frame at the wrist: a gun's grip */
  rightWrist: THREE.Matrix4;
}

const _root = new THREE.Matrix4();
const _hip = new THREE.Matrix4();
const _torso = new THREE.Matrix4();
const _j = new THREE.Matrix4();
const _a = new THREE.Matrix4();
const _b = new THREE.Matrix4();
const _c = new THREE.Matrix4();
const _t = new THREE.Matrix4();
const _r = new THREE.Matrix4();
const _e = new THREE.Euler();
const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _one = new THREE.Vector3(1, 1, 1);

const T = (x: number, y: number, z: number) => _t.makeTranslation(x, y, z);
const R = (x: number, y: number, z: number) => _r.makeRotationFromEuler(_e.set(x, y, z, "XYZ"));

/**
 * One figure standing at `pos` (world), facing `yaw` (rad about +Y, +Z forward at 0), in `pose`. Its parts go into
 * `meshes`; returns where its hands are
 */
export function poseFigure(meshes: CrewMeshes, pos: THREE.Vector3, yaw: number, pose: Pose, look: FigureLook, hands: Hands): void {
  _root.compose(pos, _q.setFromAxisAngle(_v.set(0, 1, 0), yaw), _one);
  _hip.copy(_root).multiply(T(0, pose.hipH, 0));
  meshes.add("pelvis", _hip, look.suit);
  // the torso: lean forward, twist
  _torso.copy(_hip).multiply(T(0, 0.08, 0)).multiply(R(pose.lean, pose.twist, 0));
  meshes.add("torso", _torso, look.suit);
  meshes.add("patch", _torso);
  _j.copy(_torso).multiply(T(0, 0.03, 0));
  meshes.add("belt", _j, look.trim);
  // neck and helmet
  _j.copy(_torso).multiply(T(0, NECK_Y, 0));
  meshes.add("collar", _j, look.trim);
  _a.copy(_j).multiply(T(0, 0.065, 0)).multiply(R(0, pose.look ?? 0, 0)).multiply(R(pose.nod, 0, 0));
  _b.copy(_a).multiply(T(0, 0, 0));
  meshes.add("neck", _b.multiply(T(0, 0.07, 0)));
  _c.copy(_a).multiply(T(0, 0.045, 0.0));
  meshes.add("helmet", _c, look.helmet);
  meshes.add("visor", _c);
  // arms: +X is the figure's left
  for (const side of [1, -1] as const) {
    const left = side > 0;
    const fwd = left ? pose.lArm : pose.rArm;
    const out = left ? pose.lOut : pose.rOut;
    const elbow = left ? pose.lElbow : pose.rElbow;
    _a.copy(_torso).multiply(T(side * SHOULDER_X, SHOULDER_Y, 0)).multiply(R(-fwd, 0, side * out));
    meshes.add("upperArm", _a, look.suit);
    _b.copy(_a).multiply(T(0, -UPPER_ARM, 0)).multiply(R(-elbow, 0, 0));
    meshes.add("forearm", _b, look.suit);
    _c.copy(_b).multiply(T(0, -FOREARM, 0)).multiply(R(0, side * 0.3, 0));
    meshes.add("glove", _c);
    const hand = (left ? hands.left : hands.right).setFromMatrixPosition(_c.clone().multiply(T(0, -0.06, 0)));
    if (!left) hands.rightWrist.copy(_c);
    void hand;
  }
  // legs: each thigh forward by its hip, each shin back by its knee, the boot kept level with the ground
  for (const side of [1, -1] as const) {
    const left = side > 0;
    const hip = left ? pose.lHip : pose.rHip;
    const knee = left ? pose.lKnee : pose.rKnee;
    _a.copy(_hip).multiply(T(side * HIP_X, 0, 0)).multiply(R(-hip, 0, side * 0.03));
    meshes.add("thigh", _a, look.suit);
    _b.copy(_a).multiply(T(0, -THIGH, 0)).multiply(R(knee, 0, 0));
    meshes.add("shin", _b, look.suit);
    meshes.add("kneePad", _b);
    _c.copy(_b).multiply(T(0, -SHIN, 0)).multiply(R(hip - knee, 0, 0));
    meshes.add("boot", _c);
  }
}

/** The height the hips stand at for a pose's legs, so the lower of each boot and each knee meets the ground */
export function groundedHipH(p: Pick<Pose, "lHip" | "lKnee" | "rHip" | "rKnee">): number {
  const leg = (hip: number, knee: number) => {
    const kneeDrop = THIGH * Math.cos(hip);
    const footDrop = kneeDrop + SHIN * Math.cos(hip - knee);
    return Math.max(kneeDrop + 0.055, footDrop + FOOT_H);
  };
  return Math.max(leg(p.lHip, p.lKnee), leg(p.rHip, p.rKnee));
}

/** A tyre (with rim and band) at `m`; `compound` its band's colour */
export function addTyre(meshes: CrewMeshes, m: THREE.Matrix4, band: THREE.Color): void {
  meshes.add("tyre", m);
  meshes.add("rim", m);
  meshes.add("band", m, band);
}

/** The compound's band colour (Pirelli's convention, as the HUD's compound chips) */
export function compoundColour(compound: string | undefined, out: THREE.Color): THREE.Color {
  switch (compound) {
    case "supersoft":
      return out.set(0xb04cff);
    case "soft":
      return out.set(0xe1262d);
    case "medium":
      return out.set(0xf2c318);
    case "hard":
      return out.set(0xf2f2f2);
    case "intermediate":
      return out.set(0x2fbf4a);
    case "wet":
      return out.set(0x1f7fe0);
    default:
      return out.set(0xf2c318);
  }
}
