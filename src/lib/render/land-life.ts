/**
 * Life in the land round a circuit drawn without a model: cars along the villages' and towns' streets and the roads
 * in, people on a town's and a city's pavements, street lamps along a town's streets, and the windows lit at night
 * (land-buildings.ts draws them). Each moves on the clock in its own mesh's `onBeforeRender`, once a frame, only while
 * that mesh is in view: nothing in the game's frame loop but the night share (`setLandNight`).
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Street } from "./land-buildings";

// ---- the night ----

const nightMaterials = new Set<{ material: THREE.MeshBasicMaterial; colour: THREE.Color; meshes: THREE.Object3D[] }>();
let night = 0;

/** How dark it is (0 day, 1 night: drive-session.ts's night share): lit windows and lamps follow it */
export function setLandNight(share: number): void {
  const n = Math.max(0, Math.min(1, share));
  if (Math.abs(n - night) < 0.01 && n !== 0 && n !== 1) return;
  night = n;
  for (const g of nightMaterials) {
    g.material.color.copy(g.colour).multiplyScalar(n);
    for (const m of g.meshes) m.visible = n > 0.04;
  }
}

/** A glowing material that follows the night; its meshes are hidden by day (no draw) */
export function nightGlow(colour: number): { material: THREE.MeshBasicMaterial; add: (m: THREE.Object3D) => void; dispose: () => void } {
  const material = new THREE.MeshBasicMaterial({ color: 0x000000, toneMapped: false });
  const entry = { material, colour: new THREE.Color(colour).multiplyScalar(1.6), meshes: [] as THREE.Object3D[] };
  nightMaterials.add(entry);
  return {
    material,
    add: (m) => {
      entry.meshes.push(m);
      m.visible = night > 0.04;
      material.color.copy(entry.colour).multiplyScalar(night);
    },
    dispose: () => {
      nightMaterials.delete(entry);
      material.dispose();
    },
  };
}

// ---- the streets as paths ----

interface Path {
  /** Points every ~8 m along the street, at road height */
  pts: THREE.Vector3[];
  len: number;
  wide: boolean;
}

function pathsOf(streets: readonly Street[], heightAt: (x: number, z: number) => number, wet: (x: number, z: number) => boolean): Path[] {
  const out: Path[] = [];
  for (const st of streets) {
    const len = Math.hypot(st.x1 - st.x0, st.z1 - st.z0);
    if (len < 30) continue;
    const n = Math.ceil(len / 8);
    const pts: THREE.Vector3[] = [];
    let ok = true;
    for (let i = 0; i <= n; i++) {
      const x = st.x0 + ((st.x1 - st.x0) * i) / n, z = st.z0 + ((st.z1 - st.z0) * i) / n;
      if (wet(x, z)) ok = false;
      pts.push(new THREE.Vector3(x, heightAt(x, z) + 0.15, z));
    }
    if (ok) out.push({ pts, len, wide: !!st.wide });
  }
  return out;
}

/** Where along a path (0..len), with the heading, `side` m to the right of the centre */
function along(p: Path, d: number, side: number, out: THREE.Vector3): number {
  const f = (Math.max(0, Math.min(p.len, d)) / p.len) * (p.pts.length - 1);
  const i = Math.min(p.pts.length - 2, Math.floor(f));
  const a = p.pts[i], b = p.pts[i + 1];
  const t = f - i;
  const dx = b.x - a.x, dz = b.z - a.z;
  const l = Math.hypot(dx, dz) || 1;
  out.set(a.x + dx * t + (dz / l) * side, a.y + (b.y - a.y) * t, a.z + dz * t - (dx / l) * side);
  return Math.atan2(dx, dz);
}

// ---- models ----

const coloured = (g: THREE.BufferGeometry, c: number) => {
  const geo = g.index ? g.toNonIndexed() : g;
  geo.deleteAttribute("uv");
  const col = new THREE.Color(c);
  const n = geo.getAttribute("position").count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([col.r, col.g, col.b], i * 3);
  geo.setAttribute("color", new THREE.BufferAttribute(a, 3));
  return geo;
};
const box = (w: number, h: number, d: number, x: number, y: number, z: number) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

/** A small car, 4.3 m, its body in white (tinted per car), dark glass and wheels */
function carGeometry(): THREE.BufferGeometry {
  const parts = [
    coloured(box(1.8, 0.65, 4.3, 0, 0.6, 0), 0xffffff),
    coloured(box(1.6, 0.55, 2.2, 0, 1.18, -0.2), 0x1c2229),
    ...[
      [-0.8, 1.35],
      [0.8, 1.35],
      [-0.8, -1.35],
      [0.8, -1.35],
    ].map(([x, z]) => coloured(new THREE.CylinderGeometry(0.33, 0.33, 0.25, 8).rotateZ(Math.PI / 2).translate(x, 0.33, z), 0x111111)),
  ];
  return mergeGeometries(parts)!;
}

/** A person walking, 1.75 m: legs, body, head (the clothes tinted per person) */
function personGeometry(): THREE.BufferGeometry {
  const parts = [
    coloured(new THREE.CylinderGeometry(0.16, 0.13, 0.85, 6).translate(0, 0.43, 0), 0x2a2f38),
    coloured(new THREE.CylinderGeometry(0.2, 0.17, 0.65, 6).translate(0, 1.18, 0), 0xffffff),
    coloured(new THREE.SphereGeometry(0.12, 6, 5).translate(0, 1.63, 0), 0x8a5a3c),
  ];
  return mergeGeometries(parts)!;
}

/** A street lamp: a pole and its arm (drawn lit at night as a separate head) */
function lampPoleGeometry(): THREE.BufferGeometry {
  return mergeGeometries([coloured(box(0.15, 7, 0.15, 0, 3.5, 0), 0x50555c), coloured(box(0.12, 0.12, 1.6, 0, 6.95, 0.75), 0x50555c)])!;
}

const CAR_PAINT = [0xf2f2f2, 0x1d1f24, 0x9aa1aa, 0xb3262b, 0x1f4f9a, 0x3c6e47, 0xc9b27a, 0x5a5e66, 0xe7e2d6, 0x7a1f2a];
const CLOTHES = [0x2d5aa0, 0xb33a3a, 0xe0c060, 0x3f7f4f, 0xf0f0f0, 0x444a55, 0x8a4fa0, 0xd07a30];

export interface LandLife {
  group: THREE.Group;
  dispose(): void;
}

/**
 * The land's life. `townish`: the paths of a town's or a city's grid (people walk only there, and lamps stand only
 * there); `light`: a weak device (fewer of everything)
 */
export function buildLandLife(streets: readonly Street[], heightAt: (x: number, z: number) => number, wet: (x: number, z: number) => boolean, seed: number, light: boolean): LandLife {
  const group = new THREE.Group();
  group.name = "Overline_Land_Life";
  let s = seed >>> 0;
  const rand = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  const paths = pathsOf(streets, heightAt, wet);
  const disposers: (() => void)[] = [];
  if (!paths.length) return { group, dispose: () => {} };
  const bounds = new THREE.Box3();
  for (const p of paths) for (const q of p.pts) bounds.expandByPoint(q);
  const sphere = bounds.getBoundingSphere(new THREE.Sphere());
  sphere.radius += 20;

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0);
  const v = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);
  const clock = () => performance.now() / 1000;

  // Cars: on every street, both ways, a car each 70 m of a town's street and each 180 m of a road (fewer when light)
  {
    type Car = { p: Path; d0: number; speed: number; dir: 1 | -1 };
    const cars: Car[] = [];
    for (const p of paths) {
      const n = Math.max(1, Math.round(p.len / (p.wide ? 70 : 180) / (light ? 2 : 1)));
      for (let i = 0; i < n; i++) cars.push({ p, d0: rand() * p.len * 2, speed: (p.wide ? 9 : 13) + rand() * 5, dir: rand() < 0.5 ? 1 : -1 });
    }
    const geo = carGeometry();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.4 });
    const inst = new THREE.InstancedMesh(geo, mat, cars.length);
    inst.name = "Overline_Land_Traffic";
    const tint = new THREE.Color();
    cars.forEach((_, i) => inst.setColorAt(i, tint.setHex(CAR_PAINT[Math.floor(rand() * CAR_PAINT.length)])));
    inst.boundingSphere = sphere.clone();
    inst.castShadow = false;
    let last = -1;
    inst.onBeforeRender = () => {
      const t = clock();
      if (t === last) return;
      last = t;
      cars.forEach((c, i) => {
        // out along the street on the right, back along the other side: a loop of twice its length
        const loop = (c.d0 + t * c.speed) % (c.p.len * 2);
        const out = loop < c.p.len;
        const d = out ? loop : c.p.len * 2 - loop;
        const heading = along(c.p, d, out ? 1.8 : -1.8, v) + (out ? 0 : Math.PI);
        m.compose(v, q.setFromAxisAngle(up, heading), one);
        inst.setMatrixAt(i, m);
      });
      inst.instanceMatrix.needsUpdate = true;
    };
    group.add(inst);
    disposers.push(() => {
      geo.dispose();
      mat.dispose();
    });
  }

  // People and lamps: along a town's or a city's streets only
  const town = paths.filter((p) => p.wide);
  if (town.length) {
    type Walker = { p: Path; d0: number; speed: number; side: number };
    const walkers: Walker[] = [];
    for (const p of town) {
      const n = Math.round(p.len / (light ? 40 : 18));
      for (let i = 0; i < n; i++) walkers.push({ p, d0: rand() * p.len * 2, speed: 1.1 + rand() * 0.6, side: (rand() < 0.5 ? 1 : -1) * (6.2 + rand() * 0.8) });
    }
    const geo = personGeometry();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
    const inst = new THREE.InstancedMesh(geo, mat, walkers.length);
    inst.name = "Overline_Land_People";
    const tint = new THREE.Color();
    walkers.forEach((_, i) => inst.setColorAt(i, tint.setHex(CLOTHES[Math.floor(rand() * CLOTHES.length)])));
    inst.boundingSphere = sphere.clone();
    let last = -1;
    inst.onBeforeRender = () => {
      const t = clock();
      if (t === last) return;
      last = t;
      walkers.forEach((w, i) => {
        const loop = (w.d0 + t * w.speed) % (w.p.len * 2);
        const out = loop < w.p.len;
        const d = out ? loop : w.p.len * 2 - loop;
        const heading = along(w.p, d, w.side, v) + (out ? 0 : Math.PI);
        // a step's bob
        v.y += Math.abs(Math.sin((t * w.speed * Math.PI) / 0.75 + i)) * 0.04 - 0.1;
        m.compose(v, q.setFromAxisAngle(up, heading), one);
        inst.setMatrixAt(i, m);
      });
      inst.instanceMatrix.needsUpdate = true;
    };
    group.add(inst);
    disposers.push(() => {
      geo.dispose();
      mat.dispose();
    });

    // Lamps every 36 m along both sides, their heads lit at night
    const spots: { pos: THREE.Vector3; heading: number }[] = [];
    for (const p of town) for (let d = 10; d < p.len; d += 36) for (const side of [1, -1]) {
      const heading = along(p, d, side * 5.4, v);
      spots.push({ pos: v.clone(), heading: heading + (side > 0 ? -Math.PI / 2 : Math.PI / 2) });
    }
    const poleGeo = lampPoleGeometry();
    const poleMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.5 });
    const poles = new THREE.InstancedMesh(poleGeo, poleMat, spots.length);
    const headGeo = new THREE.BoxGeometry(0.5, 0.18, 0.7).translate(0, 6.85, 1.45);
    const glow = nightGlow(0xffd9a0);
    const heads = new THREE.InstancedMesh(headGeo, glow.material, spots.length);
    spots.forEach((sp, i) => {
      m.compose(sp.pos, q.setFromAxisAngle(up, sp.heading), one);
      poles.setMatrixAt(i, m);
      heads.setMatrixAt(i, m);
    });
    poles.computeBoundingSphere();
    heads.computeBoundingSphere();
    poles.name = "Overline_Land_Lamps";
    heads.name = "Overline_Land_LampHeads";
    group.add(poles, heads);
    glow.add(heads);
    disposers.push(() => {
      poleGeo.dispose();
      poleMat.dispose();
      headGeo.dispose();
      glow.dispose();
    });
  }
  return {
    group,
    dispose: () => disposers.forEach((d) => d()),
  };
}
