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
const SKIN = [new THREE.Color(0x7a4c33), new THREE.Color(0x8d5a3b), new THREE.Color(0xc68e6b), new THREE.Color(0xe0b49a)];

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

/** Hair colours, by skin tone (darker tones' hair black-brown, the lightest's a mid brown) */
const HAIR = [new THREE.Color(0x120d0a), new THREE.Color(0x17110d), new THREE.Color(0x231710), new THREE.Color(0x3b281a)];

/**
 * The team's kit from a model's masks: the team's colour, dark trim, white, and skin `skinTone` (0..3) where none.
 * Hair and brows come coded in the green channel below the trim's full 1 (0.5 + 0.45 × how much hair) and are drawn in
 * the person's own hair colour over their skin, never in a team's colour. The alpha marks skin (200) from cloth (255)
 * for the material, which gives skin its own surface
 */
function kitTexture(mask: THREE.Texture, kit: SuitColours, skinTone: number): THREE.Texture {
  const key = `${mask.uuid}|${kit.primary}|${kit.secondary}|${kit.tertiary}|${skinTone}|h2`;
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
  const H = lin(HAIR[Math.max(0, Math.min(3, skinTone))].clone().convertSRGBToLinear());
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const hairCoded = d[i] < 14 && d[i + 2] < 14 && d[i + 1] >= 118 && d[i + 1] <= 248;
    const r = d[i] / 255, b = d[i + 2] / 255;
    const g = hairCoded ? 0 : d[i + 1] / 255;
    const hair = hairCoded ? Math.min(1, Math.max(0, (d[i + 1] / 255 - 0.5) / 0.45)) : 0;
    const a = Math.max(0, 1 - r - g - b);
    // the skin's shading from the alpha (0.5..1 → 0..1): pores, sockets, lips, stubble, lash line; darker shades warmer
    const sh = d[i + 3] >= 128 ? Math.min(1, (d[i + 3] / 255 - 0.5) * 2) : 1;
    const warm = 1 - sh;
    for (let k = 0; k < 3; k++) {
      const tint = k === 0 ? 1 + warm * 0.35 : 1 - warm * 0.12;
      const skinV = S[k] * (0.55 + 0.45 * sh) * tint;
      const v = r * T[k] + g * D[k] + b * Wt[k] + a * (skinV * (1 - hair) + H[k] * (0.7 + 0.3 * sh) * hair);
      d[i + k] = Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055));
    }
    d[i + 3] = 255 - Math.round(55 * Math.min(1, a));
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
      skinSurface(own);
      m.material = own;
    } else if (mat.name === "eyelid") {
      m.material = lidFor(skinTone);
    } else if (mat.name.startsWith("hair")) {
      m.material = hairMaterial(skinTone);
    } else if (mat.name.startsWith("eye-iris")) {
      const own = mat.clone();
      own.color.set(skinTone >= 3 ? 0x4a2f1a : 0x2e1c0e);
      own.roughness = 0.05;
      own.envMapIntensity = 1.4;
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

/**
 * Skin its own surface on the one clothes material: where the texture's alpha marks skin, the fabric's weave is taken
 * off the normal, the surface is smoother (0.5, a little sheen on the brow and cheeks), and a faint warm glow stands
 * for the light skin scatters under its surface, so a face in shadow is still a face
 */
function skinSurface(mat: THREE.MeshStandardMaterial): void {
  mat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
        float skinK = 0.0;
        #ifdef USE_MAP
          skinK = clamp((1.0 - sampledDiffuseColor.a) / 0.2157, 0.0, 1.0);
        #endif
        diffuseColor.a = 1.0;`
      )
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\n roughnessFactor = mix(roughnessFactor, 0.5, skinK);")
      .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\n normal = normalize(mix(normal, nonPerturbedNormal, skinK));")
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.8, 0.68) * skinK * 0.16;");
  };
  mat.customProgramCacheKey = () => "overline-skin-2";
}

const hairMats = new Map<number, THREE.MeshStandardMaterial>();
let strandMaps: { map: THREE.Texture; normal: THREE.Texture } | null = null;

/** A crop's strands, running along the hair shell's V (up the head): colour streaks and their relief */
function strandTextures(): { map: THREE.Texture; normal: THREE.Texture } | null {
  if (strandMaps) return strandMaps;
  if (typeof document === "undefined") return null;
  const w = 256, h = 64;
  const col = document.createElement("canvas");
  const nrm = document.createElement("canvas");
  col.width = nrm.width = w;
  col.height = nrm.height = h;
  const c1 = col.getContext("2d")!;
  const c2 = nrm.getContext("2d")!;
  const ci = c1.createImageData(w, h);
  const ni = c2.createImageData(w, h);
  let seed = 11;
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  // each column a strand: its own brightness, a slow wave along it
  const lum = Array.from({ length: w }, () => 0.72 + rnd() * 0.5);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = lum[x] * (0.92 + 0.08 * Math.sin((y / h) * Math.PI * 6 + x * 0.7));
      const i = (y * w + x) * 4;
      ci.data[i] = ci.data[i + 1] = ci.data[i + 2] = Math.min(255, 200 * v);
      ci.data[i + 3] = 255;
      const dx = (lum[(x + 1) % w] - lum[(x + w - 1) % w]) * 0.9;
      ni.data[i] = 128 + Math.max(-110, Math.min(110, dx * 140));
      ni.data[i + 1] = 128;
      ni.data[i + 2] = 255;
      ni.data[i + 3] = 255;
    }
  }
  c1.putImageData(ci, 0, 0);
  c2.putImageData(ni, 0, 0);
  const map = new THREE.CanvasTexture(col);
  map.colorSpace = THREE.SRGBColorSpace;
  const normal = new THREE.CanvasTexture(nrm);
  for (const t of [map, normal]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(6, 1);
    t.anisotropy = 4;
  }
  strandMaps = { map, normal };
  return strandMaps;
}

/** The hair shell's material for a skin tone: the person's hair colour, strands with a soft sheen */
function hairMaterial(skinTone: number): THREE.MeshStandardMaterial {
  const t = Math.max(0, Math.min(3, skinTone));
  let m = hairMats.get(t);
  if (!m) {
    const tex = strandTextures();
    m = new THREE.MeshStandardMaterial({ name: "hair", color: HAIR[t].clone().multiplyScalar(1.35), roughness: 0.48, metalness: 0 });
    if (tex) {
      m.map = tex.map;
      m.normalMap = tex.normal;
      m.normalScale = new THREE.Vector2(0.6, 0.6);
    }
    hairMats.set(t, m);
  }
  return m;
}

// ── Faces ──

/**
 * A face's life, on the face bones MakeHuman's skeleton carries (eyes, lids, jaw, brows): the eyes look where the head
 * looks and at what holds their attention, with the small quick jumps eyes make (saccades); the upper lids follow the
 * eyes' pitch and blink every few seconds (now and then twice); the jaw moves with speech; the brows lift a little on a
 * greeting. Each bone turns from its rest in the model's frame (`D = rest⁻¹ · R · rest`), so its own roll does not matter
 */
export class FaceRig {
  private readonly rest = new Map<THREE.Bone, { local: THREE.Quaternion; model: THREE.Quaternion; pos: THREE.Vector3; parentModel: THREE.Quaternion }>();
  private eyes: THREE.Bone[] = [];
  private upper: THREE.Bone[] = [];
  private lower: THREE.Bone[] = [];
  private jaw: THREE.Bone | null = null;
  private brows: THREE.Bone[] = [];
  private head: THREE.Bone | null = null;
  private last = 0;
  private time = Math.random() * 10;
  private nextBlink = 1 + Math.random() * 3;
  private blinkAt = -1;
  private twice = false;
  private sacc = new THREE.Vector2();
  private nextSacc = 0.5;
  private gaze = new THREE.Vector2();
  private speak = 0;
  private speakPhase = Math.random() * 10;
  private browUp = 0;
  /** A point (world) the eyes are drawn to, or null: they look ahead with the head */
  target: THREE.Vector3 | null = null;
  /** 0..1: how much the person is speaking */
  talking = 0;

  constructor(private readonly root: THREE.Object3D, restModel: (name: string) => THREE.Quaternion | undefined, bone: (name: string) => THREE.Bone | undefined) {
    const take = (name: string) => {
      const b = bone(name);
      const m = restModel(name);
      const pm = b?.parent && (b.parent as THREE.Bone).isBone ? restModel(b.parent.name) : undefined;
      if (b && m) this.rest.set(b, { local: b.quaternion.clone(), model: m.clone(), pos: b.position.clone(), parentModel: (pm ?? m).clone() });
      return b && m ? b : undefined;
    };
    this.head = bone("head") ?? null;
    this.eyes = ["eye.L", "eye.R"].map(take).filter((b): b is THREE.Bone => !!b);
    this.upper = ["orbicularis03.L", "orbicularis03.R"].map(take).filter((b): b is THREE.Bone => !!b);
    this.lower = ["orbicularis04.L", "orbicularis04.R"].map(take).filter((b): b is THREE.Bone => !!b);
    this.jaw = take("jaw") ?? null;
    this.brows = ["oculi01.L", "oculi01.R"].map(take).filter((b): b is THREE.Bone => !!b);
    this.headRest = restModel("head")?.clone() ?? null;
    if (this.head) this.makeLids(this.head);
  }

  private lids: { upper: THREE.Object3D; lower: THREE.Object3D }[] = [];

  /** Whether the model has eyes to show (the crew under helmets have none) */
  get hasEyes(): boolean {
    return this.lids.length === 2;
  }

  /**
   * The eyelids: a thin shell of skin round each eyeball's front, on the head (MakeHuman's lid bones move too few of a
   * game mesh's vertices to close an eye). The upper lid rests over the top of the iris and sweeps down to close; the
   * lower rises a little to meet it; a dark lash line along each edge. Hidden under the skin but for the opening
   */
  private makeLids(head: THREE.Bone): void {
    this.root.updateMatrixWorld(true);
    const qHead = head.getWorldQuaternion(new THREE.Quaternion()).invert();
    const qRoot = this.root.getWorldQuaternion(new THREE.Quaternion());
    for (const side of ["L", "R"]) {
      // the eye's pieces (white, iris, pupil: the loader makes a group of them, its name perhaps suffixed)
      const box = new THREE.Box3();
      this.root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh && new RegExp(`^eye${side}(_\\d+)?$`).test(m.parent?.name ?? "")) box.expandByObject(m);
      });
      if (box.isEmpty()) continue;
      const centre = box.getCenter(new THREE.Vector3());
      const size = box.getSize(new THREE.Vector3());
      const r = (Math.max(size.x, size.y, size.z) / 2) * 1.07;
      const make = (t0: number, t1: number, edgeAt: number) => {
        const g = new THREE.SphereGeometry(r, 22, 10, 0, Math.PI, t0, t1 - t0);
        const pos = g.getAttribute("position");
        const col = new Float32Array(pos.count * 3);
        for (let i = 0; i < pos.count; i++) {
          const th = Math.acos(Math.max(-1, Math.min(1, pos.getY(i) / r)));
          const lash = Math.max(0, 1 - Math.abs(th - edgeAt) / 0.16);
          const v = 1 - lash * 0.8;
          col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = v;
        }
        g.setAttribute("color", new THREE.BufferAttribute(col, 3));
        const m = new THREE.Mesh(g, lidMaterial);
        m.castShadow = false;
        m.frustumCulled = false;
        const pivot = new THREE.Group();
        pivot.name = `lid-${side}`;
        pivot.position.copy(head.worldToLocal(centre.clone()));
        pivot.quaternion.copy(qHead).multiply(qRoot);
        const turn = new THREE.Group();
        turn.add(m);
        pivot.add(turn);
        head.add(pivot);
        return turn;
      };
      this.lids.push({ upper: make(0, 1.13, 1.13), lower: make(1.98, Math.PI, 1.98) });
    }
  }
  private headRest: THREE.Quaternion | null;

  get usable(): boolean {
    return this.eyes.length === 2 && !!this.head && !!this.headRest;
  }

  /** A greeting: the brows lift and settle */
  greet(): void {
    this.browUp = 1;
  }

  private turn(b: THREE.Bone, rx: number, ry: number): void {
    const r = this.rest.get(b);
    if (!r) return;
    const R = _fq.setFromEuler(_fe.set(rx, ry, 0, "YXZ"));
    // D = rest⁻¹ · R · rest
    _fq2.copy(r.model).invert().multiply(R).multiply(r.model);
    b.quaternion.copy(r.local).multiply(_fq2);
  }

  private shift(b: THREE.Bone, up: number): void {
    const r = this.rest.get(b);
    if (!r) return;
    // a lift in the model's frame, into the parent's
    _fv.set(0, up, 0).applyQuaternion(_fq.copy(r.parentModel).invert());
    b.position.copy(r.pos).add(_fv);
  }

  /** After the body is posed (its matrices current): moves the face, and updates the face bones' matrices */
  update(): void {
    if (!this.usable) return;
    const now = typeof performance !== "undefined" ? performance.now() / 1000 : 0;
    const dt = this.last ? Math.min(0.1, Math.max(0, now - this.last)) : 0.016;
    this.last = now;
    this.time += dt;
    // where the eyes want to look, in the head's rest frame (the model's +Z forward)
    let yaw = 0, pitch = 0.05;
    if (this.target && this.head) {
      this.head.getWorldQuaternion(_fq);
      this.head.getWorldPosition(_fv);
      _fv2.copy(this.target).sub(_fv).normalize().applyQuaternion(_fq.invert()).applyQuaternion(this.headRest!);
      if (_fv2.z > 0.15) {
        yaw = Math.max(-0.55, Math.min(0.55, Math.atan2(_fv2.x, _fv2.z)));
        pitch = Math.max(-0.35, Math.min(0.4, Math.atan2(-_fv2.y, Math.hypot(_fv2.x, _fv2.z))));
      }
    }
    // saccades: small quick jumps, held a moment
    this.nextSacc -= dt;
    if (this.nextSacc <= 0) {
      const wide = this.target ? 0.05 : 0.14;
      this.sacc.set((Math.random() - 0.5) * wide * 2, (Math.random() - 0.5) * wide);
      this.nextSacc = 0.35 + Math.random() * (this.target ? 1.2 : 2.2);
    }
    const goalX = yaw + this.sacc.x, goalY = pitch + this.sacc.y;
    // eyes move fast (a jump in ~50 ms)
    const k = Math.min(1, dt * 22);
    this.gaze.x += (goalX - this.gaze.x) * k;
    this.gaze.y += (goalY - this.gaze.y) * k;
    for (const e of this.eyes) this.turn(e, this.gaze.y, this.gaze.x);
    // blinks: closed fast, open slower; a few double; a blink also comes with a big eye jump
    this.nextBlink -= dt;
    if (this.nextBlink <= 0 && this.blinkAt < 0) {
      this.blinkAt = 0;
      this.twice = Math.random() < 0.18;
      this.nextBlink = 2 + Math.random() * 4.5;
    }
    let shut = 0;
    if (this.blinkAt >= 0) {
      this.blinkAt += dt;
      const t = this.blinkAt;
      shut = t < 0.06 ? t / 0.06 : t < 0.09 ? 1 : Math.max(0, 1 - (t - 0.09) / 0.12);
      if (t > 0.21) {
        if (this.twice) {
          this.twice = false;
          this.blinkAt = 0;
        } else this.blinkAt = -1;
      }
    }
    // review only: a lid state held from outside
    const held = (globalThis as { __lcFaceShut?: number }).__lcFaceShut;
    if (typeof held === "number") shut = held;
    // the upper lid rides with the eye's pitch, and closes over it
    const lidFollow = this.gaze.y * 0.6;
    for (const l of this.lids) {
      l.upper.rotation.x = Math.max(-0.25, lidFollow) + shut * (0.81 - Math.max(0, lidFollow));
      l.lower.rotation.x = lidFollow * 0.2 - shut * 0.12;
      l.upper.updateMatrixWorld(true);
      l.lower.updateMatrixWorld(true);
    }
    // speech: the jaw opens and closes with the syllables
    this.speak += ((this.talking > 0 ? 1 : 0) - this.speak) * Math.min(1, dt * 6);
    if (this.jaw) {
      this.speakPhase += dt * (5.5 + Math.sin(this.time * 1.3) * 1.5);
      const syl = Math.max(0, Math.sin(this.speakPhase)) * (0.6 + 0.4 * Math.sin(this.speakPhase * 0.37 + 1));
      this.turn(this.jaw, 0.015 + this.speak * this.talking * syl * 0.13, 0);
    }
    // brows: a lift on a greeting, and a little with speech
    this.browUp = Math.max(0, this.browUp - dt * 0.8);
    const lift = Math.sin(Math.min(1, this.browUp) * Math.PI) * 0.0035 + this.speak * this.talking * 0.0008 * (1 + Math.sin(this.speakPhase * 0.21));
    for (const b of this.brows) this.shift(b, lift);
    for (const b of [...this.eyes, ...this.brows]) b.updateMatrixWorld(true);
    this.jaw?.updateMatrixWorld(true);
  }
}
const lidMaterial = new THREE.MeshStandardMaterial({ name: "eyelid", color: 0x8d5a3b, roughness: 0.5, metalness: 0, vertexColors: true });
const lidMats = new Map<number, THREE.MeshStandardMaterial>();
function lidFor(tone: number): THREE.MeshStandardMaterial {
  const t = Math.max(0, Math.min(3, tone));
  let m = lidMats.get(t);
  if (!m) {
    m = lidMaterial.clone();
    // the face texture's own skin: its shading (about 0.8) and the warmth it gives a darker shade
    m.color.copy(SKIN[t]).multiply(new THREE.Color(0.6, 0.46, 0.4));
    m.emissive.copy(SKIN[t]).multiplyScalar(0.05);
    lidMats.set(t, m);
  }
  return m;
}
const _fq = new THREE.Quaternion();
const _fq2 = new THREE.Quaternion();
const _fe = new THREE.Euler();
const _fv = new THREE.Vector3();
const _fv2 = new THREE.Vector3();

// ── Headsets ──

const headsetMats = { band: new THREE.MeshStandardMaterial({ color: 0x17181c, roughness: 0.45, metalness: 0.3 }), cup: new THREE.MeshStandardMaterial({ color: 0x1d1f24, roughness: 0.55 }), pad: new THREE.MeshStandardMaterial({ color: 0x0c0c0e, roughness: 0.9 }) };

/**
 * A team radio headset on a person without a helmet: the band over the crown, a cup over each ear, a boom mic from the
 * left cup toward the mouth, the cups' outer caps in `accent`. Sized from the person's own head (the hair shell and the
 * eyes) and carried by the head bone. Call before the person is posed (at rest)
 */
export function addHeadset(person: THREE.Object3D, accent: string): void {
  if (person.getObjectByName("headset")) return;
  const head = person.getObjectByName("head") as THREE.Bone | undefined;
  const hair = person.getObjectByName("hair") as THREE.Mesh | undefined;
  const eyes = new THREE.Box3();
  person.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && /^eye[LR](_\d+)?$/.test(o.parent?.name ?? "")) eyes.expandByObject(o);
  });
  if (!head || !hair || eyes.isEmpty()) return;
  person.updateMatrixWorld(true);
  const hb = new THREE.Box3().expandByObject(hair);
  const eye = eyes.getCenter(new THREE.Vector3());
  const half = (hb.max.x - hb.min.x) / 2 + 0.006;
  const earY = eye.y - 0.03, earZ = eye.z - 0.085, top = hb.max.y + 0.004;
  const g = new THREE.Group();
  g.name = "headset";
  // the band: half an ellipse over the crown, from cup to cup
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= 24; i++) {
    const a = (i / 24) * Math.PI;
    pts.push(new THREE.Vector3(Math.cos(a) * half, Math.sin(a) * (top - earY), 0));
  }
  g.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.007, 6, false), headsetMats.band));
  const capMat = new THREE.MeshStandardMaterial({ color: accent, roughness: 0.35 });
  for (const sx of [-1, 1]) {
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.033, 0.035, 0.026, 20), headsetMats.cup);
    cup.rotation.z = Math.PI / 2;
    cup.position.set(sx * (half + 0.006), 0, 0);
    const pad = new THREE.Mesh(new THREE.TorusGeometry(0.026, 0.008, 6, 18), headsetMats.pad);
    pad.rotation.y = Math.PI / 2;
    pad.position.set(sx * (half - 0.008), 0, 0);
    const cap = new THREE.Mesh(new THREE.CircleGeometry(0.026, 18), capMat);
    cap.rotation.y = sx * (Math.PI / 2);
    cap.position.set(sx * (half + 0.022), 0, 0);
    g.add(cup, pad, cap);
  }
  // the boom: from the left cup forward and down to the corner of the mouth
  const boom = new THREE.Mesh(
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(half + 0.01, -0.01, 0.01), new THREE.Vector3(half - 0.005, -0.045, 0.07), new THREE.Vector3(0.03, -0.075, 0.105)]), 12, 0.0035, 5, false),
    headsetMats.band
  );
  const mic = new THREE.Mesh(new THREE.SphereGeometry(0.008, 10, 8), headsetMats.pad);
  mic.position.set(0.03, -0.075, 0.105);
  g.add(boom, mic);
  for (const c of g.children) c.castShadow = true;
  // carried by the head: its place at rest in the head bone's frame
  const at = new THREE.Vector3(0, earY, earZ);
  person.localToWorld(at);
  g.position.copy(head.worldToLocal(at));
  g.quaternion.copy(head.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(person.getWorldQuaternion(new THREE.Quaternion())));
  head.add(g);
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
      // (and a bone whose name a mesh took first comes suffixed, eyeR_1: MakeHuman's bone names never end so)
      if ((o as THREE.Bone).isBone) this.bones.set(o.name.replace(/\./g, "").replace(/_\d+$/, ""), o as THREE.Bone);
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
    const face = new FaceRig(object, (n) => this.restQ.get(n.replace(/\./g, "")), (n) => this.bone(n));
    // only a person whose face shows (an eye mesh; the crew wear helmets)
    this.face = face.usable && face.hasEyes ? face : null;
  }

  /** The face's life (eyes, lids, jaw, brows), for a model with eyes; null under a helmet */
  readonly face: FaceRig | null;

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
    this.face?.update();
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
