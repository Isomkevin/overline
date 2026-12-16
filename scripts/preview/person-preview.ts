/**
 * A look at one person model (scripts/crew-models/build_crew.py) in its rest pose, coloured for a team, from four sides.
 *   npx esbuild scripts/preview/person-preview.ts --bundle --outfile=/tmp/preview/person.js --alias:@=./src
 */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { clone as skClone } from "three/examples/jsm/utils/SkeletonUtils.js";
import { PersonRig, teamClothes } from "../../src/lib/render/crew-people";
import { POSES } from "../../src/lib/render/pit-crew-visual";

const W = 1280, H = 760;
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(W, H);
renderer.shadowMap.enabled = true;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.style.margin = "0";
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x30343b);
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
const key = new THREE.DirectionalLight(0xffffff, 2.2);
key.position.set(2, 4, 3);
key.castShadow = true;
scene.add(key);
const floor = new THREE.Mesh(new THREE.PlaneGeometry(20, 20), new THREE.MeshStandardMaterial({ color: 0x8d9299, roughness: 0.6 }));
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);
const camera = new THREE.PerspectiveCamera(30, W / H, 0.05, 100);
const url = new URLSearchParams(location.search).get("m") ?? "crew-a";
new GLTFLoader().load(`/models/${url}.glb`, (g) => {
  const people: THREE.Object3D[] = [];
  for (let i = 0; i < 4; i++) {
    const p = i === 0 ? g.scene : skClone(g.scene);
    teamClothes(p, i % 2 ? "#e0213a" : "#ccff00");
    p.position.x = (i - 1.5) * 1.1;
    p.rotation.y = new URLSearchParams(location.search).get("poses") ? Math.PI / 2 + 0.5 : (i * Math.PI) / 2;
    p.traverse((o) => ((o as THREE.Mesh).castShadow = true));
    scene.add(p);
    people.push(p);
    const poseName = (new URLSearchParams(location.search).get("poses") ?? "").split(",")[i];
    if (poseName && (POSES as Record<string, unknown>)[poseName]) new PersonRig(p).apply((POSES as unknown as Record<string, import("../../src/lib/render/pit-crew-rig").Pose>)[poseName], 1);
  }
  (window as unknown as { __ready: boolean }).__ready = true;
});
(window as unknown as { __shot: unknown }).__shot = (cx: number, cy: number, cz: number, tx: number, ty: number, tz: number) => {
  camera.position.set(cx, cy, cz);
  camera.lookAt(tx, ty, tz);
  renderer.render(scene, camera);
};
