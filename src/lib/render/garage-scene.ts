/**
 * The Paddock's 3D garage: the team's garage (team-garage.ts) with the car on its stands, the mechanics at work and the
 * Paddock's own people at their places, its screens showing the season as the Paddock has it.
 *
 * Two ways round it:
 * - stations: a click on a station (the car, the engineering run, the strategist's screens, the regulations desk,
 *   the tyre bay, the overview) flies the camera there; a click on a person opens what they have to say (the Paddock's
 *   staff memos) and a click on a station's object takes the Paddock to it;
 * - walking: drag to look, WASD or the arrows to walk (Shift to hurry), kept inside the room and out of the car,
 *   the cabinets and the racks.
 *
 * The people are the CC0 MakeHuman-based models (crew-people.ts), each with a working loop between two poses of its
 * job. One renderer with soft shadows, ambient occlusion, a light bloom and the floor's reflection; it draws only while
 * it is on screen and the tab is visible.
 */
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { GTAOPass } from "three/examples/jsm/postprocessing/GTAOPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { captureEquirect, encodeHdr } from "./environment-capture";
import { createTeamGarage, GARAGE_D, GARAGE_W, type TeamGarage } from "./team-garage";
import { backWalk } from "./garage-back";
import { drawScreen, ScreenRegistry, type ScreenKind, type ScreenSpec } from "./garage-screens";
import { carBlankets, fuelRig, heldGun, heldTablet, heldTyre, type Holder, type Tool } from "./garage-tools";
import { addHeadset, loadPersonModel, makePerson, teamClothes, type PersonRig } from "./crew-people";
import { withBasePath } from "@/lib/base-path";
import { attention, copyPose, groundedHipH, mixPose, STAND, type Pose } from "./pit-crew-rig";
import { createPitCrewVisual, type PitCrewVisual } from "./pit-crew-visual";
import type { ServicePlan } from "@/lib/sim/pit/pit-crew";
import type { PitBox } from "@/lib/sim/pit/pit-lane";
import { PitStopSounds } from "@/lib/audio/pit-stop-sounds";
import type { KitColours } from "@/lib/mods/team-kit";

export interface GarageData {
  colour: string;
  /** The team kit the crew and the room wear (team-kit.ts); the colour's own when absent */
  kit?: KitColours;
  number: string;
  teamName: string;
  /** The championship as the Paddock has it, best first */
  standings: { name: string; points: number; colour: string; player: boolean }[];
  budgetK: number;
  /** The Factory's parts on the car */
  parts: string[];
  nextRound?: string;
  /** The people who stand in the garage, by the Paddock's staff ids */
  staff: { id: string; name: string; role: string }[];
  /** The pit crew: the race's own (its level and drill), its practice stops and the stops it made in races */
  crew?: {
    level: number;
    drill: number;
    practice: { totalS: number; error: string | null }[];
    race: { trackId: string; lap: number; stationaryS: number; error: string | null }[];
  };
}

export interface GarageStation {
  id: string;
  label: string;
  /** The Paddock staff member the station belongs to, if any */
  staff?: string;
  from: THREE.Vector3;
  at: THREE.Vector3;
}

export interface GarageLabel {
  id: string;
  text: string;
  sub: string;
  x: number;
  y: number;
  visible: boolean;
}

export interface GarageCallbacks {
  /** A click on one of the Paddock's people */
  onPerson?: (staffId: string) => void;
  /** The camera arrived at a station */
  onStation?: (stationId: string) => void;
  /** A click on a screen (its id in the room's live screens) */
  onScreen?: (screenId: string) => void;
}

const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

export const GARAGE_STATIONS: GarageStation[] = [
  { id: "overview", label: "Overview", from: v3(3.9, 2.55, 7.0), at: v3(-0.9, 1.0, -2.2) },
  { id: "car", label: "The car", from: v3(-3.3, 1.3, 3.9), at: v3(0.2, 0.45, -0.4) },
  { id: "engineering", label: "Engineering", staff: "td", from: v3(0.15, 1.6, 1.3), at: v3(-1.9, 1.35, -0.5) },
  { id: "strategy", label: "Strategy", staff: "strategist", from: v3(0.2, 1.6, 2.0), at: v3(-5.4, 1.55, -0.4) },
  { id: "regulations", label: "Regulations", staff: "loophole", from: v3(-1.6, 1.65, -2.4), at: v3(-5.6, 1.2, -4.6) },
  { id: "tyres", label: "Tyre bay", from: v3(2.2, 1.6, -2.6), at: v3(5.8, 0.9, -6.0) },
  { id: "crew", label: "Pit crew", from: v3(-4.6, 2.3, 5.6), at: v3(0.3, 0.4, -0.8) },
  { id: "guests", label: "Guests", from: v3(-1.8, 1.75, -6.75), at: v3(0.0, 0.7, -0.6) },
  { id: "back", label: "Back rooms", from: v3(4.4, 1.7, -11.6), at: v3(-2.6, 1.15, -9.0) },
  { id: "composites", label: "Composites", from: v3(-3.0, 1.7, -11.0), at: v3(-2.7, 0.95, -15.2) },
  { id: "lab", label: "Oil lab", from: v3(2.9, 1.65, -11.1), at: v3(1.6, 1.0, -15.7) },
];

const pose = (p: Partial<Pose>): Pose => {
  const q = { ...STAND, ...p };
  q.hipH = groundedHipH(q);
  return q;
};

interface Person {
  object: THREE.Object3D;
  rig: PersonRig;
  a: Pose;
  b: Pose;
  period: number;
  phase: number;
  grip: number;
  now: Pose;
  staff?: string;
  label?: { text: string; sub: string };
  /** an invisible capsule round the person, for clicks */
  pick: THREE.Mesh;
  lying?: boolean;
}

/** The people in the garage: model, spot, facing, the two poses their loop goes between, its period */
interface Cast {
  model: string;
  at: THREE.Vector3;
  yaw: number;
  a: Partial<Pose>;
  b: Partial<Pose>;
  period: number;
  grip: number;
  skin: number;
  staff?: string;
  lying?: boolean;
  /** What they hold: a wheel gun on the air line at a wheel (FL, FR, RL, RR), the tablet, a tyre, the fuel nozzle */
  tool?: { kind: "gun"; drop: number } | { kind: "tablet" } | { kind: "tyre" } | { kind: "fuel" };
}

function cast(carZ: number): Cast[] {
  return [
    // the Paddock's own: the technical director at the car's side with a tablet, the strategist at the screens,
    // the regulations specialist at her desk
    { model: "staff-f", at: v3(-1.75, 0, carZ + 0.4), yaw: Math.PI / 2 - 0.25, a: { lArm: 0.75, lElbow: 1.45, rArm: 0.65, rElbow: 1.5, nod: 0.35 }, b: { lArm: 0.7, lElbow: 1.4, rArm: 0.9, rElbow: 1.1, nod: 0.2, twist: 0.15 }, period: 6.5, grip: 0.7, skin: 2, staff: "td", tool: { kind: "tablet" } },
    { model: "staff-m", at: v3(-GARAGE_W / 2 + 1.6, 0, 0.6), yaw: -Math.PI / 2 + 0.25, a: { rArm: 0.55, rElbow: 1.35, lArm: 0.5, lElbow: 1.3, nod: 0.1 }, b: { rArm: 1.1, rElbow: 0.4, lArm: 0.4, lElbow: 1.3, nod: 0.05, twist: -0.15 }, period: 7.5, grip: 0.4, skin: 0, staff: "strategist" },
    { model: "staff-f", at: v3(-GARAGE_W / 2 + 1.55, 0, -4.4), yaw: -Math.PI / 2 - 0.1, a: { lArm: 0.75, lElbow: 0.5, rArm: 0.7, rElbow: 0.55, nod: 0.35, lean: 0.25 }, b: { lArm: 0.8, lElbow: 0.45, rArm: 0.9, rElbow: 0.3, nod: 0.3, lean: 0.28 }, period: 3.2, grip: 0.3, skin: 1, staff: "loophole" },
    // the mechanics: at the front-left wheel hub, under the nose, at the rear, at the gearbox side, the chief
    { model: "mech-a", at: v3(-1.3, 0, carZ + 1.95), yaw: Math.PI / 2, a: { lHip: 0.9, lKnee: 1.35, rHip: 0.45, rKnee: 1.1, lean: 0.6, lArm: 1.2, rArm: 1.3, lElbow: 0.4, rElbow: 0.3 }, b: { lHip: 0.9, lKnee: 1.35, rHip: 0.45, rKnee: 1.1, lean: 0.55, lArm: 1.25, rArm: 1.0, lElbow: 0.45, rElbow: 0.9 }, period: 1.6, grip: 1, skin: 1, tool: { kind: "gun", drop: 0 } },
    { model: "mech-a", at: v3(1.35, 0, carZ - 1.1), yaw: -Math.PI / 2, a: { lHip: 0.9, lKnee: 1.6, rHip: 0.7, rKnee: 1.5, lean: 0.75, lArm: 1.3, rArm: 1.2, lElbow: 0.4, rElbow: 0.5, nod: 0.3 }, b: { lHip: 0.9, lKnee: 1.6, rHip: 0.7, rKnee: 1.5, lean: 0.8, lArm: 1.1, rArm: 1.45, lElbow: 0.7, rElbow: 0.2, nod: 0.35 }, period: 2.2, grip: 1, skin: 3, tool: { kind: "gun", drop: 3 } },
    { model: "mech-a", at: v3(1.85, 0, carZ + 0.9), yaw: -Math.PI / 2 - 0.4, a: { lArm: 1.1, rArm: 1.1, lElbow: 0.6, rElbow: 0.6, lean: 0.4, lHip: 0.3, lKnee: 0.4 }, b: { lArm: 1.0, rArm: 1.3, lElbow: 0.7, rElbow: 0.35, lean: 0.45, lHip: 0.3, lKnee: 0.4 }, period: 2.6, grip: 1, skin: 2 },
    { model: "mech-a", at: v3(2.9, 0, carZ + 3.2), yaw: -2.6, a: { lArm: 0.1, rArm: 0.1, lElbow: 0.2, rElbow: 0.2 }, b: { lArm: 0.15, rArm: 0.6, lElbow: 0.2, rElbow: 1.5, nod: 0.15 }, period: 9, grip: 0.3, skin: 0 },
    { model: "mech-a", at: v3(-1.85, 0.13, carZ + 1.55), yaw: -Math.PI / 2 - 0.12, a: { lHip: 0.5, lKnee: 1.0, rHip: 0.15, rKnee: 0.4, lArm: 2.6, rArm: 2.2, lElbow: 0.6, rElbow: 0.9, nod: 0.3 }, b: { lHip: 0.5, lKnee: 1.0, rHip: 0.15, rKnee: 0.4, lArm: 2.4, rArm: 2.45, lElbow: 0.8, rElbow: 0.5, nod: 0.3 }, period: 1.9, grip: 0.9, skin: 1, lying: true },
    // a crew member at the tyre racks with a tyre
    { model: "crew-b", at: v3(GARAGE_W / 2 - 1.7, 0, -GARAGE_D / 2 + 2.6), yaw: Math.PI / 2 + 0.3, a: { lArm: 0.6, rArm: 0.6, lElbow: 1.0, rElbow: 1.0, lOut: 0.25, rOut: 0.25 }, b: { lArm: 0.7, rArm: 0.7, lElbow: 0.9, rElbow: 0.9, lOut: 0.25, rOut: 0.25, lean: 0.1 }, period: 4, grip: 1, skin: 1, tool: { kind: "tyre" } },
    // the back of the garage: the composite technician at the repair bench, the lab technician at the spectrometer
    { model: "mech-a", at: v3(-1.95, 0, -GARAGE_D / 2 - 8.6 + 1.62), yaw: Math.PI, a: { rArm: 1.25, rElbow: 0.6, lArm: 1.1, lElbow: 0.8, lean: 0.35, nod: 0.45 }, b: { rArm: 1.05, rElbow: 0.9, lArm: 1.15, lElbow: 0.75, lean: 0.38, nod: 0.5 }, period: 1.4, grip: 0.9, skin: 0 },
    { model: "staff-f", at: v3(1.15, 0, -GARAGE_D / 2 - 8.6 + 1.05), yaw: Math.PI, a: { rArm: 0.9, rElbow: 1.2, lArm: 0.7, lElbow: 1.3, nod: 0.35, lean: 0.12 }, b: { rArm: 1.1, rElbow: 0.9, lArm: 0.7, lElbow: 1.3, nod: 0.3, lean: 0.14 }, period: 5, grip: 0.8, skin: 3 },
    // the fuel technician at the rig, the nozzle in hand toward the car's filler
    { model: "mech-a", at: v3(-1.95, 0, carZ - 1.35), yaw: Math.PI / 2, a: { rArm: 1.15, rElbow: 0.55, lArm: 0.9, lElbow: 0.9, lean: 0.2, nod: 0.25 }, b: { rArm: 1.2, rElbow: 0.5, lArm: 0.85, lElbow: 0.95, lean: 0.22, nod: 0.3 }, period: 5.5, grip: 1, skin: 3, tool: { kind: "fuel" } },
  ];
}

export class GarageScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(42, 1, 0.05, 80);
  private readonly composer: EffectComposer;
  private garage: TeamGarage;
  private readonly people: Person[] = [];
  private readonly picks: THREE.Mesh[] = [];
  private car: THREE.Object3D | null = null;
  private wheelOff: { car: THREE.Object3D; spare: THREE.Object3D } | null = null;
  /** A practice stop under way: the race's crew visual acting out the plan on the car, set down off its stands */
  private practiceRun: { crew: PitCrewVisual; plan: ServicePlan; t: number; box: PitBox; done: () => void } | null = null;
  private readonly sounds = new PitStopSounds();
  private data: GarageData;
  private raf = 0;
  private running = false;
  private last = 0;
  private time = 0;
  private disposed = false;
  // the camera: flying to a station, or walking
  private readonly camPos = new THREE.Vector3();
  private readonly camAt = new THREE.Vector3();
  private fly: { fromP: THREE.Vector3; fromA: THREE.Vector3; toP: THREE.Vector3; toA: THREE.Vector3; t: number; id: string } | null = null;
  private arrived: { id: string; at: number } | null = null;
  /** The kit in the technicians' hands and on the car (garage-tools.ts) */
  private tools: Tool[] = [];
  private practising = false;
  /** Off while the Paddock's interface is over the garage: the keys are the interface's */
  input = true;
  private walking = false;
  private yaw = 0;
  private pitch = 0;
  private readonly keys = new Set<string>();
  private drag: { x: number; y: number; moved: boolean } | null = null;
  private readonly ray = new THREE.Raycaster();
  private readonly cleanup: (() => void)[] = [];

  constructor(
    private readonly canvas: HTMLCanvasElement,
    data: GarageData,
    private readonly cb: GarageCallbacks = {}
  ) {
    this.data = data;
    const r = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
    r.setPixelRatio(Math.min(1.5, window.devicePixelRatio || 1));
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 0.95;
    r.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer = r;
    this.scene.background = new THREE.Color(0x15171b);
    const pm = new THREE.PMREMGenerator(r);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.35;
    pm.dispose();
    this.garage = this.buildGarage();
    this.composer = new EffectComposer(r);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    const ao = new GTAOPass(this.scene, this.camera, 640, 360);
    ao.blendIntensity = 0.8;
    this.composer.addPass(ao);
    this.composer.addPass(new UnrealBloomPass(new THREE.Vector2(640, 360), 0.12, 0.35, 1.0));
    this.composer.addPass(new OutputPass());
    const s = GARAGE_STATIONS[0];
    this.camPos.copy(s.from);
    this.camAt.copy(s.at);
    this.drawScreens();
    void this.populate().finally(() => this.readyGate.open());
    this.bindInput();
  }

  private buildGarage(): TeamGarage {
    const g = createTeamGarage({ colour: this.data.colour, kit: this.data.kit, number: this.data.number, name: this.data.teamName, reflections: true });
    this.scene.add(g.group);
    return g;
  }

  /** New data from the Paddock: the screens redrawn; a new team colour rebuilds the room and redresses the people */
  setData(data: GarageData): void {
    const kitKey = (d: GarageData) => (d.kit ? JSON.stringify(d.kit) : "");
    const recolour = data.colour !== this.data.colour || data.number !== this.data.number || data.teamName !== this.data.teamName || kitKey(data) !== kitKey(this.data);
    this.data = data;
    if (recolour) {
      this.garage.dispose();
      this.garage = this.buildGarage();
      for (const p of this.people) teamClothes(p.object, data.kit ?? data.colour);
      if (this.car) this.placeCar(this.car);
    }
    this.drawScreens();
  }

  private placeCar(car: THREE.Object3D): void {
    car.position.copy(this.garage.carSpot).add(v3(0, 0.349 - 0.26, 1.856 - 1.521));
  }

  /** Ready once the car and the people are in (the environment bake waits for it) */
  get ready(): Promise<void> {
    return this.readyGate.promise;
  }
  // one field (a separate `markReady!` would be redefined as undefined after this initializer, class fields being defined in order)
  private readonly readyGate = (() => {
    let open = () => {};
    const promise = new Promise<void>((r) => (open = r));
    return { promise, open: () => open() };
  })();

  /**
   * The room's light as an environment map (Radiance .hdr, `width`×`width/2`), captured from above the car with the car
   * and the people hidden (they shouldn't reflect themselves). For the Overline Node's bake (/bake/garage)
   */
  captureEnvironment(width = 2048): Uint8Array {
    const at = this.garage.carSpot.clone().add(v3(0, 0.95, 0.3));
    const hide = [...(this.car ? [this.car] : []), ...this.people.map((p) => p.object)];
    const env = this.scene.environment;
    // what the room itself gives: no generic studio in the capture
    this.scene.environment = null;
    try {
      const { rgb, width: w, height: h } = captureEquirect(this.renderer, this.scene, at, width, hide);
      return encodeHdr(rgb, w, h);
    } finally {
      this.scene.environment = env;
    }
  }

  /** Lights the room with a captured environment (.hdr bytes) in place of the generic studio one */
  async useEnvironment(hdr: ArrayBuffer): Promise<void> {
    const { HDRLoader } = await import("three/examples/jsm/loaders/HDRLoader.js");
    if (this.disposed) return;
    const tex = new HDRLoader().parse(hdr) as unknown as { data: Uint16Array | Float32Array; width: number; height: number; type: THREE.TextureDataType };
    const dt = new THREE.DataTexture(tex.data, tex.width, tex.height, THREE.RGBAFormat, tex.type);
    dt.colorSpace = THREE.LinearSRGBColorSpace;
    dt.mapping = THREE.EquirectangularReflectionMapping;
    dt.flipY = true;
    dt.minFilter = dt.magFilter = THREE.LinearFilter;
    dt.generateMipmaps = false;
    dt.needsUpdate = true;
    const pm = new THREE.PMREMGenerator(this.renderer);
    const rt = pm.fromEquirectangular(dt);
    pm.dispose();
    dt.dispose();
    const old = this.scene.environment;
    this.scene.environment = rt.texture;
    // the room's own light is brighter where its lamps are than the studio's even glow: a little less of it
    this.scene.environmentIntensity = 0.4;
    this.nodeEnvironment?.dispose();
    this.nodeEnvironment = rt;
    if (old && old !== rt.texture) old.dispose();
  }

  private nodeEnvironment: THREE.WebGLRenderTarget | null = null;

  /** Whether the room is lit by a captured environment (the node's) */
  get capturedLight(): boolean {
    return this.nodeEnvironment !== null;
  }

  private async populate(): Promise<void> {
    // the car: the OR-26 on its stands, the front-left wheel off and set down beside it
    try {
      const [{ GLTFLoader }, { MeshoptDecoder }] = await Promise.all([
        import("three/examples/jsm/loaders/GLTFLoader.js"),
        import("three/examples/jsm/libs/meshopt_decoder.module.js"),
      ]);
      const g = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(withBasePath("/cars/overline-or26/model/overline-or26.glb"));
      if (this.disposed) return;
      const car = g.scene;
      car.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) m.castShadow = m.receiveShadow = true;
      });
      this.placeCar(car);
      const wheel = car.getObjectByName("WHEEL_LF");
      if (wheel) {
        const w = wheel.clone(true);
        wheel.visible = false;
        w.position.set(1.75, 0.36, 2.25);
        w.rotation.set(0, 0.5, 0);
        this.scene.add(w);
        this.wheelOff = { car: wheel, spare: w };
      }
      this.scene.add(car);
      this.car = car;
      // blankets on the three wheels on the car (the fourth is off, its hub being worked on)
      car.updateMatrixWorld(true);
      const wheels: THREE.Object3D[] = [];
      car.traverse((o) => {
        if (/^WHEEL_(RF|LR|RR|LB|RB)$/.test(o.name)) wheels.push(o);
      });
      if (wheels.length) {
        const stripe = new THREE.MeshStandardMaterial({ color: 0xf3c41b, roughness: 0.7, side: THREE.DoubleSide });
        const ctl = this.garage.blanketController.clone().applyMatrix4(this.garage.group.matrixWorld);
        this.tools.push(carBlankets(this.scene, wheels, this.garage.blanket, stripe, ctl, () => !this.practising));
      }
    } catch {
      /* the garage stands without the car */
    }
    // the people
    const names = new Map(this.data.staff.map((s) => [s.id, s]));
    for (const c of cast(this.garage.carSpot.z)) {
      try {
        const model = await loadPersonModel(c.model);
        if (this.disposed) return;
        const { object, rig } = await makePerson(model);
        addHeadset(object, this.data.kit?.accent ?? this.data.colour);
        teamClothes(object, this.data.kit ?? this.data.colour, c.skin);
        object.position.copy(c.at);
        if (c.lying) object.rotation.set(-Math.PI / 2, c.yaw, 0, "YXZ");
        else object.rotation.y = c.yaw;
        this.scene.add(object);
        const pick = new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 1.2, 4, 8), new THREE.MeshBasicMaterial({ visible: false }));
        pick.position.copy(c.at).add(v3(0, c.lying ? 0.2 : 0.95, 0));
        if (c.lying) pick.rotation.set(Math.PI / 2, 0, c.yaw);
        pick.userData.staff = c.staff;
        this.scene.add(pick);
        if (c.staff) this.picks.push(pick);
        const s = c.staff ? names.get(c.staff) : undefined;
        this.people.push({
          object,
          rig,
          a: pose(c.a),
          b: pose(c.b),
          period: c.period,
          phase: Math.random() * Math.PI * 2,
          grip: c.grip,
          now: copyPose(STAND),
          staff: c.staff,
          label: s ? { text: s.name, sub: s.role } : undefined,
          pick,
          lying: c.lying,
        });
        if (c.tool) this.equip(c.tool, { object, rig });
      } catch {
        /* a person who cannot be loaded is left out */
      }
    }
  }

  /** A live screen made after the room (a tablet's, a meter's): drawn with the rest, a click opens it */
  private liveScreen(kind: ScreenKind, title: string, owner: string): { tex: THREE.CanvasTexture; id: string } {
    const reg = new ScreenRegistry();
    const tex = reg.make(kind, title, owner);
    const slot = reg.slots[0];
    slot.spec.id = `${kind}-x${this.garage.live.slots.length}`;
    this.garage.live.slots.push(slot);
    return { tex, id: slot.spec.id };
  }

  /** Puts a cast member's kit in their hands */
  private equip(tool: NonNullable<Cast["tool"]>, h: Holder): void {
    const g = this.garage;
    if (tool.kind === "gun") {
      const d = g.airDrops[tool.drop];
      if (d) this.tools.push(heldGun(this.scene, h, d.clone().applyMatrix4(g.group.matrixWorld)));
    } else if (tool.kind === "tablet") {
      const s = this.liveScreen("umbilical", "Car 01 · umbilical", "Technical director");
      this.tools.push(heldTablet(this.scene, h, s.tex, s.id));
    } else if (tool.kind === "tyre") {
      this.tools.push(heldTyre(this.scene, h, g.blanket));
    } else if (tool.kind === "fuel") {
      const cz = g.carSpot.z;
      const s = this.liveScreen("fuel", "Fuel rig · meter", "Fuel technician");
      this.tools.push(fuelRig(this.scene, v3(-2.75, 0, cz - 1.4), 0, h, v3(-0.42, 0.3, cz - 2.0), s.tex, s.id));
    }
  }

  /** The screens: every one redrawn with the Paddock's facts (they keep moving in the frame) */
  private drawScreens(): void {
    this.garage.live.drawAll(this.time, this.data);
  }

  /** A screen, to watch full size: its spec, and a drawer at any size, at the garage's own time */
  screen(id: string): { spec: ScreenSpec; draw: (g: CanvasRenderingContext2D, w: number, h: number) => void } | null {
    const sl = this.garage.live.byId(id);
    if (!sl) return null;
    return { spec: sl.spec, draw: (g, w, h) => drawScreen(sl.spec, g, w, h, this.time, this.data) };
  }

  // ── A practice stop ──

  /**
   * The crew practises a stop on the race car: the car comes down off its stands with all four wheels on, the
   * garage's mechanics step back, and the race's own pit crew (pit-crew-visual.ts) runs `plan`, the plan the race would
   * give it, at the race's pace. Resolves when the crew has cleared away
   */
  practice(plan: ServicePlan): Promise<void> {
    return new Promise((resolve) => {
      this.endPractice();
      const crew = createPitCrewVisual();
      this.scene.add(crew.group);
      const spot = this.garage.carSpot;
      const box: PitBox = { index: 0, laneM: 0, offsetM: 0, x: spot.x, y: 0, z: spot.z, yawRad: 0 };
      if (this.car) this.car.position.y = 0.349 - 0.26;
      if (this.wheelOff) (this.wheelOff.car.visible = true), (this.wheelOff.spare.visible = false);
      for (const p of this.people) if (!p.staff) p.object.visible = false;
      this.practising = true;
      this.practiceRun = { crew, plan, t: -1.6, box, done: resolve };
      this.goTo("crew");
    });
  }

  private endPractice(): void {
    const r = this.practiceRun;
    if (!r) return;
    this.practiceRun = null;
    this.practising = false;
    r.crew.dispose();
    if (this.car) this.placeCar(this.car);
    if (this.wheelOff) (this.wheelOff.car.visible = false), (this.wheelOff.spare.visible = true);
    for (const p of this.people) p.object.visible = true;
    r.done();
  }

  private stepPractice(dt: number): void {
    const r = this.practiceRun;
    if (!r) return;
    r.t += dt;
    const plan = r.plan;
    const state = r.t < 0 ? "boxing" : r.t < plan.releaseS ? "service" : r.t < plan.releaseS + 1.5 ? "release" : "racing";
    const entries =
      r.t < plan.releaseS + 1.5
        ? [{ key: "PRACTICE", box: r.box, state: state as "service", plan: r.t >= 0 ? plan : null, elapsedS: Math.max(0, r.t), colour: this.data.colour, kit: this.data.kit, compound: "soft", garageSide: 1 as const, gantry: false, hoseTopY: 5.0 }]
        : [];
    r.crew.update(entries, dt);
    this.sounds.update(r.t >= 0 ? plan : null, Math.max(0, r.t), 0.6);
    // the car rises on the jacks while they are under it
    if (this.car && r.t >= 0) {
      const up = r.t >= plan.jackUpS && r.t < plan.jackDownS;
      const target = 0.349 - 0.26 + (up ? 0.07 : 0);
      this.car.position.y += (target - this.car.position.y) * Math.min(1, dt * 14);
    }
    if (r.t > plan.releaseS + 5) this.endPractice();
  }

  // ── The camera ──

  /** Flies the camera to a station (the walk ends) */
  goTo(id: string): void {
    const s = GARAGE_STATIONS.find((x) => x.id === id);
    if (!s) return;
    this.walking = false;
    this.fly = { fromP: this.camPos.clone(), fromA: this.camAt.clone(), toP: s.from.clone(), toA: s.at.clone(), t: 0, id };
  }

  /** Walking: drag to look, WASD to move; from where the camera is */
  setWalk(on: boolean): void {
    this.walking = on;
    this.fly = null;
    if (on) {
      const d = this.camAt.clone().sub(this.camPos);
      this.yaw = Math.atan2(d.x, d.z);
      this.pitch = Math.atan2(d.y, Math.hypot(d.x, d.z));
      this.camPos.y = 1.68;
    }
  }

  get isWalking(): boolean {
    return this.walking;
  }

  /** Inside the room, out of the car, the cabinets, the racks and the trolley */
  private clampWalk(p: THREE.Vector3): void {
    const hw = GARAGE_W / 2 - 0.5, hd = GARAGE_D / 2 - 0.5;
    // where a walker may be: the garage, the opening in the back wall, and behind it the corridor and the hall
    const back = -GARAGE_D / 2;
    const dw = this.garage.doorway;
    const areas: [number, number, number, number][] = [
      [-hw, hw, -hd, hd + 6],
      [dw.x - dw.w / 2 + 0.3, dw.x + dw.w / 2 - 0.3, back - 0.7, back + 0.9],
      ...backWalk(dw.x, GARAGE_W).map(([x0, x1, z0, z1]): [number, number, number, number] => [x0, x1, back + z0, back + z1]),
    ];
    if (!areas.some(([x0, x1, z0, z1]) => p.x >= x0 && p.x <= x1 && p.z >= z0 && p.z <= z1)) {
      // to the nearest place one may stand
      let best = Infinity, bx = p.x, bz = p.z;
      for (const [x0, x1, z0, z1] of areas) {
        const x = Math.max(x0, Math.min(x1, p.x)), z = Math.max(z0, Math.min(z1, p.z));
        const d = (x - p.x) ** 2 + (z - p.z) ** 2;
        if (d < best) [best, bx, bz] = [d, x, z];
      }
      p.x = bx;
      p.z = bz;
    }
    if (p.z < -hd) return;
    const cz = this.garage.carSpot.z;
    const vw = this.garage.viewing;
    const boxes: [number, number, number, number][] = [
      [-1.2, 1.2, cz - 2.7, cz + 3.8],
      [-GARAGE_W / 2, -GARAGE_W / 2 + 1.15, -GARAGE_D / 2, 3.3],
      [GARAGE_W / 2 - 1.05, GARAGE_W / 2, -GARAGE_D / 2, -GARAGE_D / 2 + 3.4],
      [GARAGE_W / 2 - 2.3, GARAGE_W / 2 - 0.9, 0.75, 1.65],
      ...(vw ? [[vw.x0, vw.x1, vw.z0, vw.z1] as [number, number, number, number]] : []),
    ];
    for (const [x0, x1, z0, z1] of boxes) {
      if (p.x > x0 - 0.3 && p.x < x1 + 0.3 && p.z > z0 - 0.3 && p.z < z1 + 0.3) {
        const dx = Math.min(p.x - (x0 - 0.3), x1 + 0.3 - p.x);
        const dz = Math.min(p.z - (z0 - 0.3), z1 + 0.3 - p.z);
        if (dx < dz) p.x = p.x - (x0 - 0.3) < x1 + 0.3 - p.x ? x0 - 0.3 : x1 + 0.3;
        else p.z = p.z - (z0 - 0.3) < z1 + 0.3 - p.z ? z0 - 0.3 : z1 + 0.3;
      }
    }
  }

  private bindInput(): void {
    const c = this.canvas;
    const down = (e: PointerEvent) => {
      this.drag = { x: e.clientX, y: e.clientY, moved: false };
      c.setPointerCapture(e.pointerId);
    };
    const move = (e: PointerEvent) => {
      const d = this.drag;
      if (!d) return;
      const dx = e.clientX - d.x, dy = e.clientY - d.y;
      if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true;
      d.x = e.clientX;
      d.y = e.clientY;
      if (!d.moved) return;
      if (!this.walking) this.setWalk(true);
      this.yaw -= dx * 0.005;
      this.pitch = Math.max(-1.1, Math.min(1.1, this.pitch - dy * 0.004));
    };
    const up = (e: PointerEvent) => {
      const d = this.drag;
      this.drag = null;
      if (d && !d.moved) this.click(e);
    };
    const kd = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest?.("input, textarea, [contenteditable]")) return;
      if (!this.input) return;
      const k = e.key.toLowerCase();
      if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright", "shift"].includes(k)) {
        if (!this.running) return;
        this.keys.add(k);
        if (k.startsWith("arrow") || "wasd".includes(k)) {
          if (!this.walking) this.setWalk(true);
          e.preventDefault();
        }
      }
    };
    const ku = (e: KeyboardEvent) => this.keys.delete(e.key.toLowerCase());
    c.addEventListener("pointerdown", down);
    c.addEventListener("pointermove", move);
    c.addEventListener("pointerup", up);
    window.addEventListener("keydown", kd);
    window.addEventListener("keyup", ku);
    this.cleanup.push(() => {
      c.removeEventListener("pointerdown", down);
      c.removeEventListener("pointermove", move);
      c.removeEventListener("pointerup", up);
      window.removeEventListener("keydown", kd);
      window.removeEventListener("keyup", ku);
    });
  }

  private click(e: PointerEvent): void {
    const rect = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    this.ray.setFromCamera(ndc, this.camera);
    const hit = this.ray.intersectObjects(this.picks, false)[0];
    const staff = hit?.object.userData.staff as string | undefined;
    if (staff) {
      this.cb.onPerson?.(staff);
      const s = GARAGE_STATIONS.find((x) => x.staff === staff);
      if (s) this.goTo(s.id);
      return;
    }
    // a screen: the nearest thing under the pointer, if it is one
    const any = this.ray.intersectObjects(this.garage.group.children, true).find((h) => (h.object as THREE.Mesh).isMesh && h.object.visible);
    const sid = any?.object.userData.screen as string | undefined;
    if (sid) this.cb.onScreen?.(sid);
  }

  // ── The frame ──

  start(): void {
    if (this.running || this.disposed) return;
    this.running = true;
    this.last = performance.now();
    const loop = () => {
      if (!this.running) return;
      this.raf = requestAnimationFrame(loop);
      const now = performance.now();
      const dt = Math.min(0.1, (now - this.last) / 1000);
      this.last = now;
      this.frame(dt);
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.raf);
    this.keys.clear();
  }

  resize(w: number, h: number): void {
    this.renderer.setSize(w, h, false);
    this.composer.setSize(w, h);
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
  }

  /** Each person's label over their head, in the canvas's pixels */
  labels(): GarageLabel[] {
    const out: GarageLabel[] = [];
    const rect = this.canvas.getBoundingClientRect();
    const p = new THREE.Vector3();
    for (const person of this.people) {
      if (!person.label || !person.staff) continue;
      p.copy(person.object.position).add(v3(0, 2.0, 0)).project(this.camera);
      out.push({ id: person.staff, text: person.label.text, sub: person.label.sub, x: ((p.x + 1) / 2) * rect.width, y: ((1 - p.y) / 2) * rect.height, visible: p.z < 1 && Math.abs(p.x) < 1.1 && Math.abs(p.y) < 1.1 && this.camPos.z > -GARAGE_D / 2 });
    }
    return out;
  }

  /** Draws one frame (also for a still: `frame(0)`) */
  frame(dt: number): void {
    this.time += dt;
    // the camera: a flight to a station, a walk, or held
    if (this.fly) {
      const f = this.fly;
      f.t = Math.min(1, f.t + dt / 1.1);
      const e = f.t < 0.5 ? 4 * f.t * f.t * f.t : 1 - Math.pow(-2 * f.t + 2, 3) / 2;
      this.camPos.lerpVectors(f.fromP, f.toP, e);
      this.camAt.lerpVectors(f.fromA, f.toA, e);
      if (f.t >= 1) {
        this.fly = null;
        this.arrived = { id: f.id, at: this.time };
        for (const q of this.people) if (q.staff && q.staff === f.id) q.rig.face?.greet();
        this.cb.onStation?.(f.id);
      }
    } else if (this.walking) {
      const fwd = v3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
      const right = v3(-fwd.z, 0, fwd.x);
      const k = this.keys;
      const mv = v3(0, 0, 0);
      if (k.has("w") || k.has("arrowup")) mv.add(fwd);
      if (k.has("s") || k.has("arrowdown")) mv.sub(fwd);
      if (k.has("d") || k.has("arrowright")) mv.sub(right);
      if (k.has("a") || k.has("arrowleft")) mv.add(right);
      if (mv.lengthSq() > 0) this.camPos.addScaledVector(mv.normalize(), (k.has("shift") ? 3.2 : 1.5) * dt);
      this.clampWalk(this.camPos);
      this.camPos.y = 1.68 + Math.sin(this.time * 7) * (mv.lengthSq() > 0 ? 0.012 : 0);
      this.camAt.copy(this.camPos).add(v3(Math.sin(this.yaw) * Math.cos(this.pitch), Math.sin(this.pitch), Math.cos(this.yaw) * Math.cos(this.pitch)));
    }
    // profiling and review only: a camera held where a script puts it, and where the people's heads are
    const hook = typeof window !== "undefined" ? (window as unknown as { __lcGarageCam?: { pos: number[]; at: number[] }; __lcGarageHeads?: unknown }) : null;
    if (hook?.__lcGarageCam) {
      this.camPos.fromArray(hook.__lcGarageCam.pos);
      this.camAt.fromArray(hook.__lcGarageCam.at);
    }
    if (hook && "__lcGarageHeads" in hook)
      hook.__lcGarageHeads = this.people.map((q) => {
        const h = q.object.getObjectByName("head");
        const v = h ? h.getWorldPosition(new THREE.Vector3()) : q.object.position;
        const lid = q.object.getObjectByName("lid-L");
        const eye = q.object.getObjectByName("eyeL") as THREE.Mesh | undefined;
        let eyeC: number[] | null = null;
        if (eye?.geometry) {
          eye.geometry.computeBoundingSphere();
          eyeC = eye.localToWorld(eye.geometry.boundingSphere!.center.clone()).toArray();
        }
        return { face: !!q.rig.face, staff: q.staff ?? null, head: v.toArray(), yaw: q.object.rotation.y, lid: lid ? lid.getWorldPosition(new THREE.Vector3()).toArray() : null, eyeC, names: (() => { const n: string[] = []; q.object.traverse((o) => { if (!(o as THREE.Bone).isBone) n.push(o.type + ":" + o.name); }); return n; })() };
      });
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camAt);
    // the people at their work
    for (const p of this.people) {
      const w = 0.5 - 0.5 * Math.cos((this.time / p.period) * Math.PI * 2 + p.phase);
      mixPose(p.a, p.b, w * w * (3 - 2 * w), p.now);
      // breathing
      p.now.lean += Math.sin(this.time * 1.7 + p.phase) * 0.012;
      p.now.look = p.object.userData.look = (p.object.userData.look ?? 0) + (attention(p.object, this.camPos, this.time, p.phase, 6) - (p.object.userData.look ?? 0)) * Math.min(1, dt * 4);
      if (p.rig.face) {
        // eyes on you when you come near and in front of them; the one you came to see talks to you a while
        const d = p.object.position.distanceTo(this.camPos);
        let off = Math.atan2(this.camPos.x - p.object.position.x, this.camPos.z - p.object.position.z) - p.object.rotation.y;
        off = Math.atan2(Math.sin(off), Math.cos(off));
        p.rig.face.target = d < 4.5 && Math.abs(off) < 1.9 && !p.lying ? this.camPos : null;
        const a = this.arrived;
        p.rig.face.talking = a && p.staff && a.id === p.staff && this.time - a.at < 5 ? 0.8 : 0;
      }
      p.rig.apply(p.now, p.grip);
    }
    this.stepPractice(dt);
    this.garage.update(this.time);
    this.garage.live.update(dt, this.time, this.data);
    for (const t of this.tools) t.update(this.time);
    this.composer.render(dt);
  }

  dispose(): void {
    this.endPractice();
    for (const t of this.tools) t.dispose();
    this.tools = [];
    this.disposed = true;
    this.stop();
    for (const f of this.cleanup) f();
    this.garage.dispose();
    this.nodeEnvironment?.dispose();
    this.composer.dispose();
    this.renderer.dispose();
  }
}
