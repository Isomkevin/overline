/**
 * A look at one pit stop's crew outside the game, for judging the crew's figures and kit by eye: one box, the OR-26
 * in it, a real crew plan (pit-crew.ts `planService`), lit like the circuit's midday. `window.__shot(t, view)` draws
 * the stop `t` s after the car stopped from one of the views; the page signals `window.__ready` once the car is in.
 *
 *   npx esbuild scripts/preview/pit-crew-preview.ts --bundle --outfile=/tmp/preview/preview.js --alias:@=./src
 */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { MeshoptDecoder } from "three/examples/jsm/libs/meshopt_decoder.module.js";
import { createPitCrewVisual } from "../../src/lib/render/pit-crew-visual";
import { AVERAGE_CREW, planService } from "../../src/lib/sim/pit/pit-crew";
import type { PitBox } from "../../src/lib/sim/pit/pit-lane";

const W = 1280, H = 760;
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(W, H);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.style.margin = "0";
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9fc3e8);
scene.add(new THREE.HemisphereLight(0xdfeeff, 0x4a4640, 1.1));
const sun = new THREE.DirectionalLight(0xfff3e0, 2.6);
sun.position.set(-8, 14, 6);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -8, right: 8, top: 8, bottom: -8, near: 1, far: 40 });
scene.add(sun);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshStandardMaterial({ color: 0x55585e, roughness: 0.92 }));
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);
const camera = new THREE.PerspectiveCamera(42, W / H, 0.1, 200);
const box: PitBox = { index: 0, x: 0, y: 0, z: 0, yawRad: 0, laneM: 0, offsetM: 3.2 };
const crews = createPitCrewVisual();
scene.add(crews.group);
let rng = 7;
const plan = planService(AVERAGE_CREW, { tyres: true, repairS: 0 }, () => ((rng = (rng * 1664525 + 1013904223) >>> 0) / 2 ** 32));
(window as unknown as { __plan: unknown }).__plan = plan;
new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).load("/cars/overline-or26/model/overline-or26.glb", (g) => {
  const car = g.scene;
  car.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  // as the game rigs it (lc26-car-model.ts): the origin is the centre of mass on the ground, the front axle 1.86 m ahead
  car.position.set(0, 0.349 - 0.26, 1.856 - 1.521);
  const bb = new THREE.Box3().setFromObject(car);
  scene.add(car);
  (window as unknown as { __carBox: unknown }).__carBox = bb;
  (window as unknown as { __ready: boolean }).__ready = true;
});
const VIEWS: Record<string, [number[], number[]]> = {
  wide: [[5.5, 3.2, 5.5], [0, 0.5, 0]],
  side: [[4.6, 1.2, 1.4], [0, 0.5, 0.6]],
  wheel: [[3.3, 1.1, 3.4], [0.75, 0.4, 1.85]],
  overhead: [[2.5, 7.5, -3], [0, 0, 0.3]],
  front: [[-1.2, 1.4, 7.5], [0, 0.6, 0]],
};
(window as unknown as { __shot: unknown }).__shot = async (t: number, view: string, compound = "medium") => {
  const [from, at] = VIEWS[view] ?? VIEWS.wide;
  camera.position.set(from[0], from[1], from[2]);
  camera.lookAt(at[0], at[1], at[2]);
  // a run-up of frames so the poses have eased to where they are at `t`
  for (let i = 0; i < 40; i++) {
    if (i === 0) for (let w = 0; w < 30; w++) { crews.update([{ key: "A", box, state: "boxing", plan: null, elapsedS: 0, colour: "#e0213a", compound, garageSide: 1 }], 1 / 60); await new Promise((r) => setTimeout(r, 100)); }
    const tt = t - (40 - i) / 60;
    crews.update([{ key: "A", box, state: tt < 0 ? "boxing" : "service", plan: tt < 0 ? null : plan, elapsedS: Math.max(0, tt), colour: "#e0213a", compound, garageSide: 1 }], 1 / 60);
  }
  renderer.render(scene, camera);
};
