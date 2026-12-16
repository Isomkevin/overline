/**
 * The team garage (render/team-garage.ts) with the car on its stands and the team at work, for judging the scene by
 * eye against the art direction's reference. `window.__shot(view)` draws one of the views.
 *   npx esbuild scripts/preview/garage-preview.ts --bundle --outfile=/tmp/preview/garage.js --alias:@=./src
 */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { GTAOPass } from "three/examples/jsm/postprocessing/GTAOPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { createTeamGarage } from "../../src/lib/render/team-garage";
import { makePerson, teamClothes } from "../../src/lib/render/crew-people";
import { POSES } from "../../src/lib/render/pit-crew-visual";
import { groundedHipH, STAND, type Pose } from "../../src/lib/render/pit-crew-rig";

const W = 1493, H = 840;
const TEAM = new URLSearchParams(location.search).get("team") ?? "#d11a22";
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(W, H);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.95;
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.style.margin = "0";
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x1a1c20);
const pm = new THREE.PMREMGenerator(renderer);
scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.35;
const garage = createTeamGarage({ colour: TEAM, number: "01", name: "Overline Racing", reflections: true });
scene.add(garage.group);
const camera = new THREE.PerspectiveCamera(38, W / H, 0.05, 100);
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const ao = new GTAOPass(scene, camera, W, H);
ao.blendIntensity = 0.85;
composer.addPass(ao);
composer.addPass(new UnrealBloomPass(new THREE.Vector2(W, H), 0.12, 0.35, 1.0));
composer.addPass(new OutputPass());

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const load = (u: string) => new Promise<THREE.Object3D>((res) => loader.load(u, (g) => res(g.scene)));
const pose = (p: Partial<Pose>): Pose => {
  const q = { ...STAND, ...p };
  q.hipH = groundedHipH(q);
  return q;
};
(async () => {
  const car = await load("/cars/overline-or26/model/overline-or26.glb");
  car.position.copy(garage.carSpot).add(new THREE.Vector3(0, 0.349 - 0.26, 1.856 - 1.521));
  car.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) m.castShadow = m.receiveShadow = true;
  });
  // the front-left wheel off, on the floor beside the car
  const wheel = car.getObjectByName("WHEEL_LF");
  if (wheel) {
    const w = wheel.clone(true);
    wheel.visible = false;
    w.position.set(1.7, 0.36, 2.2);
    w.rotation.set(0, 0.5, 0);
    scene.add(w);
  }
  scene.add(car);
  const models: Record<string, THREE.Object3D> = {};
  for (const n of ["crew-a", "mech-a", "staff-m", "staff-f"]) models[n] = await load(`/models/crew/${n}.glb`);
  const S = garage.spots;
  const people: [string, keyof typeof S, Pose, number, number][] = [
    ["staff-f", "engineer", pose({ lArm: 0.65, lElbow: 0.35, lOut: 0.05, rArm: 0.1, rElbow: 0.25, nod: 0.2, lean: 0.1, twist: 0.2 }), 0.3, 2],
    ["staff-m", "engineer2", pose({ rArm: 0.55, rElbow: 1.35, rOut: -0.1, lArm: 0.5, lElbow: 1.3, lOut: -0.1, nod: 0.2 }), 0.6, 1],
    ["mech-a", "mechanicFront", POSES.pull, 1, 2],
    ["mech-a", "mechanicRear", pose({ lHip: 0.9, lKnee: 1.6, rHip: 0.7, rKnee: 1.5, lean: 0.75, lArm: 1.3, rArm: 1.2, lElbow: 0.4, rElbow: 0.5, nod: 0.3 }), 1, 1],
    ["mech-a", "chief", pose({ lArm: 0.1, rArm: 0.1, lElbow: 0.2, rElbow: 0.2, nod: -0.05 }), 0.25, 3],
    ["mech-a", "mechanicSide", POSES.offer, 1, 0],
  ];
  for (const [m, spot, ps, grip, skin] of people) {
    const { object, rig } = await makePerson(models[m]);
    teamClothes(object, TEAM, skin);
    object.position.copy(S[spot].p);
    object.rotation.y = S[spot].yaw;
    scene.add(object);
    rig.apply(ps, grip);
  }
  // a mechanic lying under the nose on his back, reaching up into the car
  {
    const { object, rig } = await makePerson(models["mech-a"]);
    teamClothes(object, TEAM, 1);
    // on his back (the body's front turned up), his head under the car's nose, his feet out to its side
    object.position.set(-1.85, 0.13, garage.carSpot.z + 1.55);
    object.rotation.set(-Math.PI / 2, -Math.PI / 2 - 0.12, 0, "YXZ");
    scene.add(object);
    rig.apply(pose({ lHip: 0.5, lKnee: 1.0, rHip: 0.15, rKnee: 0.4, lArm: 2.6, rArm: 2.2, lElbow: 0.6, rElbow: 0.9, nod: 0.3 }), 0.9);
  }
  (window as unknown as { __ready: boolean }).__ready = true;
})();
const VIEWS: Record<string, [number[], number[], number]> = {
  hero: [[-3.9, 1.65, 5.6], [0.3, 0.9, -1.2], 40],
  wide: [[4.4, 2.4, 6.6], [-0.6, 1.0, -2.0], 46],
  engineers: [[0.6, 1.55, 2.2], [-5.2, 1.4, -1.0], 44],
  car: [[2.6, 0.9, 3.6], [0, 0.4, 0.4], 38],
};
(window as unknown as { __shot: unknown }).__shot = (view: string) => {
  const [f, t, fov] = VIEWS[view] ?? VIEWS.hero;
  camera.fov = fov;
  camera.updateProjectionMatrix();
  camera.position.set(f[0], f[1], f[2]);
  camera.lookAt(t[0], t[1], t[2]);
  composer.render();
};
