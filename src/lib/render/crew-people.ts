/**
 * Overline's people (scripts/crew-models/build_crew.py: MakeHuman's CC0 body, skeleton and weights): loading the
 * models, dressing them in a team's colours, and posing their skeletons.
 *
 * A model's clothes texture is a set of masks (R: the team's colour, G: dark trim, B: white; skin where they add to
 * nothing); `teamClothes`
 * turns it into the team's kit once per team and model, with a woven fabric's fine normal detail, and gives the
 * helmet's shell the team's colour. The models are shared: a person is a clone with its own skeleton.
 */
import * as THREE from "three";
import type { Pose } from "./pit-crew-rig";
import { withBasePath } from "@/lib/base-path";

const DARK_HEX = "#15171c";
const WHITE_HEX = "#f1f2f4";
const SKIN = [new THREE.Color(0x6b4430), new THREE.Color(0x8d5a3b), new THREE.Color(0xc68e6b), new THREE.Color(0xe0b49a)];

const kitCache = new Map<string, THREE.Texture>();
let fabric: THREE.Texture | null = null;

/** A woven fabric's fine relief as a normal map: two crossed ribs with a little noise, tiled */
function fabricNormal(): THREE.Texture | null {
  if (fabric) return fabric;
  if (typeof document === "undefined") return null;
  const n = 128;
  const c = document.createElement("canvas");
  c.width = c.height = n;
  const ctx = c.getContext("2d")!;
  const img = ctx.createImageData(n, n);
  let seed = 7;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const nx = Math.sin((x / n) * Math.PI * 64) * 0.35 + (rnd() - 0.5) * 0.18;
      const ny = Math.sin((y / n) * Math.PI * 64 + 1.3) * 0.35 + (rnd() - 0.5) * 0.18;
      const i = (y * n + x) * 4;
      img.data[i] = 128 + nx * 60;
      img.data[i + 1] = 128 + ny * 60;
      img.data[i + 2] = 255;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  fabric = new THREE.CanvasTexture(c);
  fabric.wrapS = fabric.wrapT = THREE.RepeatWrapping;
  fabric.repeat.set(24, 24);
  return fabric;
}

/** The team's kit from a model's masks: the team's colour, dark trim, white, and skin `skinTone` (0..3) where none */
function kitTexture(mask: THREE.Texture, kit: SuitColours, skinTone: number): THREE.Texture {
  const key = `${mask.uuid}|${kit.primary}|${kit.secondary}|${kit.tertiary}|${skinTone}`;
  const hit = kitCache.get(key);
  if (hit) return hit;
  const src = mask.image as CanvasImageSource & { width: number; height: number };
  const c = document.createElement("canvas");
  c.width = src.width;
  c.height = src.height;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(src, 0, 0);
  const img = ctx.getImageData(0, 0, c.width, c.height);
  const team = new THREE.Color(kit.primary);
  const panel = new THREE.Color(kit.secondary);
  const stripe = new THREE.Color(kit.tertiary);
  const skin = SKIN[Math.max(0, Math.min(3, skinTone))];
  // sRGB bytes: the colours mixed in linear light, written back as sRGB
  const lin = (col: THREE.Color) => [col.r, col.g, col.b];
  const T = lin(team.clone().convertSRGBToLinear());
  const D = lin(panel.convertSRGBToLinear());
  const Wt = lin(stripe.convertSRGBToLinear());
  const S = lin(skin.clone().convertSRGBToLinear());
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i] / 255, g = d[i + 1] / 255, b = d[i + 2] / 255;
    const a = Math.max(0, 1 - r - g - b);
    // the skin's shading from the alpha (0.5..1 → 0..1): pores, sockets, lips, stubble; darker shades warmer
    const sh = d[i + 3] >= 128 ? Math.min(1, (d[i + 3] / 255 - 0.5) * 2) : 1;
    const warm = 1 - sh;
    for (let k = 0; k < 3; k++) {
      const tint = k === 0 ? 1 + warm * 0.35 : 1 - warm * 0.12;
      const v = r * T[k] + g * D[k] + b * Wt[k] + a * S[k] * (0.55 + 0.45 * sh) * tint;
      d[i + k] = Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055));
    }
    d[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = mask.flipY;
  tex.anisotropy = 4;
  kitCache.set(key, tex);
  return tex;
}

/** A suit's colours: its main colour (the mask's red), the panels (green), the stripes and trim (blue), the helmet */
export interface SuitColours {
  primary: string;
  secondary: string;
  tertiary: string;
  helmet: string;
}

/** A team colour's suit: the colour, dark panels, white trim (as a crew was always dressed) */
export const suitOf = (colour: string): SuitColours => ({ primary: colour, secondary: DARK_HEX, tertiary: WHITE_HEX, helmet: colour });

/**
 * Gloves and boots: the suit's hands and feet darkened to black race gloves and boots, by how much each vertex follows the wrist, palm and finger
 * bones (a soft cuff where the wrist's weight fades up the forearm). Kept on the geometry, made once per model
 */
function gloveShade(mesh: THREE.SkinnedMesh): boolean {
  const geo = mesh.geometry as THREE.BufferGeometry;
  if (geo.userData.gloves !== undefined) return geo.userData.gloves as boolean;
  const idx = geo.getAttribute("skinIndex");
  const wgt = geo.getAttribute("skinWeight");
  const bones = mesh.skeleton?.bones ?? [];
  if (!idx || !wgt || !bones.length) return (geo.userData.gloves = false);
  // the hands (gloves) and the feet (boots)
  const hand = bones.map((b) => /wrist|finger|metacarpal|hand|thumb|foot|toe/i.test(b.name));
  if (!hand.some(Boolean)) return (geo.userData.gloves = false);
  const n = idx.count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    let w = 0;
    for (let k = 0; k < 4; k++) if (hand[idx.getComponent(i, k)]) w += wgt.getComponent(i, k);
    // full weight on the hand bones: a glove; a soft step at the cuff
    const g = Math.min(1, Math.max(0, (w - 0.35) / 0.4));
    const v = 1 - g * 0.9;
    col[i * 3] = v;
    col[i * 3 + 1] = v;
    col[i * 3 + 2] = v * 1.02;
  }
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  return (geo.userData.gloves = true);
}

/** Dresses a person model (or a clone) in a team's colours, or a team kit's */
export function teamClothes(person: THREE.Object3D, colourOrKit: string | SuitColours, skinTone = 1): void {
  const kit = typeof colourOrKit === "string" ? suitOf(colourOrKit) : colourOrKit;
  person.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const mat = m.material as THREE.MeshStandardMaterial;
    if (!mat?.isMeshStandardMaterial) return;
    if (mat.name.endsWith("-clothes") && mat.map) {
      const own = mat.clone();
      own.map = kitTexture(mat.userData.mask ?? mat.map, kit, skinTone);
      own.userData.mask = mat.userData.mask ?? mat.map;
      own.normalMap = fabricNormal();
      own.normalScale = new THREE.Vector2(0.35, 0.35);
      own.roughness = 0.78;
      own.metalness = 0;
      if ((m as THREE.SkinnedMesh).isSkinnedMesh && gloveShade(m as THREE.SkinnedMesh)) own.vertexColors = true;
      m.material = own;
    } else if (mat.name === "helmet") {
      const own = mat.clone();
      own.color.set(kit.helmet);
      own.roughness = 0.16;
      own.metalness = 0.15;
      m.material = own;
    }
  });
}

// ── Posing ──


/** The bones a pose moves, and the bone each points at (its direction at rest) */
const AIMS = {
  "upperarm01.L": "lowerarm01.L",
  "lowerarm01.L": "wrist.L",
  "upperarm01.R": "lowerarm01.R",
  "lowerarm01.R": "wrist.R",
  "upperleg01.L": "lowerleg01.L",
  "lowerleg01.L": "foot.L",
  "upperleg01.R": "lowerleg01.R",
  "lowerleg01.R": "foot.R",
} as const;

const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _e = new THREE.Euler();
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const DOWN = new THREE.Vector3(0, -1, 0);

/**
 * One person's skeleton posed from a `Pose` (render/pit-crew-rig.ts): the torso leans and twists from the hips, the
 * head nods, each arm and leg segment is aimed where the pose's joint angles point it (a swing from its rest direction,
 * so the skeleton's own bone rolls do not matter), the feet are kept level, and the body is lowered to the pose's hip
 * height. The person's own root (position, yaw) is the caller's.
 */
export class PersonRig {
  private readonly bones = new Map<string, THREE.Bone>();
  /** Each bone's world rotation and aim at rest, in the model's own frame */
  private readonly restQ = new Map<string, THREE.Quaternion>();
  private readonly restDir = new Map<string, THREE.Vector3>();
  private readonly rootRestY: number;
  private readonly hipRestH: number;
  private readonly modelQ = new THREE.Quaternion();

  constructor(readonly object: THREE.Object3D) {
    object.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(object.matrixWorld).invert();
    const invQ = new THREE.Quaternion();
    object.getWorldQuaternion(invQ).invert();
    // (by the skeleton's own names: the glTF loader strips their dots, upperleg01.L arrives as upperleg01L)
    object.traverse((o) => {
      if ((o as THREE.Bone).isBone) this.bones.set(o.name.replace(/\./g, ""), o as THREE.Bone);
    });
    const wpos = (b: THREE.Bone, out: THREE.Vector3) => b.getWorldPosition(out).applyMatrix4(inv);
    for (const [name, b] of this.bones) this.restQ.set(name, b.getWorldQuaternion(new THREE.Quaternion()).premultiply(invQ));
    for (const [bone, tip] of Object.entries(AIMS)) {
      const a = this.bone(bone);
      const t = this.bone(tip);
      if (a && t) this.restDir.set(bone.replace(/\./g, ""), wpos(t, new THREE.Vector3()).sub(wpos(a, new THREE.Vector3())).normalize());
    }
    const root = this.bone("root");
    this.rootRestY = root ? root.position.y : 0;
    const hip = this.bone("upperleg01.L");
    this.hipRestH = hip ? wpos(hip, new THREE.Vector3()).y : 0.95;
  }

  /** Sets bone `name`'s world rotation to `modelQ · w` (w in the model's frame) */
  private bone(name: string): THREE.Bone | undefined {
    return this.bones.get(name.replace(/\./g, ""));
  }

  private setWorld(name: string, w: THREE.Quaternion): void {
    const b = this.bone(name);
    if (!b || !b.parent) return;
    b.parent.getWorldQuaternion(_q2);
    b.quaternion.copy(_q2.invert().multiply(_q.copy(this.modelQ).multiply(w)));
    b.updateMatrixWorld(true);
  }

  private aim(name: string, dirModel: THREE.Vector3): void {
    const key = name.replace(/\./g, "");
    const rest = this.restQ.get(key);
    const d0 = this.restDir.get(key);
    if (!rest || !d0) return;
    const swing = new THREE.Quaternion().setFromUnitVectors(d0, dirModel);
    this.setWorld(name, swing.multiply(rest));
  }

  /** Curls the fingers into a grip (0: open, 1: a fist round a handle) */
  private curl(grip: number): void {
    for (const s of ["L", "R"]) {
      for (let f = 1; f <= 5; f++) {
        for (let k = 1; k <= 3; k++) {
          const b = this.bones.get(`finger${f}-${k}${s}`);
          const rest = this.fingerRest.get(`finger${f}-${k}${s}`);
          if (!b || !rest) continue;
          const amount = (f === 1 ? 0.35 : k === 1 ? 0.85 : 1.0) * grip;
          b.quaternion.copy(rest).multiply(_q2.setFromAxisAngle(_v.set(1, 0, 0), amount));
        }
      }
    }
  }

  private readonly fingerRest = new Map<string, THREE.Quaternion>();

  /** Where a hand holds things (world): a little past the wrist, along the forearm. After `apply` */
  hand(side: "L" | "R", out: THREE.Vector3): THREE.Vector3 {
    const w = this.bone(`wrist.${side}`);
    const e = this.bone(`lowerarm01.${side}`);
    if (!w) return out.set(0, -100, 0);
    w.getWorldPosition(out);
    if (e) {
      e.getWorldPosition(_v2);
      _v.copy(out).sub(_v2);
      const len = _v.length();
      if (len > 1e-4) out.addScaledVector(_v, 0.085 / len);
    }
    return out;
  }

  apply(p: Pose, grip = 0.25): void {
    if (this.fingerRest.size === 0) for (const [n, b] of this.bones) if (n.startsWith("finger")) this.fingerRest.set(n, b.quaternion.clone());
    const obj = this.object;
    obj.updateMatrixWorld(true);
    obj.getWorldQuaternion(this.modelQ);
    // the hips' height: the whole skeleton lowered from its rest
    const root = this.bone("root");
    if (root) {
      root.position.y = this.rootRestY + (p.hipH - this.hipRestH) / Math.max(1e-6, obj.scale.y);
      root.updateMatrixWorld(true);
    }
    // torso from the hips: lean forward (+X), twist about up
    const torsoQ = new THREE.Quaternion().setFromEuler(_e.set(p.lean, p.twist, 0, "YXZ"));
    const spine = this.restQ.get("spine05");
    if (spine) this.setWorld("spine05", torsoQ.clone().multiply(spine));
    const neck = this.restQ.get("neck01");
    if (neck) this.setWorld("neck01", torsoQ.clone().multiply(_q2.setFromEuler(_e.set(p.nod, p.look ?? 0, 0, "YXZ"))).multiply(neck));
    // arms in the torso's frame: hanging down, raised forward by `arm`, out by `out`, the elbow bending forward
    for (const side of [1, -1] as const) {
      const s = side > 0 ? "L" : "R";
      const fwd = side > 0 ? p.lArm : p.rArm;
      const out = side > 0 ? p.lOut : p.rOut;
      const elbow = side > 0 ? p.lElbow : p.rElbow;
      const upperQ = new THREE.Quaternion().setFromEuler(_e.set(-fwd, 0, side * out, "XYZ"));
      const upperDir = _v.copy(DOWN).applyQuaternion(upperQ).applyQuaternion(torsoQ);
      this.aim(`upperarm01.${s}`, upperDir.clone());
      const foreQ = upperQ.clone().multiply(_q2.setFromEuler(_e.set(-elbow, 0, 0)));
      this.aim(`lowerarm01.${s}`, _v2.copy(DOWN).applyQuaternion(foreQ).applyQuaternion(torsoQ).clone());
      // legs from the hips: the thigh forward by `hip`, the shin back by `knee`; the foot level
      const hip = side > 0 ? p.lHip : p.rHip;
      const knee = side > 0 ? p.lKnee : p.rKnee;
      const thighQ = new THREE.Quaternion().setFromEuler(_e.set(-hip, 0, side * 0.03, "XYZ"));
      this.aim(`upperleg01.${s}`, _v.copy(DOWN).applyQuaternion(thighQ).clone());
      const shinQ = thighQ.clone().multiply(_q2.setFromEuler(_e.set(knee, 0, 0)));
      this.aim(`lowerleg01.${s}`, _v2.copy(DOWN).applyQuaternion(shinQ).clone());
      const foot = this.restQ.get(`foot${s}`);
      if (foot) this.setWorld(`foot.${s}`, foot);
    }
    this.curl(grip);
    obj.updateMatrixWorld(true);
  }
}

// ── Loading ──

/** The pit crews' people: two builds, alternated through a crew */
export const CREW_MODEL_URLS = ["/models/crew/crew-a.glb", "/models/crew/crew-b.glb"];

let crewModels: Promise<THREE.Object3D[]> | null = null;

/** The crew models, loaded once (null on a failure: the crews then stay the home-made figures) */
export function loadCrewModels(): Promise<THREE.Object3D[]> {
  if (!crewModels) {
    crewModels = import("three/examples/jsm/loaders/GLTFLoader.js").then(({ GLTFLoader }) => {
      const loader = new GLTFLoader();
      return Promise.all(
        CREW_MODEL_URLS.map(
          (u) =>
            new Promise<THREE.Object3D>((res, rej) =>
              loader.load(
                withBasePath(u),
                (g) => {
                  g.scene.traverse((o) => {
                    const m = o as THREE.Mesh;
                    if (m.isMesh) {
                      m.castShadow = true;
                      m.receiveShadow = true;
                      m.frustumCulled = false;
                    }
                  });
                  res(g.scene);
                },
                undefined,
                rej
              )
            )
        )
      );
    });
  }
  return crewModels;
}

const personModels = new Map<string, Promise<THREE.Object3D>>();

/** One of the people models by name (crew-a, crew-b, mech-a, staff-m, staff-f), loaded once */
export function loadPersonModel(name: string): Promise<THREE.Object3D> {
  let p = personModels.get(name);
  if (!p) {
    p = import("three/examples/jsm/loaders/GLTFLoader.js").then(
      ({ GLTFLoader }) =>
        new Promise<THREE.Object3D>((res, rej) =>
          new GLTFLoader().load(
            withBasePath(`/models/crew/${name}.glb`),
            (g) => {
              g.scene.traverse((o) => {
                const m = o as THREE.Mesh;
                if (m.isMesh) {
                  m.castShadow = m.receiveShadow = true;
                  m.frustumCulled = false;
                }
              });
              res(g.scene);
            },
            undefined,
            rej
          )
        )
    );
    personModels.set(name, p);
  }
  return p;
}

/** A person of its own: a clone of `model` with its own skeleton, and the rig that poses it */
export async function makePerson(model: THREE.Object3D): Promise<{ object: THREE.Object3D; rig: PersonRig }> {
  const { clone } = await import("three/examples/jsm/utils/SkeletonUtils.js");
  const object = clone(model);
  return { object, rig: new PersonRig(object) };
}
