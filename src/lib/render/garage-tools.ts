/**
 * The garage's kit in the technicians' hands, working: a wheel gun on its air line (the coiled hose from the gantry
 * down to the gun in a mechanic's hand, sagging as it would), the technical director's tablet (a live screen, the
 * car's umbilical channels on it), a tyre in a tyre technician's hands, and the fuel rig: a cart with its tank, pump,
 * meter and extinguisher, the earth lead clipped to the car, the hose to the nozzle in the fuel technician's hand.
 * Tyre blankets go on the car's wheels while it sits on its stands, each cabled to its controller. Each follows its
 * person (or the car) every frame.
 */
import * as THREE from "three";
import type { PersonRig } from "./crew-people";

export interface Holder {
  object: THREE.Object3D;
  rig: PersonRig;
}

export interface Tool {
  update(timeS: number): void;
  dispose(): void;
}

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();

const mats = {
  gun: new THREE.MeshStandardMaterial({ color: 0x1b1c20, roughness: 0.35, metalness: 0.6 }),
  socket: new THREE.MeshStandardMaterial({ color: 0xb8bec7, roughness: 0.25, metalness: 0.95 }),
  air: new THREE.MeshStandardMaterial({ color: 0x1b4f9c, roughness: 0.45 }),
  fuelHose: new THREE.MeshStandardMaterial({ color: 0x15161a, roughness: 0.55 }),
  earth: new THREE.MeshStandardMaterial({ color: 0x3aa845, roughness: 0.5 }),
  steel: new THREE.MeshStandardMaterial({ color: 0xc4c9d0, roughness: 0.22, metalness: 0.95 }),
  red: new THREE.MeshStandardMaterial({ color: 0xc8202a, roughness: 0.35 }),
  dark: new THREE.MeshStandardMaterial({ color: 0x1a1c21, roughness: 0.5 }),
  yellow: new THREE.MeshStandardMaterial({ color: 0xf2c018, roughness: 0.45 }),
  rubber: new THREE.MeshStandardMaterial({ color: 0x101113, roughness: 0.85 }),
};

/** A hose between two points, sagging: rebuilt as its ends move (a few times a second is enough) */
class Hose {
  readonly mesh: THREE.Mesh;
  private last = -1;
  constructor(private readonly radius: number, material: THREE.Material, private readonly sag = 0.35) {
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
  }
  set(a: THREE.Vector3, b: THREE.Vector3, t: number, every = 1 / 20): void {
    if (this.last >= 0 && t - this.last < every) return;
    this.last = t;
    const d = a.distanceTo(b);
    const m1 = a.clone().lerp(b, 0.33);
    const m2 = a.clone().lerp(b, 0.66);
    const drop = Math.min(0.6, d * this.sag);
    m1.y -= drop * 0.8;
    m2.y -= drop * 0.7;
    const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3([a.clone(), m1, m2, b.clone()]), 24, this.radius, 6, false);
    this.mesh.geometry.dispose();
    this.mesh.geometry = g;
  }
}

/** A wheel gun: body, D-handle, the collar and the hex socket on its nose (along its own -Z) */
function gunMesh(): THREE.Group {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.26, 16), mats.gun);
  body.rotation.x = Math.PI / 2;
  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.03, 16), mats.socket);
  collar.rotation.x = Math.PI / 2;
  collar.position.z = -0.13;
  const socket = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.09, 6), mats.socket);
  socket.rotation.x = Math.PI / 2;
  socket.position.z = -0.19;
  const grip = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.12, 0.04), mats.gun);
  grip.position.set(0, -0.08, 0.06);
  const d = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.011, 6, 14, Math.PI), mats.gun);
  d.position.set(0, 0.03, 0.12);
  d.rotation.y = Math.PI / 2;
  g.add(body, collar, socket, grip, d);
  g.traverse((o) => ((o as THREE.Mesh).castShadow = true));
  return g;
}

/** A person's facing as a quaternion, turned `pitch` down */
function facing(p: Holder, pitch: number): THREE.Quaternion {
  p.object.getWorldQuaternion(_q);
  return _q.clone().multiply(new THREE.Quaternion().setFromEuler(_e.set(pitch, Math.PI, 0)));
}

/** A wheel gun in `p`'s right hand on its air line, the line coming down from `drop` (world, the coil's end) */
export function heldGun(scene: THREE.Object3D, p: Holder, drop: THREE.Vector3): Tool {
  const gun = gunMesh();
  const hose = new Hose(0.011, mats.air, 0.25);
  scene.add(gun, hose.mesh);
  return {
    update(t) {
      const vis = p.object.visible;
      gun.visible = hose.mesh.visible = vis;
      if (!vis) return;
      p.rig.hand("R", _a);
      gun.position.copy(_a);
      gun.quaternion.copy(facing(p, 0.55));
      // the gun's rattle while it works the nut
      const rattle = Math.sin(t * 90) * 0.003 * (Math.sin(t * 0.9) > 0.2 ? 1 : 0);
      gun.position.y += rattle;
      _b.set(0, 0.02, 0.14).applyQuaternion(gun.quaternion).add(gun.position);
      hose.set(drop, _b, t);
    },
    dispose() {
      gun.removeFromParent();
      hose.mesh.removeFromParent();
      hose.mesh.geometry.dispose();
    },
  };
}

/** A tablet held in both hands, its screen a live screen of the room (`screen`'s texture), tagged for a click */
export function heldTablet(scene: THREE.Object3D, p: Holder, screen: THREE.CanvasTexture, screenId: string): Tool {
  const g = new THREE.Group();
  const case_ = new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.19, 0.012), mats.dark);
  const face = new THREE.Mesh(new THREE.PlaneGeometry(0.25, 0.17), new THREE.MeshBasicMaterial({ map: screen, toneMapped: false }));
  face.position.z = 0.007;
  face.userData.screen = screenId;
  g.add(case_, face);
  scene.add(g);
  return {
    update() {
      g.visible = p.object.visible;
      if (!g.visible) return;
      p.rig.hand("L", _a);
      p.rig.hand("R", _b);
      g.position.copy(_a).add(_b).multiplyScalar(0.5);
      // tilted up toward the face, its screen toward the person
      p.object.getWorldQuaternion(_q);
      g.quaternion.copy(_q).multiply(new THREE.Quaternion().setFromEuler(_e.set(-1.0, 0, 0)));
    },
    dispose() {
      g.removeFromParent();
    },
  };
}

/** A tyre held in both hands (a tyre technician at the racks), in a blanket of `blanket` */
export function heldTyre(scene: THREE.Object3D, p: Holder, blanket: THREE.Material): Tool {
  const g = new THREE.Group();
  const t = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.36, 28), mats.rubber);
  t.rotation.z = Math.PI / 2;
  const b = new THREE.Mesh(new THREE.CylinderGeometry(0.368, 0.368, 0.22, 28, 1, true), blanket);
  b.rotation.z = Math.PI / 2;
  g.add(t, b);
  g.traverse((o) => ((o as THREE.Mesh).castShadow = true));
  scene.add(g);
  return {
    update() {
      g.visible = p.object.visible;
      if (!g.visible) return;
      p.rig.hand("L", _a);
      p.rig.hand("R", _b);
      g.position.copy(_a).add(_b).multiplyScalar(0.5);
      p.object.getWorldQuaternion(_q);
      g.quaternion.copy(_q);
      // the tyre stands in front of the body, between the hands
      _b.set(0, -0.05, 0.16).applyQuaternion(_q);
      g.position.add(_b);
    },
    dispose() {
      g.removeFromParent();
    },
  };
}

/**
 * The fuel rig at `at` (world, on the floor; facing `yaw`): its cart, tank, pump with the meter (`meter`'s texture,
 * a live screen), extinguisher, the earth lead to `earthTo` on the car, and the hose to the nozzle in `p`'s right hand
 */
export function fuelRig(scene: THREE.Object3D, at: THREE.Vector3, yaw: number, p: Holder, earthTo: THREE.Vector3, meter: THREE.CanvasTexture, meterId: string): Tool {
  const cart = new THREE.Group();
  cart.position.copy(at);
  cart.rotation.y = yaw;
  scene.add(cart);
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set(x, y, z);
    mesh.castShadow = mesh.receiveShadow = true;
    cart.add(mesh);
    return mesh;
  };
  // the cart: a steel base on castors, a push handle
  add(new THREE.BoxGeometry(0.9, 0.06, 0.6), mats.steel, 0, 0.14, 0);
  for (const [x, z] of [[-0.38, -0.24], [0.38, -0.24], [-0.38, 0.24], [0.38, 0.24]]) {
    const w = add(new THREE.CylinderGeometry(0.05, 0.05, 0.04, 12), mats.rubber, x, 0.05, z);
    w.rotation.z = Math.PI / 2;
  }
  add(new THREE.BoxGeometry(0.03, 0.9, 0.03), mats.steel, -0.44, 0.6, -0.26);
  add(new THREE.BoxGeometry(0.03, 0.9, 0.03), mats.steel, -0.44, 0.6, 0.26);
  add(new THREE.BoxGeometry(0.03, 0.03, 0.55), mats.steel, -0.44, 1.05, 0);
  // the tank: a steel drum with its bands, the fuel's bonded seal, a hazard label
  add(new THREE.CylinderGeometry(0.23, 0.23, 0.82, 24), mats.steel, 0.05, 0.6, 0);
  for (const y of [0.32, 0.6, 0.88]) add(new THREE.CylinderGeometry(0.235, 0.235, 0.025, 24), mats.dark, 0.05, y, 0);
  const label = add(new THREE.PlaneGeometry(0.16, 0.16), mats.yellow, 0.05, 0.62, 0.236);
  label.rotation.z = Math.PI / 4;
  add(new THREE.CylinderGeometry(0.05, 0.05, 0.06, 12), mats.red, 0.05, 1.04, 0);
  // the pump and its meter on the cart's front
  add(new THREE.BoxGeometry(0.22, 0.32, 0.24), mats.dark, 0.32, 0.36, 0);
  const meterBox = add(new THREE.BoxGeometry(0.04, 0.2, 0.3), mats.dark, 0.32, 0.72, 0);
  void meterBox;
  const face = new THREE.Mesh(new THREE.PlaneGeometry(0.28, 0.17), new THREE.MeshBasicMaterial({ map: meter, toneMapped: false }));
  face.position.set(0.343, 0.72, 0);
  face.rotation.y = Math.PI / 2;
  face.userData.screen = meterId;
  cart.add(face);
  // the extinguisher in its bracket at the handle
  add(new THREE.CylinderGeometry(0.06, 0.06, 0.42, 14), mats.red, -0.36, 0.42, 0.18);
  add(new THREE.CylinderGeometry(0.02, 0.02, 0.06, 8), mats.dark, -0.36, 0.66, 0.18);
  // the hose reel
  const reel = add(new THREE.TorusGeometry(0.12, 0.03, 8, 20), mats.fuelHose, -0.2, 0.42, -0.22);
  void reel;
  // the earth lead: from the cart to the car, a clip at its end
  const earth = new Hose(0.005, mats.earth, 0.4);
  const clip = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.02, 0.05), mats.red);
  // the nozzle in the technician's hand
  const nozzle = new THREE.Group();
  const nb = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.08, 0.2), mats.dark);
  const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.16, 10), mats.steel);
  spout.rotation.x = Math.PI / 2;
  spout.position.z = -0.17;
  const lever = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.02, 0.1), mats.yellow);
  lever.position.set(0, -0.05, 0.02);
  nozzle.add(nb, spout, lever);
  const fuel = new Hose(0.017, mats.fuelHose, 0.45);
  scene.add(earth.mesh, clip, nozzle, fuel.mesh);
  const outlet = new THREE.Vector3();
  const earthFrom = new THREE.Vector3();
  return {
    update(t) {
      cart.updateMatrixWorld(true);
      outlet.set(0.36, 0.42, 0.1).applyMatrix4(cart.matrixWorld);
      earthFrom.set(-0.3, 0.18, 0.3).applyMatrix4(cart.matrixWorld);
      earth.set(earthFrom, earthTo, t, 10);
      clip.position.copy(earthTo);
      const vis = p.object.visible;
      nozzle.visible = fuel.mesh.visible = vis;
      if (!vis) return;
      p.rig.hand("R", _a);
      nozzle.position.copy(_a);
      nozzle.quaternion.copy(facing(p, 0.35));
      _b.set(0, 0, 0.1).applyQuaternion(nozzle.quaternion).add(nozzle.position);
      fuel.set(outlet, _b, t);
    },
    dispose() {
      cart.removeFromParent();
      for (const m of [earth.mesh, clip, nozzle, fuel.mesh]) m.removeFromParent();
    },
  };
}

/**
 * Tyre blankets on the car's wheels while it sits on its stands: a cover over the tread and both sidewalls (the rim
 * showing), the blanket's colour, its compound's stripe, and its cable down to the floor toward the controller.
 * `wheels` are the car's wheel objects; each blanket follows its wheel and hides with it
 */
export function carBlankets(scene: THREE.Object3D, wheels: THREE.Object3D[], blanket: THREE.Material, stripe: THREE.Material, cableTo: THREE.Vector3, shown: () => boolean = () => true): Tool {
  const items: { wheel: THREE.Object3D; g: THREE.Group; cable: Hose }[] = [];
  const box = new THREE.Box3();
  for (const w of wheels) {
    w.updateMatrixWorld(true);
    box.setFromObject(w);
    const size = box.getSize(new THREE.Vector3());
    const r = Math.max(size.y, size.z) / 2 + 0.008;
    const width = size.x + 0.01;
    const g = new THREE.Group();
    const tread = new THREE.Mesh(new THREE.CylinderGeometry(r, r, width, 32, 1, true), blanket);
    tread.rotation.z = Math.PI / 2;
    const band = new THREE.Mesh(new THREE.CylinderGeometry(r + 0.003, r + 0.003, width * 0.14, 32, 1, true), stripe);
    band.rotation.z = Math.PI / 2;
    g.add(tread, band);
    for (const sx of [-1, 1]) {
      const side = new THREE.Mesh(new THREE.RingGeometry(r * 0.66, r, 32), blanket);
      side.rotation.y = sx * (Math.PI / 2);
      side.position.x = (sx * width) / 2;
      g.add(side);
    }
    g.traverse((o) => ((o as THREE.Mesh).castShadow = true));
    g.position.copy(box.getCenter(new THREE.Vector3()));
    scene.add(g);
    const cable = new Hose(0.008, mats.dark, 0.2);
    scene.add(cable.mesh);
    items.push({ wheel: w, g, cable });
  }
  const from = new THREE.Vector3();
  return {
    update(t) {
      for (const it of items) {
        let vis = it.wheel.visible && shown();
        for (let o: THREE.Object3D | null = it.wheel; o && vis; o = o.parent) vis = o.visible;
        it.g.visible = it.cable.mesh.visible = vis;
        if (!vis) continue;
        from.copy(it.g.position).add(_a.set(0, -0.25, 0));
        it.cable.set(from, cableTo, t, 5);
      }
    },
    dispose() {
      for (const it of items) {
        it.g.removeFromParent();
        it.cable.mesh.removeFromParent();
      }
    },
  };
}
