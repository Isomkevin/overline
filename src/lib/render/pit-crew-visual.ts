/**
 * The pit crews at work: figures at the boxes of the cars stopping, acting out the crew's plan (sim/pit/pit-crew.ts)
 * as the simulation times it. What they do is what the stop costs: the gunners kneel at the wheels for exactly as long
 * as the plan has the nuts coming off and going on, the carriers take the old wheels away and bring the new ones, the
 * jack men lift the car and drop it, and the lollipop goes up at the release.
 *
 * Eleven figures a crew: four gunners, four carriers off, (the carriers on share the gunner's spot once the old wheel is
 * clear: three per corner in a real crew, two here), two jack men and the lollipop. Each crew is home-made geometry,
 * instanced (one draw per part for every crew), in its team's colour. A crew shows from the moment its car turns into
 * its box (`boxing`) to a few seconds after it leaves.
 *
 * The figures are a stand-in that can be swapped: `PitCrewEntry` says what happens at a box, not how it is drawn, so a
 * richer crew (rigged models, or one Overline Cloud animates) can take the same entries.
 */
import * as THREE from "three";
import type { PitBox } from "@/lib/sim/pit/pit-lane";
import { serviceStateAt, type ServicePlan } from "@/lib/sim/pit/pit-crew";
import type { PitState } from "@/lib/sim/pit/pit-machine";

export interface PitCrewEntry {
  /** The car's key (its code): a crew keeps its figures for the car's whole stop */
  key: string;
  box: PitBox;
  state: PitState | undefined;
  /** The crew's plan once the car has stopped, and seconds since it stopped */
  plan: ServicePlan | null;
  elapsedS: number;
  /** The team's colour (#rrggbb) */
  colour: string;
}

export interface PitCrewVisual {
  readonly group: THREE.Group;
  /** This frame's stops; `dtS` moves each crew's clock on between the simulation's updates */
  update(entries: readonly PitCrewEntry[], dtS: number): void;
  /** Where a crew's box is being worked: the pit cameras' subject (null: none) */
  busyBox(key: string): PitBox | null;
  dispose(): void;
}

const MAX_CREWS = 6;
const FIGURES = 11;
/** A crew stays this long after its car has gone (s) */
const LINGER_S = 2.5;

/** Corner wheel centres in the box's frame (x across, z along the nose), `CORNERS`' order: FL, FR, RL, RR */
const WHEEL_X = [0.92, -0.92, 0.92, -0.92];
const WHEEL_Z = [1.72, 1.72, -1.58, -1.58];

interface Slot {
  key: string | null;
  clockS: number;
  lastElapsed: number;
  goneS: number;
  entry: PitCrewEntry | null;
  colour: THREE.Color;
}

const smooth = (t: number) => {
  const u = t < 0 ? 0 : t > 1 ? 1 : t;
  return u * u * (3 - 2 * u);
};
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export function createPitCrewVisual(): PitCrewVisual {
  const group = new THREE.Group();
  group.name = "pit-crews";
  const n = MAX_CREWS * FIGURES;
  // A figure's parts, each about its own joint: the torso about the hips, the legs about the hips (feet at 0), the
  // arms about the shoulders, hanging
  const bodyGeo = new THREE.CapsuleGeometry(0.155, 0.42, 4, 10);
  bodyGeo.translate(0, 0.37, 0);
  const legGeo = new THREE.CapsuleGeometry(0.07, 0.74, 4, 8);
  legGeo.translate(0, -0.44, 0);
  const armGeo = new THREE.CapsuleGeometry(0.052, 0.5, 4, 8);
  armGeo.translate(0, -0.3, 0);
  const headGeo = new THREE.SphereGeometry(0.135, 14, 10);
  const wheelGeo = new THREE.TorusGeometry(0.3, 0.13, 8, 18);
  const jackGeo = new THREE.BoxGeometry(0.16, 0.12, 1.4);
  const poleGeo = new THREE.CylinderGeometry(0.025, 0.025, 1.9, 6);
  poleGeo.translate(0, 0.95, 0);
  const discGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.03, 18);
  discGeo.rotateX(Math.PI / 2);
  const suit = new THREE.MeshStandardMaterial({ roughness: 0.7, metalness: 0.05 });
  const helmet = new THREE.MeshStandardMaterial({ color: 0x15181f, roughness: 0.3, metalness: 0.2 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x111214, roughness: 0.85 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x8a919c, roughness: 0.4, metalness: 0.7 });
  const disc = new THREE.MeshStandardMaterial({ roughness: 0.4, emissiveIntensity: 0.6 });
  const bodies = new THREE.InstancedMesh(bodyGeo, suit, n);
  const legs = new THREE.InstancedMesh(legGeo, suit, n * 2);
  const arms = new THREE.InstancedMesh(armGeo, suit, n * 2);
  const heads = new THREE.InstancedMesh(headGeo, helmet, n);
  const wheels = new THREE.InstancedMesh(wheelGeo, rubber, MAX_CREWS * 8);
  const jacks = new THREE.InstancedMesh(jackGeo, steel, MAX_CREWS * 2);
  const poles = new THREE.InstancedMesh(poleGeo, steel, MAX_CREWS);
  const discs = new THREE.InstancedMesh(discGeo, disc, MAX_CREWS);
  for (const m of [bodies, legs, arms, heads, wheels, jacks, poles, discs]) {
    m.frustumCulled = false;
    m.castShadow = true;
    m.count = 0;
    m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.add(m);
  }
  bodies.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
  legs.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 6), 3);
  arms.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 6), 3);
  discs.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_CREWS * 3), 3);
  const slots: Slot[] = Array.from({ length: MAX_CREWS }, () => ({ key: null, clockS: 0, lastElapsed: -1, goneS: 0, entry: null, colour: new THREE.Color() }));

  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const pos = new THREE.Vector3();
  const scl = new THREE.Vector3();
  const RED = new THREE.Color(0xef4444);
  const GREEN = new THREE.Color(0x22c55e);

  /** The box's frame: local (x across, z along) to world */
  const toWorld = (box: PitBox, lx: number, lz: number, ly: number, out: THREE.Vector3) => {
    const c = Math.cos(box.yawRad);
    const s = Math.sin(box.yawRad);
    return out.set(box.x + lx * c + lz * s, box.y + ly, box.z - lx * s + lz * c);
  };

  let counts = { body: 0, wheel: 0, jack: 0, pole: 0 };
  const base = new THREE.Matrix4();
  const part = new THREE.Matrix4();
  const legColour = new THREE.Color();
  /**
   * One figure standing at (lx, lz) of the box's frame, facing `faceYaw` from the car's nose. `crouch` 0..1 kneels it
   * (the hips drop, the torso leans in); `reach` 0..1 brings its arms forward (working at a wheel, holding a jack)
   */
  const figure = (box: PitBox, colour: THREE.Color, lx: number, lz: number, faceYaw: number, crouch: number, reach = crouch) => {
    const i = counts.body++;
    toWorld(box, lx, lz, 0, pos);
    e.set(0, box.yawRad + faceYaw, 0, "YXZ");
    q.setFromEuler(e);
    base.compose(pos, q, scl.set(1, 1, 1));
    const hipY = 0.9 - crouch * 0.42;
    const lean = crouch * 0.55;
    // torso about the hips, leaning forward
    part.compose(pos.set(0, hipY, 0), q.setFromEuler(e.set(lean, 0, 0)), scl.set(1, 1, 1));
    bodies.setMatrixAt(i, m4.multiplyMatrices(base, part));
    bodies.setColorAt(i, colour);
    // legs: knelt, the thighs forward and the shins folded under (drawn as one limb, shortened)
    for (const side of [-1, 1]) {
      part.compose(pos.set(side * 0.1, hipY, 0), q.setFromEuler(e.set(-crouch * (side > 0 ? 1.1 : 0.4), 0, 0)), scl.set(1, 1 - crouch * 0.35, 1));
      legs.setMatrixAt(i * 2 + (side > 0 ? 1 : 0), m4.multiplyMatrices(base, part));
      legs.setColorAt(i * 2 + (side > 0 ? 1 : 0), legColour.copy(colour).multiplyScalar(0.55));
    }
    // shoulders: up the leaning torso; arms forward with the reach
    const sh = 0.62;
    const sy = hipY + Math.cos(lean) * sh;
    const sz = Math.sin(lean) * sh;
    for (const side of [-1, 1]) {
      part.compose(pos.set(side * 0.21, sy, sz), q.setFromEuler(e.set(-(0.15 + reach * 1.25), 0, side * 0.08)), scl.set(1, 1, 1));
      arms.setMatrixAt(i * 2 + (side > 0 ? 1 : 0), m4.multiplyMatrices(base, part));
      arms.setColorAt(i * 2 + (side > 0 ? 1 : 0), colour);
    }
    part.compose(pos.set(0, sy + 0.2, sz + 0.04), q.identity(), scl.set(1, 1, 1));
    heads.setMatrixAt(i, m4.multiplyMatrices(base, part));
  };
  const wheel = (box: PitBox, lx: number, lz: number, ly: number, flat: boolean) => {
    toWorld(box, lx, lz, ly, pos);
    e.set(flat ? Math.PI / 2 : 0, box.yawRad + Math.PI / 2, 0, "YXZ");
    q.setFromEuler(e);
    m4.compose(pos, q, scl.set(1, 1, 1));
    wheels.setMatrixAt(counts.wheel++, m4);
  };
  const jack = (box: PitBox, lz: number, lifted: boolean) => {
    toWorld(box, 0, lz, lifted ? 0.32 : 0.18, pos);
    e.set(lifted ? -0.18 * Math.sign(lz) : 0, box.yawRad, 0, "YXZ");
    q.setFromEuler(e);
    m4.compose(pos, q, scl.set(1, 1, 1));
    jacks.setMatrixAt(counts.jack++, m4);
  };

  /** One crew's eleven figures, its wheels, jacks and lollipop at `t` seconds into its plan (negative: not stopped yet) */
  const drawCrew = (slot: Slot) => {
    const en = slot.entry!;
    const box = en.box;
    const colour = slot.colour;
    const plan = en.plan;
    const t = plan ? slot.clockS : -1;
    const st = plan ? serviceStateAt(plan, t) : null;
    const released = st?.released ?? false;
    const leaving = en.state === "exit" || en.state === "racing" || slot.goneS > 0;
    const afterS = plan ? Math.max(0, t - plan.releaseS) : 0;
    const clearOut = leaving ? 1 : smooth(afterS / 1.2);
    for (let c = 0; c < 4; c++) {
      const sx = Math.sign(WHEEL_X[c]);
      const wx = WHEEL_X[c];
      const wz = WHEEL_Z[c];
      const face = sx > 0 ? -Math.PI / 2 : Math.PI / 2;
      const cp = plan?.corners[c];
      const cs = st?.corners[c] ?? "waiting";
      // The gunner: by the wheel, kneels from the gun going on to the nut done, then stands clear
      const working = cs === "gun-off" || cs === "wheel-off" || cs === "wheel-on";
      const gx = cs === "done" ? lerp(wx + sx * 0.45, wx + sx * 1.1, clearOut) : working ? wx + sx * 0.42 : wx + sx * 0.75;
      figure(box, colour, gx, wz, face, working ? 1 : 0);
      // The carrier off: pulls the old wheel and carries it out behind
      const offT = cp ? smooth((t - cp.wheelOffS + 0.3) / 0.45) : 0;
      const ox = lerp(wx + sx * 0.6, wx + sx * 1.9, offT);
      const oz = lerp(wz - 0.45, wz - 1.15, offT);
      figure(box, colour, ox, oz, face, cs === "gun-off" ? 0.5 : 0.15, 0.85);
      if (cp && t >= cp.wheelOffS - 0.3) wheel(box, ox - sx * 0.25, oz, offT >= 1 ? 0.14 : 0.45, offT >= 1);
      // The carrier on: waits with the new wheel, offers it to the hub, steps back
      const onT = cp ? smooth((t - cp.wheelOffS) / Math.max(0.2, cp.wheelOnS - cp.wheelOffS)) : 0;
      const back = cs === "done" ? smooth((t - (cp?.doneS ?? 0)) / 0.5) : 0;
      const nx = lerp(lerp(wx + sx * 1.45, wx + sx * 0.62, onT), wx + sx * 1.6, back);
      const nz = lerp(lerp(wz + 0.75, wz + 0.25, onT), wz + 0.9, back);
      figure(box, colour, nx, nz, face, onT > 0.5 && cs !== "done" ? 0.4 : 0, cs === "done" ? 0.1 : 0.85);
      if (cs === "waiting" || cs === "gun-off" || cs === "wheel-off") wheel(box, nx - sx * 0.3, nz, 0.5, false);
    }
    // Jack men: in front of the nose and behind the gearbox, the car up from jackUp to jackDown
    const jacked = st?.jacked ?? false;
    const fz = lerp(3.55, 4.4, clearOut);
    figure(box, colour, released ? lerp(0, 1.5, clearOut) : 0, fz, Math.PI, jacked ? 0.55 : 0.15);
    jack(box, 3.0, jacked);
    const rz = lerp(-3.4, -4.2, clearOut);
    figure(box, colour, 0, rz, 0, jacked ? 0.55 : 0.15);
    jack(box, -2.95, jacked);
    // The lollipop: in front of the car on the garage side, up and green at the release
    const lx = -1.9;
    figure(box, colour, lx, 3.2, Math.PI * 0.85, 0, 0.7);
    const up = released ? smooth(afterS / 0.3) : 0;
    const pi = counts.pole++;
    toWorld(box, lx + 0.3, 3.0, 0.25 + up * 0.9, pos);
    e.set(0, box.yawRad, 0, "YXZ");
    q.setFromEuler(e);
    m4.compose(pos, q, scl.set(1, 1, 1));
    poles.setMatrixAt(pi, m4);
    toWorld(box, lx + 0.3, 3.0, 0.25 + up * 0.9 + 1.9, pos);
    m4.compose(pos, q, scl.set(1, 1, 1));
    discs.setMatrixAt(pi, m4);
    discs.setColorAt(pi, released ? GREEN : RED);
  };

  return {
    group,
    update(entries, dtS) {
      // Crews whose car is no longer listed linger, then go
      for (const s of slots) {
        if (!s.key) continue;
        const en = entries.find((x) => x.key === s.key);
        if (en) {
          s.entry = en;
          s.goneS = 0;
          if (en.plan) {
            // The simulation's clock where it has moved on, the crew's own between its updates
            if (en.elapsedS !== s.lastElapsed) {
              s.clockS = en.elapsedS;
              s.lastElapsed = en.elapsedS;
            } else s.clockS += dtS;
          }
        } else {
          s.goneS += dtS;
          if (s.entry?.plan) s.clockS += dtS;
          if (s.goneS > LINGER_S) {
            s.key = null;
            s.entry = null;
          }
        }
      }
      for (const en of entries) {
        if (en.state !== "boxing" && en.state !== "service" && en.state !== "release" && !en.plan) continue;
        if (slots.some((s) => s.key === en.key)) continue;
        const free = slots.find((s) => !s.key);
        if (!free) continue;
        free.key = en.key;
        free.entry = en;
        free.clockS = en.elapsedS;
        free.lastElapsed = en.elapsedS;
        free.goneS = 0;
        free.colour.set(en.colour);
      }
      counts = { body: 0, wheel: 0, jack: 0, pole: 0 };
      for (const s of slots) if (s.key && s.entry) drawCrew(s);
      bodies.count = heads.count = counts.body;
      legs.count = arms.count = counts.body * 2;
      wheels.count = counts.wheel;
      jacks.count = counts.jack;
      poles.count = discs.count = counts.pole;
      for (const m of [bodies, legs, arms, heads, wheels, jacks, poles, discs]) m.instanceMatrix.needsUpdate = true;
      for (const m of [bodies, legs, arms]) if (m.instanceColor) m.instanceColor.needsUpdate = true;
      if (discs.instanceColor) discs.instanceColor.needsUpdate = true;
      group.visible = counts.body > 0;
    },
    busyBox(key) {
      const s = slots.find((x) => x.key === key);
      return s?.entry?.box ?? null;
    },
    dispose() {
      group.removeFromParent();
      for (const d of [bodyGeo, legGeo, armGeo, headGeo, wheelGeo, jackGeo, poleGeo, discGeo, suit, helmet, rubber, steel, disc]) d.dispose();
      for (const m of [bodies, legs, arms, heads, wheels, jacks, poles, discs]) m.dispose();
    },
  };
}

/** A team colour for a car with no Paddock team, steady per box */
export function crewColourFor(boxIndex: number): string {
  const palette = ["#2b6cff", "#ff7a1a", "#1fd1a0", "#c8c8c8", "#e0213a", "#a66bff", "#ffd21f", "#5ad1ff", "#ff5fa2", "#7bd389"];
  return palette[((boxIndex % palette.length) + palette.length) % palette.length];
}
