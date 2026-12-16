/**
 * The pit crews at work: seventeen people a crew at the box of every car stopping, acting out the crew's plan
 * (sim/pit/pit-crew.ts) as the simulation times it. What is drawn is what the stop costs:
 *
 * - at each corner a gunner kneels at the wheel with the gun on the nut from the plan's gun-off to its nut-done, then
 *   stands and raises a hand (the signal the corner is finished); a carrier pulls the old wheel and takes it out
 *   behind; another brings the new one in on the compound the stop fits and offers it to the hub;
 * - the front and rear jack men push their levers down at the plan's jack-up and let the car down at jack-down;
 * - two stabilisers hold the car at the sidepods while it is in the air;
 * - the release controller stands at the release light, red until the plan's release, then green.
 *
 * Before the car stops (in the lane, turning in) the crew waits in its places, guns and tyres ready; after it has gone
 * they stand a few seconds and are gone. Each person is a jointed figure (render/pit-crew-rig.ts) whose pose eases
 * toward the one its job calls for now, and who walks when it moves. One instanced mesh per part for every crew.
 *
 * `PitCrewEntry` says what happens at a box, not how it is drawn: a richer crew (rigged models, or one Overline Cloud
 * animates) can take the same entries.
 */
import * as THREE from "three";
import type { PitBox } from "@/lib/sim/pit/pit-lane";
import type { ServicePlan } from "@/lib/sim/pit/pit-crew";
import type { PitState } from "@/lib/sim/pit/pit-machine";
import { loadCrewModels, makePerson, teamClothes, type PersonRig } from "./crew-people";
import { addTyre, compoundColour, copyPose, createCrewMeshes, easePose, groundedHipH, mixPose, poseFigure, STAND, type FigureLook, type Hands, type Pose } from "./pit-crew-rig";

export interface PitCrewEntry {
  /** The car's key (its code): a crew keeps its people for the car's whole stop */
  key: string;
  box: PitBox;
  state: PitState | undefined;
  /** The crew's plan once the car has stopped, and seconds since it stopped */
  plan: ServicePlan | null;
  elapsedS: number;
  /** The team's colour (#rrggbb) */
  colour: string;
  /** The tyres the stop fits */
  compound?: string;
  /** The side of the box the garages are on (+1: the box's +X), where the release light stands */
  garageSide?: 1 | -1;
}

export interface PitCrewVisual {
  readonly group: THREE.Group;
  /** This frame's stops; `dtS` moves each crew's clock on between the simulation's updates */
  update(entries: readonly PitCrewEntry[], dtS: number): void;
  /** Where each crew's people stand and how (box frame), for the clearance checks */
  inspect(): { job: string; corner: number; side: number; x: number; z: number; face: number; pose: Pose }[][];
  dispose(): void;
}

const MAX_CREWS = 5;
const PEOPLE = 19;
/** A crew stays this long after its car has gone (s) */
const LINGER_S = 3;

/** Wheel hubs in the box's frame (x across, z along the nose), `CORNERS`' order: FL, FR, RL, RR; hub height */
/** (the car's rig origin is its centre of mass on the ground: the OR-26's axles 1.86 m ahead and 1.54 m behind it) */
const HUB_X = [0.74, -0.74, 0.74, -0.74];
const HUB_Z = [1.86, 1.86, -1.54, -1.54];
const HUB_Y = 0.35;
/** The jacks' heads: under the nose, under the rear crash structure */
const JACK_FRONT_Z = 3.4;
/** The front wing's middle (box frame), where the nose crew works */
const WING_Z = 3.05;
const JACK_REAR_Z = -2.3;

const k = (p: Partial<Pose>): Pose => {
  const q = { ...STAND, ...p };
  q.hipH = groundedHipH(q);
  return q;
};
export const POSES = {
  stand: k({}),
  ready: k({ lHip: 0.75, lKnee: 1.2, rHip: 0.55, rKnee: 1.15, lean: 0.42, nod: -0.25, lArm: 0.75, rArm: 0.75, lElbow: 0.65, rElbow: 0.65, lOut: 0.18, rOut: 0.18 }),
  gunKneel: k({ lHip: 1.45, lKnee: 1.55, rHip: -0.2, rKnee: 1.75, lean: 0.32, nod: 0.25, lArm: 1.05, rArm: 1.15, lElbow: 0.5, rElbow: 0.35, lOut: -0.05, rOut: 0.1 }),
  gunDone: k({ lHip: 0.35, lKnee: 0.5, rHip: 0.2, rKnee: 0.35, lean: 0.15, lArm: 0.6, lElbow: 0.9, rArm: 2.75, rOut: 0.25, rElbow: 0.15, nod: -0.1 }),
  pull: k({ lHip: 0.9, lKnee: 1.35, rHip: 0.45, rKnee: 1.1, lean: 0.6, nod: 0.2, lArm: 1.25, rArm: 1.25, lElbow: 0.35, rElbow: 0.35, lOut: 0.32, rOut: 0.32 }),
  carry: k({ lHip: 0.1, lKnee: 0.25, rHip: 0.05, rKnee: 0.2, lean: 0.02, lArm: 0.55, rArm: 0.55, lElbow: 0.95, rElbow: 0.95, lOut: 0.2, rOut: 0.2 }),
  offer: k({ lHip: 0.7, lKnee: 1.0, rHip: 0.3, rKnee: 0.7, lean: 0.45, nod: 0.1, lArm: 1.2, rArm: 1.2, lElbow: 0.55, rElbow: 0.55, lOut: 0.38, rOut: 0.38 }),
  jackReady: k({ lHip: 0.45, lKnee: 0.55, rHip: -0.3, rKnee: 0.25, lean: 0.35, nod: -0.1, lArm: 0.95, rArm: 0.95, lElbow: 0.45, rElbow: 0.45, lOut: 0.25, rOut: 0.25 }),
  jackDown: k({ lHip: 0.85, lKnee: 1.1, rHip: -0.45, rKnee: 0.35, lean: 0.75, nod: 0.25, lArm: 0.55, rArm: 0.55, lElbow: 0.25, rElbow: 0.25, lOut: 0.25, rOut: 0.25 }),
  stabilise: k({ lHip: 1.05, lKnee: 1.55, rHip: 0.95, rKnee: 1.5, lean: 0.55, nod: 0.15, lArm: 1.1, rArm: 1.1, lElbow: 0.25, rElbow: 0.25, lOut: 0.15, rOut: 0.15 }),
  release: k({ lArm: 0.15, lElbow: 0.3, rArm: 0.95, rElbow: 1.05, rOut: 0.05, nod: 0.05, lean: 0.06 }),
} satisfies Record<string, Pose>;

type Job = "gunner" | "off" | "on" | "frontJack" | "rearJack" | "stabiliser" | "release" | "nose";

interface Person {
  job: Job;
  corner: number;
  side: 1 | -1;
  pose: Pose;
  /** The pose its job calls for now (`pose` eases toward it) */
  want: Pose;
  /** Where it stands and faces (box frame), eased */
  x: number;
  z: number;
  face: number;
  stride: number;
  placed: boolean;
}

interface Crew {
  /** Its people as skinned models (crew-people.ts), once they are loaded and made; the team they are dressed for */
  bodies: { object: THREE.Object3D; rig: PersonRig }[] | null;
  dressed: string;
  key: string | null;
  entry: PitCrewEntry | null;
  clockS: number;
  lastElapsed: number;
  goneS: number;
  people: Person[];
  look: FigureLook;
  band: THREE.Color;
}

const smooth = (t: number) => {
  const u = t < 0 ? 0 : t > 1 ? 1 : t;
  return u * u * (3 - 2 * u);
};
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const angleLerp = (a: number, b: number, t: number) => {
  let d = ((b - a + Math.PI) % (2 * Math.PI)) - Math.PI;
  if (d < -Math.PI) d += 2 * Math.PI;
  return a + d * t;
};

function newCrew(): Crew {
  const people: Person[] = [];
  const add = (job: Job, corner = 0, side: 1 | -1 = 1) =>
    people.push({ job, corner, side, pose: copyPose(POSES.stand), want: POSES.stand, x: 0, z: 0, face: 0, stride: 0, placed: false });
  for (let c = 0; c < 4; c++) {
    const side = (HUB_X[c] > 0 ? 1 : -1) as 1 | -1;
    add("gunner", c, side);
    add("off", c, side);
    add("on", c, side);
  }
  add("frontJack");
  add("rearJack");
  add("stabiliser", 0, 1);
  add("stabiliser", 0, -1);
  add("release");
  // the nose crew: at the front wing for a nose change, else standing by at the garage side
  add("nose", 0, 1);
  add("nose", 0, -1);
  return {
    bodies: null,
    dressed: "",
    key: null,
    entry: null,
    clockS: 0,
    lastElapsed: -1,
    goneS: 0,
    people,
    look: { suit: new THREE.Color(), trim: new THREE.Color(), helmet: new THREE.Color() },
    band: new THREE.Color(),
  };
}

export function createPitCrewVisual(): PitCrewVisual {
  const meshes = createCrewMeshes(MAX_CREWS * PEOPLE, MAX_CREWS * 3);
  const group = meshes.group;
  group.name = "pit-crews";
  const crews: Crew[] = Array.from({ length: MAX_CREWS }, newCrew);
  const hands: Hands = { left: new THREE.Vector3(), right: new THREE.Vector3(), rightWrist: new THREE.Matrix4() };
  const pos = new THREE.Vector3();
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const one = new THREE.Vector3(1, 1, 1);
  const RED = new THREE.Color(0xff2a2a);
  const GREEN = new THREE.Color(0x22ff66);
  const target = copyPose(POSES.stand);
  // The people as skinned models (the home-made figures stand in until they are loaded, or if they cannot be)
  let models: THREE.Object3D[] | null = null;
  loadCrewModels()
    .then((m) => (models = m))
    .catch(() => (models = null));
  const making = new Set<Crew>();
  const makeBodies = (crew: Crew) => {
    if (!models || making.has(crew) || crew.bodies) return;
    making.add(crew);
    const ms = models;
    Promise.all(crew.people.map((_, i) => makePerson(ms[i % ms.length]))).then((bodies) => {
      for (const b of bodies) {
        b.object.visible = false;
        group.add(b.object);
      }
      crew.bodies = bodies;
      crew.dressed = "";
    });
  };
  /** How tightly a person's hands grip for their job now */
  const gripOf = (pose: Pose) =>
    pose === POSES.gunKneel || pose === POSES.carry || pose === POSES.offer || pose === POSES.pull || pose === POSES.jackDown || pose === POSES.jackReady
      ? 1
      : pose === POSES.stabilise
        ? 0.6
        : 0.25;

  /** The box's frame to world: local (x across, z along the nose), height y */
  const toWorld = (box: PitBox, lx: number, lz: number, ly: number, out: THREE.Vector3) => {
    const c = Math.cos(box.yawRad);
    const s = Math.sin(box.yawRad);
    return out.set(box.x + lx * c + lz * s, box.y + ly, box.z - lx * s + lz * c);
  };
  /** A kit's matrix in the box's frame: at (lx, ly, lz), turned `yaw` about up then `pitch` about its across axis */
  const kit = (box: PitBox, lx: number, ly: number, lz: number, yaw: number, pitch = 0, roll = 0) => {
    toWorld(box, lx, lz, ly, pos);
    q.setFromEuler(e.set(pitch, box.yawRad + yaw, roll, "YXZ"));
    return m4.compose(pos, q, one);
  };

  /** Where each person should stand and what they should be doing at `t` s into the plan (t < 0: before the stop) */
  const place = (crew: Crew, p: Person, t: number, dt: number) => {
    const en = crew.entry!;
    const plan = en.plan;
    const box = en.box;
    const released = plan ? t >= plan.releaseS : false;
    const after = plan ? Math.max(0, t - plan.releaseS) : 0;
    const clear = crew.goneS > 0 || en.state === "exit" || en.state === "racing" ? 1 : smooth((after - 0.4) / 1.2);
    let x = 0;
    let z = 0;
    let face = 0;
    let pose: Pose = POSES.ready;
    switch (p.job) {
      case "gunner": {
        const c = plan?.corners[p.corner];
        const hx = HUB_X[p.corner];
        const hz = HUB_Z[p.corner];
        face = p.side > 0 ? -Math.PI / 2 : Math.PI / 2;
        const on = c && t >= c.gunOffS - 0.25 && t < c.doneS;
        const done = c && t >= c.doneS;
        x = hx + p.side * (on ? 0.62 : done ? lerp(0.85, 1.6, clear) : 0.85);
        z = hz + (p.corner < 2 ? 0.05 : -0.05);
        pose = on ? POSES.gunKneel : done ? (clear >= 1 ? POSES.stand : POSES.gunDone) : POSES.ready;
        break;
      }
      case "off": {
        const c = plan?.corners[p.corner];
        const hx = HUB_X[p.corner];
        const hz = HUB_Z[p.corner];
        const out = p.corner < 2 ? 1 : -1;
        // in at the wheel as the nut comes off, out and behind with the old wheel
        const pullT = c ? smooth((t - c.wheelOffS + 0.15) / 0.55) : 0;
        x = hx + p.side * lerp(c && t >= c.gunOffS ? 0.72 : 0.95, 2.05, pullT);
        z = hz - out * lerp(0.62, 1.1, pullT);
        face = p.side > 0 ? -Math.PI / 2 + out * 0.35 : Math.PI / 2 - out * 0.35;
        pose = pullT > 0.05 && pullT < 1 ? POSES.carry : c && t >= c.gunOffS - 0.1 && pullT <= 0.05 ? POSES.pull : pullT >= 1 ? POSES.stand : POSES.ready;
        break;
      }
      case "on": {
        const c = plan?.corners[p.corner];
        const hx = HUB_X[p.corner];
        const hz = HUB_Z[p.corner];
        const out = p.corner < 2 ? 1 : -1;
        const inT = c ? smooth((t - c.wheelOffS) / Math.max(0.15, c.wheelOnS - c.wheelOffS)) : 0;
        const back = c ? smooth((t - c.wheelOnS - 0.1) / 0.6) : 0;
        x = hx + p.side * lerp(lerp(1.3, 0.72, inT), 1.75, back);
        z = hz + out * lerp(lerp(0.75, 0.2, inT), 0.95, back);
        face = p.side > 0 ? -Math.PI / 2 - out * 0.3 * (1 - inT) : Math.PI / 2 + out * 0.3 * (1 - inT);
        pose = back > 0.1 ? POSES.stand : inT > 0.6 ? POSES.offer : POSES.carry;
        break;
      }
      case "frontJack":
      case "rearJack": {
        const front = p.job === "frontJack";
        const head = front ? JACK_FRONT_Z : JACK_REAR_Z;
        const dir = front ? 1 : -1;
        const jacked = plan ? t >= plan.jackUpS - 0.15 && t < plan.jackDownS : false;
        x = 0.05;
        z = head + dir * (jacked ? 1.55 : 1.62) + dir * clear * 0.9;
        face = front ? Math.PI : 0;
        pose = jacked ? POSES.jackDown : clear > 0.5 ? POSES.stand : POSES.jackReady;
        if (clear > 0) x = lerp(0.05, 1.4, clear);
        break;
      }
      case "stabiliser": {
        const holding = plan ? t >= plan.jackUpS - 0.1 && t < plan.jackDownS + 0.1 : false;
        // kneeling at the sidepod with the arms on the car: far enough out that the knees stay clear of it
        x = p.side * (holding ? 1.36 : lerp(1.55, 2.2, clear));
        z = 0.15;
        face = p.side > 0 ? -Math.PI / 2 : Math.PI / 2;
        pose = holding ? POSES.stabilise : clear > 0.5 ? POSES.stand : POSES.ready;
        break;
      }
      case "nose": {
        const w = plan?.wing;
        const g = en.garageSide ?? 1;
        if (!w) {
          // standing by on the garage side, a step back from the front wheel
          x = g * (3.0 + (p.side > 0 ? 0 : 0.7));
          z = 2.6 + (p.side > 0 ? 0.4 : -0.3);
          face = g > 0 ? -Math.PI / 2 : Math.PI / 2;
          pose = POSES.stand;
          break;
        }
        // at the wing's tips, out in front of the nose; then off with the old one, in with the new
        const free = smooth((t - w.offS) / 0.5);
        const fit = smooth((t - (w.onS - 1.4)) / 1.2);
        const done = smooth((t - w.onS - 0.2) / 0.6);
        x = p.side * lerp(1.34, 1.46, free * (1 - fit));
        z = WING_Z + lerp(0.5, 0.95, free * (1 - fit)) + done * 0.6;
        face = Math.PI + p.side * 0.25;
        pose = done > 0.5 ? (clear > 0.5 ? POSES.stand : POSES.ready) : t >= w.offS - 0.6 ? POSES.offer : POSES.ready;
        if (clear > 0) x = lerp(x, p.side * 2.4, clear);
        break;
      }
      case "release": {
        const g = en.garageSide ?? 1;
        x = g * 2.25;
        z = 3.05;
        face = g > 0 ? -Math.PI / 2 - 0.4 : Math.PI / 2 + 0.4;
        pose = released ? POSES.stand : POSES.release;
        break;
      }
    }
    // Walk to its place: a stride while it moves, eased in
    if (!p.placed) {
      p.x = x;
      p.z = z;
      p.face = face;
      p.placed = true;
      Object.assign(p.pose, pose);
    }
    // Crossing to the car's other side: round the nose (or the tail), never through the car
    if (p.placed && Math.sign(x) !== Math.sign(p.x) && Math.abs(p.x) > 0.3 && Math.abs(x) > 0.3) {
      const frontWay = p.z > 0;
      const clearZ = frontWay ? WING_Z + 1.55 : JACK_REAR_Z - 1.0;
      if (frontWay ? p.z < clearZ - 0.15 : p.z > clearZ + 0.15) {
        x = p.x;
        z = clearZ;
        pose = POSES.stand;
      }
    }
    const kMove = 1 - Math.exp(-dt * 7);
    const dx = (x - p.x) * kMove;
    const dz = (z - p.z) * kMove;
    p.x += dx;
    p.z += dz;
    p.face = angleLerp(p.face, face, 1 - Math.exp(-dt * 9));
    const speed = Math.hypot(dx, dz) / Math.max(1e-3, dt);
    mixPose(pose, pose, 0, target);
    if (speed > 0.25 && (pose === POSES.stand || pose === POSES.carry || pose === POSES.ready)) {
      p.stride += speed * dt * 5.2;
      const s = Math.sin(p.stride) * Math.min(0.55, speed * 0.3);
      target.lHip += s;
      target.rHip -= s;
      target.lKnee += Math.max(0, -s) * 1.2 + 0.1;
      target.rKnee += Math.max(0, s) * 1.2 + 0.1;
      if (pose === POSES.stand) {
        target.lArm -= s * 0.6;
        target.rArm += s * 0.6;
      }
      target.hipH = groundedHipH(target) - Math.abs(s) * 0.02;
    }
    easePose(p.pose, target, dt, 11);
    p.want = pose;
  };

  /** The crew's kit at `t`: guns, tyres, jacks, the release light */
  const drawKit = (crew: Crew, t: number) => {
    const en = crew.entry!;
    const box = en.box;
    const plan = en.plan;
    const released = plan ? t >= plan.releaseS : false;
    const old = new THREE.Color(0x3a3d42);
    for (let c = 0; c < 4; c++) {
      const cp = plan?.corners[c];
      const hx = HUB_X[c];
      const hz = HUB_Z[c];
      const side = hx > 0 ? 1 : -1;
      const out = c < 2 ? 1 : -1;
      // The old wheel: pulled out along the axle, carried away behind, set down on its side
      if (cp && t >= cp.wheelOffS - 0.05) {
        const pullT = smooth((t - cp.wheelOffS + 0.15) / 0.55);
        const down = smooth((t - cp.wheelOffS - 0.6) / 0.35);
        const x = hx + side * lerp(0.25, 1.55, pullT);
        const zz = hz - out * lerp(0, 0.85, pullT);
        const y = lerp(lerp(HUB_Y, 0.72, Math.sin(pullT * Math.PI) * 0.6), 0.19, down);
        addTyreAt(box, x, y, zz, down * (Math.PI / 2), old);
      }
      // The new wheel: held ready, brought to the hub, gone onto the car at wheel-on (the car's own wheel shows then)
      if (!cp || t < cp.wheelOnS) {
        const inT = cp ? smooth((t - cp.wheelOffS) / Math.max(0.15, cp.wheelOnS - cp.wheelOffS)) : 0;
        const x = hx + side * lerp(0.92, 0.3, inT);
        const zz = hz + out * lerp(0.62, 0.05, inT);
        const y = lerp(0.62, HUB_Y + 0.02, inT);
        addTyreAt(box, x, y, zz, 0, crew.band);
      }
    }
    // The guns: at each gunner's hands, on the nut while the gun is on
    for (const p of crew.people) {
      if (p.job !== "gunner") continue;
      const cp = plan?.corners[p.corner];
      const on = cp && t >= cp.gunOffS - 0.1 && t < cp.doneS;
      const hx = HUB_X[p.corner];
      const hz = HUB_Z[p.corner];
      const side = hx > 0 ? 1 : -1;
      if (on) {
        // the socket on the nut, the gun along the axle, its body out from the wheel
        meshes.add("gun", kit(box, hx + side * 0.47, HUB_Y + 0.02, hz, side > 0 ? -Math.PI / 2 : Math.PI / 2));
      } else {
        meshes.add("gun", kit(box, p.x - side * 0.22, 0.75, p.z + 0.05, side > 0 ? -Math.PI / 2 : Math.PI / 2, 0.5));
      }
    }
    // The jacks: under the nose and the crash structure; the lever down while the car is up
    const jacked = plan ? t >= plan.jackUpS && t < plan.jackDownS : false;
    const lift = jacked ? 0.32 : 0;
    meshes.add("jack", kit(box, 0, 0, JACK_FRONT_Z, 0, lift));
    meshes.add("jack", kit(box, 0, 0, JACK_REAR_Z, Math.PI, lift));
    // A new front wing: carried in by the nose crew, held at the nose, gone onto the car once it is locked on
    const w = plan?.wing;
    if (w && t >= w.offS && t < w.onS) {
      const fit = smooth((t - (w.onS - 1.4)) / 1.2);
      const zz = WING_Z + lerp(0.95, 0, fit);
      meshes.add("wing", kit(box, 0, lerp(0.62, 0.12, fit), zz, 0));
    }
    // The release light: red, then green at the release
    const g = en.garageSide ?? 1;
    meshes.add("stand", kit(box, g * 2.25, 0, 3.55, g > 0 ? -Math.PI / 2 : Math.PI / 2));
    meshes.add("lamp", kit(box, g * 2.25, 0, 3.55, g > 0 ? -Math.PI / 2 : Math.PI / 2), released ? GREEN : RED);
  };
  const addTyreAt = (box: PitBox, x: number, y: number, z: number, flat: number, band: THREE.Color) => {
    addTyre(meshes, kit(box, x, y, z, 0, 0, flat), band);
  };

  return {
    group,
    update(entries, dtS) {
      const dt = Math.min(0.1, Math.max(0, dtS));
      for (const c of crews) {
        if (!c.key) continue;
        const en = entries.find((x) => x.key === c.key);
        if (en) {
          c.entry = en;
          c.goneS = 0;
          if (en.plan) {
            if (en.elapsedS !== c.lastElapsed) {
              c.clockS = en.elapsedS;
              c.lastElapsed = en.elapsedS;
            } else c.clockS += dt;
          }
        } else {
          c.goneS += dt;
          if (c.entry?.plan) c.clockS += dt;
          if (c.goneS > LINGER_S) {
            c.key = null;
            c.entry = null;
          }
        }
      }
      for (const en of entries) {
        if (en.state !== "lane" && en.state !== "boxing" && en.state !== "service" && en.state !== "release" && !en.plan) continue;
        if (crews.some((c) => c.key === en.key)) continue;
        const free = crews.find((c) => !c.key);
        if (!free) continue;
        free.key = en.key;
        free.entry = en;
        free.clockS = en.elapsedS;
        free.lastElapsed = en.elapsedS;
        free.goneS = 0;
        for (const p of free.people) p.placed = false;
        free.look.suit.set(en.colour);
        // the trim a darker shade of the suit, the helmet the suit's colour lifted toward white
        free.look.trim.copy(free.look.suit).multiplyScalar(0.35);
        free.look.helmet.copy(free.look.suit).multiplyScalar(0.85);
      }
      meshes.begin();
      for (const c of crews) if (c.bodies && (!c.key || !c.entry)) for (const b of c.bodies) b.object.visible = false;
      for (const c of crews) {
        if (!c.key || !c.entry) continue;
        compoundColour(c.entry.compound, c.band);
        const t = c.entry.plan ? c.clockS : -1;
        makeBodies(c);
        const bodies = c.bodies;
        if (bodies && c.dressed !== c.entry.colour) {
          for (const b of bodies) teamClothes(b.object, c.entry.colour);
          c.dressed = c.entry.colour;
        }
        c.people.forEach((p, i) => {
          place(c, p, t, dt);
          toWorld(c.entry!.box, p.x, p.z, 0, pos);
          const body = bodies?.[i];
          if (body) {
            body.object.visible = true;
            body.object.position.copy(pos);
            body.object.rotation.set(0, c.entry!.box.yawRad + p.face, 0);
            body.rig.apply(p.pose, gripOf(p.want));
          } else poseFigure(meshes, pos, c.entry!.box.yawRad + p.face, p.pose, c.look, hands);
        });
        drawKit(c, t);
      }
      meshes.end();
    },
    inspect() {
      return crews.filter((c) => c.key).map((c) => c.people.map((p) => ({ job: p.job, corner: p.corner, side: p.side, x: p.x, z: p.z, face: p.face, pose: p.pose })));
    },
    dispose() {
      meshes.dispose();
    },
  };
}

/** A team colour for a car with no Paddock team, steady per box */
export function crewColourFor(boxIndex: number): string {
  const palette = ["#2b6cff", "#ff7a1a", "#1fd1a0", "#c8c8c8", "#e0213a", "#a66bff", "#ffd21f", "#5ad1ff", "#ff5fa2", "#7bd389"];
  return palette[((boxIndex % palette.length) + palette.length) % palette.length];
}
