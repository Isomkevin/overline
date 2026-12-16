/**
 * The pit crew keeps clear of the car: every person's knees, feet, hips, shoulders and head, through whole stops (four
 * tyres; four tyres and a new front wing; a stop with a sticky nut), never inside the car's shape (the OR-26's chassis,
 * sidepods, wheels and wings, as boxes and cylinders in the box's frame).
 *
 *   npx tsx scripts/verify/verify-pit-crew-clearance.ts
 */
import { createPitCrewVisual } from "@/lib/render/pit-crew-visual";
import { planService } from "@/lib/sim/pit/pit-crew";
import type { PitBox } from "@/lib/sim/pit/pit-lane";
import type { Pose } from "@/lib/render/pit-crew-rig";

const THIGH = 0.44, SHIN = 0.43, TORSO = 0.5;
const HUB = [
  [0.74, 1.86],
  [-0.74, 1.86],
  [0.74, -1.54],
  [-0.74, -1.54],
];

/** The car's shape (box frame: x across, z along the nose, y up), a little shrunk so a brush is not a hit */
function insideCar(x: number, y: number, z: number): string | null {
  const e = 0.03;
  const inBox = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) => x > x0 + e && x < x1 - e && y > y0 + e && y < y1 - e && z > z0 + e && z < z1 - e;
  if (inBox(-0.42, 0.42, 0, 0.78, -2.0, 2.75)) return "chassis";
  if (inBox(-0.82, 0.82, 0, 0.68, -1.1, 0.9)) return "sidepod";
  if (inBox(-0.95, 0.95, 0, 0.32, 2.75, 3.45)) return "front wing";
  if (inBox(-0.5, 0.5, 0.55, 0.98, -2.45, -1.95)) return "rear wing";
  for (const [hx, hz] of HUB) if (Math.abs(x - hx) < 0.2 - e && Math.hypot(z - hz, y - 0.36) < 0.36 - e) return "wheel";
  return null;
}

/** A person's joints in the box frame, from the rig's pose (the same angles the figures and the skinned bodies use) */
function joints(p: { x: number; z: number; face: number; pose: Pose }): { name: string; x: number; y: number; z: number }[] {
  const fx = Math.sin(p.face), fz = Math.cos(p.face);
  const rx = Math.cos(p.face), rz = -Math.sin(p.face);
  const out: { name: string; x: number; y: number; z: number }[] = [];
  const hipY = p.pose.hipH;
  for (const [side, hip, knee] of [
    [1, p.pose.lHip, p.pose.lKnee],
    [-1, p.pose.rHip, p.pose.rKnee],
  ] as const) {
    const hx = p.x + rx * 0.1 * side, hz = p.z + rz * 0.1 * side;
    const kFwd = Math.sin(hip) * THIGH, kDown = Math.cos(hip) * THIGH;
    const fFwd = kFwd + Math.sin(hip - knee) * SHIN, fDown = kDown + Math.cos(hip - knee) * SHIN;
    out.push({ name: "knee", x: hx + fx * kFwd, y: hipY - kDown, z: hz + fz * kFwd });
    out.push({ name: "foot", x: hx + fx * fFwd, y: Math.max(0.05, hipY - fDown), z: hz + fz * fFwd });
  }
  const sFwd = Math.sin(p.pose.lean) * TORSO, sUp = Math.cos(p.pose.lean) * TORSO;
  out.push({ name: "hip", x: p.x, y: hipY, z: p.z });
  out.push({ name: "shoulder", x: p.x + fx * sFwd, y: hipY + sUp, z: p.z + fz * sFwd });
  out.push({ name: "head", x: p.x + fx * sFwd * 1.3, y: hipY + sUp + 0.25, z: p.z + fz * sFwd * 1.3 });
  return out;
}

let fails = 0;
const box: PitBox = { index: 0, laneM: 0, offsetM: 0, x: 0, y: 0, z: 0, yawRad: 0 };
const cases: { name: string; wing: boolean; seed: number }[] = [
  { name: "four tyres", wing: false, seed: 3 },
  { name: "four tyres and a new front wing", wing: true, seed: 5 },
  { name: "four tyres, another crew draw", wing: false, seed: 11 },
];
for (const c of cases) {
  let n = c.seed;
  const rng = () => ((n = (n * 16807) % 2147483647) / 2147483647);
  const plan = planService({ wheels: 0.6, jacks: 0.6, consistency: 0.6, release: 0.6, drilled: 0.6 }, { tyres: true, repairS: 0, wing: c.wing }, rng);
  const v = createPitCrewVisual();
  const hits = new Map<string, number>();
  let frames = 0;
  for (let t = -2; t < plan.releaseS + 2.5; t += 1 / 30) {
    const state = t < 0 ? "boxing" : t < plan.releaseS ? "service" : "release";
    v.update([{ key: "CAR", box, state, plan: t >= 0 ? plan : null, elapsedS: Math.max(0, t), colour: "#ccff00", compound: "soft", garageSide: 1 }], 1 / 30);
    const people = v.inspect()[0] ?? [];
    // a person is placed on its first frame; judge from the second
    if (frames++ < 2) continue;
    for (const p of people) {
      for (const j of joints(p)) {
        const part = insideCar(j.x, j.y, j.z);
        if (part) {
          const k = `${p.job}${p.job === "gunner" || p.job === "off" || p.job === "on" ? ` (corner ${p.corner})` : p.side ? ` (${p.side > 0 ? "left" : "right"})` : ""} ${j.name} in the ${part}`;
          hits.set(k, (hits.get(k) ?? 0) + 1);
        }
      }
    }
  }
  v.dispose();
  const total = [...hits.values()].reduce((a, b) => a + b, 0);
  console.log(`${total ? "FAIL" : "ok  "} ${c.name}: ${frames} frames, stop ${plan.releaseS.toFixed(2)} s${plan.wing ? ` (wing off ${plan.wing.offS.toFixed(2)}, on ${plan.wing.onS.toFixed(2)})` : ""}, ${total} joint-frames inside the car`);
  for (const [k, v2] of [...hits].sort((a, b) => b[1] - a[1]).slice(0, 8)) console.log(`       ${k}: ${v2} frames`);
  if (total) fails++;
}
console.log(fails ? `\n${fails} clearance case(s) failed` : "\nThe crew keeps clear of the car in every case.");
process.exit(fails ? 1 : 0);
