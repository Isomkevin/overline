/**
 * The broadcast's pit shots, as a director cuts them through a stop: tracking the car down the lane from inside the pit
 * wall's line; ahead of the box looking back into it as the car turns in (the crew waiting in front of the team's own
 * garage); on the wheel nearest the lane as the guns go on; the gantry over the box while the crew works; low at the
 * rear as the jacks drop; the exit, low ahead, as it is released. A new shot eases in from the last, and each follows
 * the car.
 *
 * Narrow inputs (the stop's state, the box, the lane, the car's position, the crew's plan), so it is tested and changed
 * without the race session. Moved out of drive-session.ts.
 */
import * as THREE from "three";
import type { PitBox, PitLaneModel } from "@/lib/sim/pit/pit-lane";
import type { ServicePlan } from "@/lib/sim/pit/pit-crew";

export interface PitShotInput {
  state: string | undefined;
  box: PitBox;
  lane: Pick<PitLaneModel, "pointAt">;
  car: { x: number; y: number; z: number };
  service: { plan: ServicePlan; elapsedS: number } | null;
  nowMs: number;
}

/** Where the camera should be and look for the stop now, and the shot's name (the shot changes: a cut) */
export function pitShot(i: PitShotInput, from: THREE.Vector3, at: THREE.Vector3): string {
  const { box, car } = i;
  const st = i.state;
  const c = Math.cos(box.yawRad);
  const sn = Math.sin(box.yawRad);
  const lp = i.lane.pointAt(box.laneM);
  // the garages' side of the box (its frame: x across, +x to the box's left; z along the car's nose)
  const g = (box.x - lp.x) * c - (box.z - lp.z) * sn >= 0 ? 1 : -1;
  const put = (lx: number, lz: number, ly: number, out: THREE.Vector3) => out.set(box.x + lx * c + lz * sn, box.y + ly, box.z - lx * sn + lz * c);
  const svc = i.service;
  const into = svc ? svc.elapsedS / Math.max(0.5, svc.plan.totalS) : 0;
  if (st === "lane") {
    // abreast of the car, inside the pit wall's line (the stands every third box stand 3.7 m out from the lane's middle)
    from.set(car.x - c * g * 3.0 - sn * 6, box.y + 4.4, car.z + sn * g * 3.0 - c * 6);
    at.set(car.x, car.y + 0.5, car.z);
    return "lane";
  }
  if (st === "boxing") {
    put(-g * 3.0, 11.5, 3.2, from);
    put(g * 1.4, -0.6, 0.9, at).lerp(new THREE.Vector3(car.x, car.y + 0.5, car.z), 0.5);
    return "boxing";
  }
  if (st === "service" && into < 0.32) {
    put(-g * 3.1, 3.4, 0.75, from);
    put(-g * 0.75, 1.86, 0.38, at);
    return "wheel";
  }
  if (st === "service" && into < 0.7) {
    put(-g * 3.6, -7.5, 8.5, from);
    put(0, 0.3, 0.2, at);
    return "gantry";
  }
  if (st === "service") {
    put(-g * 3.4, -4.2, 1.1, from);
    put(-g * 0.4, -1.2, 0.5, at);
    return "rear";
  }
  put(-g * 2.2, 24, 1.8, from);
  at.set(car.x, car.y + 0.45, car.z);
  return st ?? "release";
}

/** The shots, eased: a cut eases in from the last shot, and within a shot the camera follows closely */
export class PitCameraDirector {
  private readonly from = new THREE.Vector3();
  private readonly at = new THREE.Vector3();
  private readonly pos = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private shot = "";
  private on = false;
  private lastMs = 0;

  /** The stop is not on screen: the next shot starts without easing */
  off(): void {
    this.on = false;
  }

  frame(i: PitShotInput, camera: THREE.Camera): string {
    const shot = pitShot(i, this.from, this.at);
    const dt = this.on ? Math.min(0.1, (i.nowMs - this.lastMs) / 1000) : 0;
    this.lastMs = i.nowMs;
    if (!this.on) {
      this.pos.copy(this.from);
      this.look.copy(this.at);
    } else {
      const k = 1 - Math.exp(-dt * (shot === this.shot ? 9 : 5.5));
      this.pos.lerp(this.from, k);
      this.look.lerp(this.at, k);
    }
    this.shot = shot;
    this.on = true;
    camera.position.copy(this.pos);
    camera.lookAt(this.look);
    camera.updateMatrixWorld();
    return shot;
  }
}
