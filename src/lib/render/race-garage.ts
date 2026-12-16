/**
 * The player's garage in the race: the Paddock's own team garage (team-garage.ts), built to the pit lane's bay and set
 * behind the player's box in place of the venue's plain one, with the same people at their places (the strategist at
 * the monitors, the technical director beside him). Its big screen shows the race as it runs, the order and the gaps,
 * where in the Paddock it shows the championship: the same room, the same team, the same screens.
 *
 * A light build (no lights or shadow casters of its own), drawn only when the camera is near the pit lane.
 */
import * as THREE from "three";
import type { PitBox } from "@/lib/sim/pit/pit-lane";
import { createTeamGarage, type TeamGarage } from "./team-garage";
import { loadPersonModel, addHeadset, makePerson, teamClothes, type PersonRig } from "./crew-people";
import type { KitColours } from "@/lib/mods/team-kit";
import { attention, copyPose, groundedHipH, mixPose, STAND, type Pose } from "./pit-crew-rig";

export interface RaceGarageTeam {
  name: string;
  colour: string;
  number: string;
  /** The team kit (team-kit.ts) */
  kit?: KitColours;
}

export interface RaceGarageRow {
  code: string;
  colour: string;
  gapS: number | null;
  player: boolean;
  inPit?: boolean;
}

export interface RaceGarage {
  readonly group: THREE.Group;
  /** Each frame: the people breathe and work; the big screen redrawn from the order about once a second */
  update(dtS: number, camera: THREE.Camera, rows?: readonly RaceGarageRow[], lap?: { lap: number; laps: number }): void;
  dispose(): void;
}

const pose = (p: Partial<Pose>): Pose => {
  const q = { ...STAND, ...p };
  q.hipH = groundedHipH(q);
  return q;
};

/**
 * The garage at `box`, on the garages' side `garageSide` (+1: the box's +X), its open front `frontM` from the box and
 * `depthM` deep, `bayW` wide
 */
export function createRaceGarage(team: RaceGarageTeam, box: PitBox, garageSide: 1 | -1, bay: { frontM: number; depthM: number; widthM: number }): RaceGarage {
  const group = new THREE.Group();
  group.name = "race-team-garage";
  const garage: TeamGarage = createTeamGarage({
    colour: team.colour,
    kit: team.kit,
    number: team.number,
    name: team.name,
    width: bay.widthM - 0.2,
    depth: bay.depthM,
    lite: true,
    stands: false,
    reflections: false,
    areaLights: false,
  });
  // The room's +Z (its open front) toward the lane, its centre half its depth beyond the front
  const c = Math.cos(box.yawRad), s = Math.sin(box.yawRad);
  const ax = garageSide * c, az = -garageSide * s; // across, from the box toward the garages
  const mid = bay.frontM + bay.depthM / 2;
  group.position.set(box.x + ax * mid, box.y, box.z + az * mid);
  group.rotation.y = Math.atan2(-ax, -az);
  group.add(garage.group);

  // The people: the strategist and the technical director at the engineers' run, the race on their screens
  interface Person { object: THREE.Object3D; rig: PersonRig; a: Pose; b: Pose; period: number; phase: number; now: Pose }
  const people: Person[] = [];
  let disposed = false;
  const cast = [
    { model: "staff-m", spot: garage.spots.engineer2, a: { rArm: 0.55, rElbow: 1.35, lArm: 0.5, lElbow: 1.3, nod: 0.1 }, b: { rArm: 1.0, rElbow: 0.5, lArm: 0.4, lElbow: 1.3, nod: 0.05 }, period: 7.5, skin: 0 },
    { model: "staff-f", spot: garage.spots.engineer, a: { lArm: 0.75, lElbow: 1.45, rArm: 0.65, rElbow: 1.5, nod: 0.35 }, b: { lArm: 0.7, lElbow: 1.4, rArm: 0.9, rElbow: 1.1, nod: 0.2 }, period: 6.5, skin: 2 },
  ];
  void (async () => {
    for (const c0 of cast) {
      try {
        const model = await loadPersonModel(c0.model);
        if (disposed) return;
        const { object, rig } = await makePerson(model);
        addHeadset(object, team.kit?.accent ?? team.colour);
        teamClothes(object, team.kit ?? team.colour, c0.skin);
        object.position.copy(c0.spot.p);
        object.rotation.y = c0.spot.yaw;
        object.traverse((o) => ((o as THREE.Mesh).castShadow = false));
        garage.group.add(object);
        people.push({ object, rig, a: pose(c0.a), b: pose(c0.b), period: c0.period, phase: Math.random() * 6, now: copyPose(STAND) });
      } catch {
        /* the garage stands without them */
      }
    }
  })();

  const big = garage.screens[0];
  let time = 0;
  let screenT = 1;
  const camPos = new THREE.Vector3();
  const drawScreen = (rows: readonly RaceGarageRow[], lap?: { lap: number; laps: number }) => {
    if (!big) return;
    const cv = big.image as HTMLCanvasElement;
    const g = cv.getContext("2d");
    if (!g) return;
    g.fillStyle = "#0b0e14";
    g.fillRect(0, 0, cv.width, cv.height);
    const accent = team.kit?.accent ?? team.colour;
    g.fillStyle = accent;
    g.fillRect(0, 0, cv.width, 22);
    g.fillStyle = "#0b0e14";
    g.font = "bold 13px Inter, Arial, sans-serif";
    g.fillText(`RACE${lap ? ` · LAP ${Math.max(1, lap.lap)}/${lap.laps}` : ""}`, 8, 16);
    rows.slice(0, 11).forEach((r, i) => {
      const y = 30 + i * 26;
      g.fillStyle = r.player ? accent : i % 2 ? "#141924" : "#10141d";
      g.fillRect(6, y, cv.width - 12, 24);
      g.fillStyle = r.player ? "#0b0e14" : r.colour;
      g.fillRect(8, y + 3, 5, 18);
      g.fillStyle = r.player ? "#0b0e14" : "#e6e9ef";
      g.font = "bold 14px Inter, Arial, sans-serif";
      g.fillText(`${i + 1}`, 20, y + 17);
      g.fillText(r.code + (r.inPit ? "  PIT" : ""), 48, y + 17);
      g.textAlign = "right";
      g.fillText(i === 0 ? "LEADER" : r.gapS === null ? "" : `+${r.gapS.toFixed(1)}`, cv.width - 14, y + 17);
      g.textAlign = "left";
    });
    big.needsUpdate = true;
  };

  return {
    group,
    update(dtS, camera, rows, lap) {
      camera.getWorldPosition(camPos);
      const near = camPos.distanceTo(group.position) < 260;
      group.visible = near;
      if (!near) return;
      time += dtS;
      for (const p of people) {
        const w = 0.5 - 0.5 * Math.cos((time / p.period) * Math.PI * 2 + p.phase);
        mixPose(p.a, p.b, w * w * (3 - 2 * w), p.now);
        p.now.lean += Math.sin(time * 1.7 + p.phase) * 0.012;
        p.now.look = p.object.userData.look = (p.object.userData.look ?? 0) + (attention(p.object, camPos, time, p.phase, 12) - (p.object.userData.look ?? 0)) * Math.min(1, dtS * 4);
        p.rig.apply(p.now, 0.4);
      }
      screenT += dtS;
      if (rows && screenT >= 1) {
        screenT = 0;
        drawScreen(rows, lap);
      }
    },
    dispose() {
      disposed = true;
      group.removeFromParent();
      garage.dispose();
    },
  };
}
