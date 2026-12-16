import * as THREE from "three";
import type { TrackSamplePoint } from "@/types/f1";
import { evaluateSampleLateralHeightM } from "@/lib/track-data";

/**
 * Overline: a Grade 1 circuit's trackside, built from the widths the physics already drives on, for a circuit drawn
 * by the procedural stand-in (its own model missing, or sealed for this build). The old stand-in painted one 12.5 m
 * band of styled colour down both sides of the whole lap, whatever the data said; the car meanwhile met painted
 * run-off, gravel and walls exactly where track_data.json puts them (F12026CarSim reads `runoffLeftM`,
 * `gravelLeftM` and `wallLeftM`). Now what a driver sees is what the car feels:
 *
 *  - The white track-limit line along each edge of the asphalt.
 *  - Kerbs where the data has them: red and white blocks a metre long, raised a few centimetres with a bevel in.
 *  - Asphalt run-off as wide as `runoffLeftM`/`runoffRightM`, a paler, coarser grey than the racing surface, with a
 *    green painted band next to the circuit and, on the wide high-speed run-offs, a band of the circuit's own colour
 *    further out (Paul Ricard's stripes, Bahrain's bands).
 *  - Gravel traps as wide as `gravelLeftM`/`gravelRightM`, beyond the asphalt, set slightly down.
 *  - Barriers on the wall line (`wallLeftM`/`wallRightM`): painted concrete with debris fencing above it, and a row of
 *    energy-absorbing blocks in front of the wall where a gravel trap points cars at it.
 *
 * Visual only: physics, the AI and the race still run on track_data.json. Grass between the run-off and the walls is
 * the terrain's (procedural-terrain.ts), which sits just under the road out to the wall line.
 */

export interface F1TracksideOptions {
  samples: readonly TrackSamplePoint[];
  /** The circuit's accent colour for the outer run-off band (default: Rwanda blue) */
  accent?: THREE.ColorRepresentation;
  /** A weak device: no debris fence */
  light?: boolean;
  /**
   * "concrete": painted concrete walls on the wall line (default). "footing": the circuit draws its own barrier there
   * (a generated circuit's sponsor-board walls): only a concrete footing behind it, from just under the surface into
   * the ground, so the boards never stand over a gap where the land falls away
   */
  wallStyle?: "concrete" | "footing";
  /**
   * The land's height at a point, when the circuit has land of its own: each wall then reaches down to the ground on
   * either side of it, so where the land beside a wall falls away (a lower stretch of the lap beyond it) the wall stands
   * as a retaining wall to the ground, not over a gap
   */
  groundAt?: (x: number, z: number) => number;
  /**
   * Where the wall line is the garages' fronts (a generated circuit's pit lane: procedural-venue.ts draws the garages
   * there): no barrier, footing or fence on that side of that sample
   */
  openWall?: (s: TrackSamplePoint, side: number) => boolean;
}

/** Whether a circuit's samples carry the run-off and wall widths this needs */
export function hasTracksideData(samples: readonly TrackSamplePoint[]): boolean {
  if (samples.length < 4) return false;
  const s = samples[0];
  return Number.isFinite(s.runoffLeftM) && Number.isFinite(s.runoffRightM) && Number.isFinite(s.wallLeftM) && Number.isFinite(s.wallRightM);
}

/** How far out the paved run-off and gravel reach on a side (-1 left, +1 right), from the centre line (m) */
export function tracksidePavedAt(s: TrackSamplePoint, side: number): number {
  const hw = s.width * 0.5;
  const runoff = Math.max(0, (side < 0 ? s.runoffLeftM : s.runoffRightM) ?? 0);
  const gravel = Math.max(0, (side < 0 ? s.gravelLeftM : s.gravelRightM) ?? 0);
  return Math.min(tracksideWallAt(s, side) - 0.3, Math.max(hw + (side < 0 ? (s.kerbLeft ? 1.5 : 0) : s.kerbRight ? 1.5 : 0), hw + runoff + gravel));
}

/** The wall line on a side (-1 left, +1 right), from the centre line (m) */
export function tracksideWallAt(s: TrackSamplePoint, side: number): number {
  const w = side < 0 ? s.wallLeftM : s.wallRightM;
  const hw = s.width * 0.5;
  return w !== undefined && Number.isFinite(w) ? Math.max(w, hw + 1.5) : hw + 12.5;
}

// ---------------------------------------------------------------------------------------------------------------
// Textures

function canvasTex(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void, srgb = true): THREE.Texture {
  // Scripts (the verify suites) build the trackside without a page: no canvas, a plain texture
  if (typeof document === "undefined") return new THREE.Texture();
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext("2d")!);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function speckle(ctx: CanvasRenderingContext2D, w: number, h: number, base: [number, number, number], spread: number, count: number, size = 2): void {
  ctx.fillStyle = `rgb(${base.join(",")})`;
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < count; i++) {
    const v = (Math.random() - 0.5) * spread;
    ctx.fillStyle = `rgb(${Math.round(base[0] + v)},${Math.round(base[1] + v)},${Math.round(base[2] + v * 1.05)})`;
    const s = size * (0.5 + Math.random());
    ctx.fillRect(Math.random() * w, Math.random() * h, s, s);
  }
}

/** Run-off asphalt: open-graded, paler and coarser than the racing surface; U across, V along (4 m a repeat) */
function runoffAsphaltTexture(): THREE.Texture {
  return canvasTex(512, 512, (ctx) => {
    speckle(ctx, 512, 512, [70, 74, 80], 34, 52000, 2);
    // Faint tyre marks from cars that ran wide
    ctx.globalAlpha = 0.08;
    ctx.strokeStyle = "#15171b";
    for (let i = 0; i < 6; i++) {
      ctx.lineWidth = 6 + Math.random() * 8;
      ctx.beginPath();
      const x = Math.random() * 512;
      ctx.moveTo(x, 0);
      ctx.bezierCurveTo(x + (Math.random() - 0.5) * 120, 170, x + (Math.random() - 0.5) * 120, 340, x + (Math.random() - 0.5) * 80, 512);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  });
}

/** Painted surface: the paint's colour with the asphalt's grain showing through */
function paintTexture(): THREE.Texture {
  return canvasTex(256, 256, (ctx) => speckle(ctx, 256, 256, [228, 228, 228], 40, 16000, 1.6));
}

/** Gravel: rounded stones in a beige bed */
function gravelTexture(): THREE.Texture {
  return canvasTex(512, 512, (ctx) => {
    speckle(ctx, 512, 512, [196, 178, 140], 40, 26000, 2.2);
    for (let i = 0; i < 9000; i++) {
      const v = 150 + Math.random() * 90;
      ctx.fillStyle = `rgba(${v},${v * 0.92},${v * 0.78},0.9)`;
      ctx.beginPath();
      ctx.ellipse(Math.random() * 512, Math.random() * 512, 1.5 + Math.random() * 2.5, 1.2 + Math.random() * 2, Math.random() * 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "rgba(60,48,34,0.25)";
      ctx.fillRect(Math.random() * 512, Math.random() * 512, 2, 2);
    }
  });
}

/** Kerb: red and white blocks, a metre each (V: 2 m a repeat), worn by tyres */
function kerbTexture(): THREE.Texture {
  return canvasTex(64, 256, (ctx) => {
    ctx.fillStyle = "#d21f26";
    ctx.fillRect(0, 0, 64, 128);
    ctx.fillStyle = "#f3f4f1";
    ctx.fillRect(0, 128, 64, 128);
    // Rubber worn into the inner half
    const g = ctx.createLinearGradient(0, 0, 64, 0);
    g.addColorStop(0, "rgba(20,20,20,0.35)");
    g.addColorStop(0.45, "rgba(20,20,20,0.08)");
    g.addColorStop(1, "rgba(20,20,20,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 256);
    for (let i = 0; i < 900; i++) {
      ctx.fillStyle = `rgba(0,0,0,${Math.random() * 0.12})`;
      ctx.fillRect(Math.random() * 64, Math.random() * 256, 1.5, 1.5);
    }
  });
}

/** Concrete wall: painted panels 4 m long with joints, a little weathering; V along (one panel a repeat) */
function wallTexture(): THREE.Texture {
  return canvasTex(256, 128, (ctx) => {
    speckle(ctx, 256, 128, [226, 229, 232], 18, 9000, 1.5);
    ctx.fillStyle = "rgba(90,95,100,0.55)";
    ctx.fillRect(0, 0, 3, 128);
    // Dirt kicked up along the foot
    const g = ctx.createLinearGradient(0, 128, 0, 70);
    g.addColorStop(0, "rgba(70,60,48,0.45)");
    g.addColorStop(1, "rgba(70,60,48,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 70, 256, 58);
  });
}

/** Energy-absorbing blocks: alternating red and white, 1.5 m each */
function blockTexture(): THREE.Texture {
  return canvasTex(64, 256, (ctx) => {
    ctx.fillStyle = "#c81e2a";
    ctx.fillRect(0, 0, 64, 128);
    ctx.fillStyle = "#eef0f2";
    ctx.fillRect(0, 128, 64, 128);
    ctx.fillStyle = "rgba(0,0,0,0.35)";
    ctx.fillRect(0, 0, 64, 3);
    ctx.fillRect(0, 128, 64, 3);
  });
}

/** Debris fence: a chain-link diamond mesh, cut out by alpha */
function fenceTexture(): THREE.Texture {
  // 64 mm diamonds of 3 mm wire: a few pixels of the texture per diamond, so the mesh thins away with distance as a
  // real catch fence does, leaving the posts and the top rail
  const tex = canvasTex(256, 256, (ctx) => {
    ctx.clearRect(0, 0, 256, 256);
    ctx.strokeStyle = "rgba(120,126,132,0.9)";
    ctx.lineWidth = 1.6;
    for (let i = -256; i < 512; i += 16) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + 256, 256);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(i + 256, 0);
      ctx.lineTo(i, 256);
      ctx.stroke();
    }
  });
  tex.repeat.set(1, 3);
  return tex;
}

// ---------------------------------------------------------------------------------------------------------------
// Strips along the lap

interface Strip {
  positions: number[];
  uvs: number[];
  indices: number[];
}

const newStrip = (): Strip => ({ positions: [], uvs: [], indices: [] });

/**
 * A point on the circuit's own surface: `lat` m across it (signed, measured along the banked surface as the physics
 * measures `lateralOffset`), `up` m above the height the physics gives that point (`evaluateSampleLateralHeightM`:
 * the road's cross-section profile, its outer slope carried on beyond), so a car's wheels meet what is drawn
 */
function at(s: TrackSamplePoint, lat: number, up: number, out: THREE.Vector3): THREE.Vector3 {
  out.copy(s.position).addScaledVector(s.binormal, lat);
  out.y = evaluateSampleLateralHeightM(s, lat) + up;
  return out;
}

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();

/**
 * A ribbon across the lap on one side, from `inner` to `outer` metres out from the centre line (functions of the
 * sample), `up` over the surface. Quads where the band is narrower than `minW` are left out. U runs 0 to 1 across, or
 * across in metres / `uScale` when given; V is the lap distance / `vScale`.
 */
function addBand(
  strip: Strip,
  samples: readonly TrackSamplePoint[],
  side: number,
  inner: (s: TrackSamplePoint) => number,
  outer: (s: TrackSamplePoint) => number,
  up: (s: TrackSamplePoint) => number,
  vScale: number,
  uScale = 0,
  minW = 0.05
): void {
  const n = samples.length;
  let lapS = 0;
  for (let i = 0; i < n; i++) {
    const s0 = samples[i];
    const s1 = samples[(i + 1) % n];
    const step = s0.position.distanceTo(s1.position);
    const w0 = outer(s0) - inner(s0);
    const w1 = outer(s1) - inner(s1);
    if (w0 >= minW || w1 >= minW) {
      const base = strip.positions.length / 3;
      for (const [s, v] of [
        [s0, lapS / vScale],
        [s1, (lapS + step) / vScale],
      ] as const) {
        const i0 = inner(s);
        const o0 = Math.max(i0, outer(s));
        at(s, side * i0, up(s), _a);
        at(s, side * o0, up(s), _b);
        strip.positions.push(_a.x, _a.y, _a.z, _b.x, _b.y, _b.z);
        strip.uvs.push(0, v, uScale > 0 ? (o0 - i0) / uScale : 1, v);
      }
      // Wind so the face points up on either side
      if (side > 0) strip.indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
      else strip.indices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
    }
    lapS += step;
  }
}

/**
 * A vertical face along one side at `lat(s)` m out, from `y0` to `y1` m over the surface, facing the track (or away
 * with `facing` -1). U along the lap / `uScale`, V 0 to 1 up.
 */
function addWall(
  strip: Strip,
  samples: readonly TrackSamplePoint[],
  side: number,
  lat: (s: TrackSamplePoint) => number,
  y0: number,
  y1: number,
  uScale: number,
  keep: (s: TrackSamplePoint) => boolean = () => true,
  facing = 1,
  /** A lower foot than `y0` at a point on the wall's line (absolute height), when the ground there is lower */
  footAt?: (x: number, z: number, surfaceY: number) => number
): void {
  const n = samples.length;
  let lapS = 0;
  for (let i = 0; i < n; i++) {
    const s0 = samples[i];
    const s1 = samples[(i + 1) % n];
    const step = s0.position.distanceTo(s1.position);
    if (keep(s0) && keep(s1)) {
      const base = strip.positions.length / 3;
      for (const [s, u] of [
        [s0, lapS / uScale],
        [s1, (lapS + step) / uScale],
      ] as const) {
        // Vertical, whatever the banking: the wall stands on the surface's edge
        at(s, side * lat(s), 0, _a);
        const foot = footAt ? Math.min(_a.y + y0, footAt(_a.x, _a.z, _a.y)) : _a.y + y0;
        strip.positions.push(_a.x, foot, _a.z, _a.x, _a.y + y1, _a.z);
        strip.uvs.push(u, 0, u, 1);
      }
      const towardTrack = side * facing > 0;
      if (towardTrack) strip.indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
      else strip.indices.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
    }
    lapS += step;
  }
}

function meshOf(strip: Strip, mat: THREE.Material, name: string, shadows: { cast: boolean; receive: boolean }): THREE.Mesh | null {
  if (!strip.indices.length) return null;
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(strip.positions, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(strip.uvs, 2));
  g.setIndex(strip.indices);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  const m = new THREE.Mesh(g, mat);
  m.name = name;
  m.castShadow = shadows.cast;
  m.receiveShadow = shadows.receive;
  return m;
}

/** Surfaces painted on the ground draw over the ground under them */
function decal(mat: THREE.MeshStandardMaterial, offset: number): THREE.MeshStandardMaterial {
  mat.polygonOffset = true;
  mat.polygonOffsetFactor = offset;
  mat.polygonOffsetUnits = offset;
  return mat;
}

// ---------------------------------------------------------------------------------------------------------------

const KERB_W = 1.5;
const LINE_W = 0.2;
const GREEN_W = 2.2;

export function buildF1Trackside(o: F1TracksideOptions): THREE.Group {
  const group = new THREE.Group();
  group.name = "Overline_F1_Trackside";
  const samples = o.samples;
  if (!hasTracksideData(samples)) return group;

  const hw = (s: TrackSamplePoint) => s.width * 0.5;
  const runoffOf = (s: TrackSamplePoint, side: number) => Math.max(0, (side < 0 ? s.runoffLeftM : s.runoffRightM) ?? 0);
  const gravelOf = (s: TrackSamplePoint, side: number) => Math.max(0, (side < 0 ? s.gravelLeftM : s.gravelRightM) ?? 0);
  const kerbOf = (s: TrackSamplePoint, side: number) => (side < 0 ? s.kerbLeft : s.kerbRight);
  // A kerb is drawn a little longer than its samples' flags, as real ones run into and out of the corner
  const n = samples.length;
  const kerbed = [-1, 1].map((side) => {
    const on = samples.map((s) => kerbOf(s, side));
    return on.map((v, i) => v || on[(i + 1) % n] || on[(i + n - 1) % n]);
  });
  const indexOf = new Map(samples.map((s, i) => [s, i] as const));
  // The run-off widths smoothed along the lap (9 samples, about 45 m): the accent band follows the run-off's shape
  // without stepping at every sample
  const smoothRunoff = [-1, 1].map((side) =>
    samples.map((_, i) => {
      let sum = 0;
      for (let k = -4; k <= 4; k++) sum += runoffOf(samples[(i + k + n) % n], side);
      return sum / 9;
    })
  );
  const kerbAt = (s: TrackSamplePoint, side: number) => kerbed[side < 0 ? 0 : 1][indexOf.get(s) ?? 0];

  const strips = {
    runoff: newStrip(),
    runoffSkirt: newStrip(),
    gravelSkirt: newStrip(),
    green: newStrip(),
    accent: newStrip(),
    line: newStrip(),
    gravel: newStrip(),
    kerbTop: newStrip(),
    kerbBevel: newStrip(),
    wallFace: newStrip(),
    wallBack: newStrip(),
    wallTop: newStrip(),
    blocks: newStrip(),
    fence: newStrip(),
  };

  /**
   * The ground's lowest point within 3.5 m of a point on a wall's or edge's line (half a land cell: the land's
   * triangles never dip lower between them), less a metre
   */
  const footAt = o.groundAt
    ? (x: number, z: number) => {
        const g = o.groundAt!;
        let low = g(x, z);
        for (let a = 0; a < 8; a++) {
          const ang = (a / 8) * Math.PI * 2;
          for (const r of [1.75, 3.5]) low = Math.min(low, g(x + Math.cos(ang) * r, z + Math.sin(ang) * r));
        }
        return low - 1;
      }
    : undefined;
  for (const side of [-1, 1]) {
    const edge = hw;
    const runoff = (s: TrackSamplePoint) => runoffOf(s, side);
    const kerbW = (s: TrackSamplePoint) => (kerbAt(s, side) ? KERB_W : 0);
    const wall = (s: TrackSamplePoint) => tracksideWallAt(s, side);

    // Asphalt run-off: from the road's edge out to its width (never past the wall)
    addBand(strips.runoff, samples, side, (s) => edge(s) - 0.02, (s) => Math.min(wall(s) - 0.3, edge(s) + runoff(s)), () => -0.012, 4, 4);
    // The green band next to the circuit, past the kerb
    addBand(
      strips.green,
      samples,
      side,
      (s) => edge(s) + kerbW(s) + 0.15,
      (s) => Math.min(edge(s) + runoff(s), edge(s) + kerbW(s) + 0.15 + GREEN_W),
      () => 0.004,
      6,
      0,
      0.3
    );
    // The accent band, on wide run-offs, further out: it narrows to nothing as the run-off narrows
    const accentIn = (s: TrackSamplePoint) => edge(s) + kerbW(s) + 0.15 + GREEN_W + 1.2;
    addBand(
      strips.accent,
      samples,
      side,
      accentIn,
      (s) => accentIn(s) + THREE.MathUtils.clamp(edge(s) + Math.min(runoff(s), smoothRunoff[side < 0 ? 0 : 1][indexOf.get(s) ?? 0]) - 1.5 - accentIn(s) - 4, 0, 3.2),
      () => 0.004,
      6,
      0,
      0.4
    );
    // The white track-limit line, on the road's edge
    addBand(strips.line, samples, side, (s) => edge(s) - LINE_W, edge, () => 0.006, 4);
    // Gravel beyond the asphalt
    addBand(
      strips.gravel,
      samples,
      side,
      (s) => edge(s) + runoff(s),
      (s) => Math.min(wall(s) - 0.5, edge(s) + runoff(s) + gravelOf(s, side)),
      () => -0.035,
      5,
      5,
      0.3
    );
    // A skirt down the outer edge of the run-off and of the gravel, facing out: no seam can open to the ground below
    const runoffOuter = (s: TrackSamplePoint) => Math.min(wall(s) - 0.3, edge(s) + runoff(s));
    addWall(strips.runoffSkirt, samples, side, runoffOuter, -0.45, -0.012, 4, (s) => runoff(s) > 0.3 && gravelOf(s, side) < 0.3, -1, footAt);
    addWall(strips.gravelSkirt, samples, side, (s) => Math.min(wall(s) - 0.5, edge(s) + runoff(s) + gravelOf(s, side)), -0.45, -0.035, 5, (s) => gravelOf(s, side) > 0.3, -1, footAt);
    // Kerbs: a flat top 4 cm up, with a bevel up from the road on the inside
    addBand(strips.kerbBevel, samples, side, (s) => edge(s) - 0.12, (s) => edge(s) + (kerbW(s) > 0 ? 0.18 : -0.12), (s) => (kerbW(s) > 0 ? 0.02 : 0), 2, 0, 0.05);
    addBand(strips.kerbTop, samples, side, (s) => edge(s) + 0.18, (s) => edge(s) + kerbW(s), () => 0.04, 2, 0, 0.3);

    const walled = (s: TrackSamplePoint) => !o.openWall?.(s, side);
    if (o.wallStyle === "footing") {
      // A footing behind the circuit's own barrier: its face just behind the boards, from under their foot into the ground
      addWall(strips.wallFace, samples, side, (s) => wall(s) + 0.06, -1.6, -0.02, 4, walled, 1, footAt);
      addWall(strips.wallBack, samples, side, (s) => wall(s) + 0.3, -1.6, -0.02, 4, walled, -1, footAt);
    } else {
      // Barriers: painted concrete 1.05 m high on the wall line, down into the ground below it
      addWall(strips.wallFace, samples, side, wall, -1.4, 1.05, 4, walled, 1, footAt);
      addWall(strips.wallBack, samples, side, (s) => wall(s) + 0.6, -1.4, 1.05, 4, walled, -1, footAt);
      if (!o.openWall) addBand(strips.wallTop, samples, side, wall, (s) => wall(s) + 0.6, () => 1.05, 4);
    }
    // Energy-absorbing blocks in front of the wall where a gravel trap points cars at it
    const gravelHere = (s: TrackSamplePoint) => gravelOf(s, side) > 0.5;
    addWall(strips.blocks, samples, side, (s) => wall(s) - 1.1, -0.3, 1.0, 3, gravelHere);
    addBand(strips.blocks, samples, side, (s) => wall(s) - 1.1, (s) => (gravelHere(s) ? wall(s) : wall(s) - 1.1), () => 1.0, 3, 0, 0.5);
    // Debris fence above the wall
    const fenceFoot = o.wallStyle === "footing" ? 2.1 : 1.05;
    if (!o.light) addWall(strips.wallTop, samples, side, (s) => wall(s) + 0.3, fenceFoot + 3.1, fenceFoot + 3.2, 4, walled);
    if (!o.light) addWall(strips.fence, samples, side, (s) => wall(s) + 0.3, fenceFoot, fenceFoot + 3.15, 1, walled);
  }

  const asphaltMap = runoffAsphaltTexture();
  const paintMap = paintTexture();
  const accent = new THREE.Color(o.accent ?? "#00a1de");
  const mats = {
    runoff: decal(new THREE.MeshStandardMaterial({ map: asphaltMap, roughness: 0.9, metalness: 0 }), -1),
    green: decal(new THREE.MeshStandardMaterial({ map: paintMap, color: new THREE.Color("#2f8a3b"), roughness: 0.75 }), -2),
    accent: decal(new THREE.MeshStandardMaterial({ map: paintMap, color: accent, roughness: 0.75 }), -2),
    line: decal(new THREE.MeshStandardMaterial({ map: paintMap, color: new THREE.Color("#f4f5f2"), roughness: 0.6 }), -3),
    gravel: decal(new THREE.MeshStandardMaterial({ map: gravelTexture(), roughness: 1 }), -1),
    kerb: decal(new THREE.MeshStandardMaterial({ map: kerbTexture(), roughness: 0.55 }), -3),
    wall: new THREE.MeshStandardMaterial({ map: wallTexture(), roughness: 0.85 }),
    wallTop: new THREE.MeshStandardMaterial({ color: new THREE.Color("#c9ccd0"), roughness: 0.85 }),
    blocks: new THREE.MeshStandardMaterial({ map: blockTexture(), roughness: 0.6 }),
    fence: new THREE.MeshStandardMaterial({ map: fenceTexture(), transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide, roughness: 0.5, metalness: 0.5 }),
  };
  for (const [k, m] of Object.entries(mats)) m.name = `Overline_Trackside_${k}`;

  const parts: [Strip, THREE.Material, string, boolean, boolean][] = [
    [strips.runoff, mats.runoff, "Runoff", false, true],
    [strips.runoffSkirt, mats.runoff, "RunoffSkirt", false, true],
    [strips.gravelSkirt, mats.gravel, "GravelSkirt", false, true],
    [strips.green, mats.green, "RunoffBand", false, true],
    [strips.accent, mats.accent, "RunoffAccent", false, true],
    [strips.line, mats.line, "TrackLimits", false, true],
    [strips.gravel, mats.gravel, "Gravel", false, true],
    [strips.kerbBevel, mats.kerb, "KerbBevel", false, true],
    [strips.kerbTop, mats.kerb, "Kerbs", false, true],
    [strips.wallFace, mats.wall, "WallFace", true, true],
    [strips.wallBack, mats.wall, "WallBack", true, true],
    [strips.wallTop, mats.wallTop, "WallTop", true, true],
    [strips.blocks, mats.blocks, "Barrier", true, true],
    [strips.fence, mats.fence, "DebrisFence", false, false],
  ];
  for (const [strip, mat, name, cast, receive] of parts) {
    const m = meshOf(strip, mat, `Overline_${name}`, { cast, receive });
    if (!m) continue;
    if (mat === mats.fence) m.renderOrder = 2;
    group.add(m);
  }

  // Fence posts every 5 m
  if (!o.light) {
    const postGeom = new THREE.BoxGeometry(0.08, 3.2, 0.08);
    postGeom.translate(0, 1.6, 0);
    const posts: THREE.Matrix4[] = [];
    for (const side of [-1, 1]) {
      let since = 5;
      for (let i = 0; i < n; i++) {
        const s0 = samples[i];
        since += s0.position.distanceTo(samples[(i + 1) % n].position);
        if (since < 5) continue;
        since = 0;
        at(s0, side * (tracksideWallAt(s0, side) + 0.3), 0, _a);
        posts.push(new THREE.Matrix4().makeTranslation(_a.x, _a.y + (o.wallStyle === "footing" ? 2.1 : 1.05), _a.z));
      }
    }
    const inst = new THREE.InstancedMesh(postGeom, new THREE.MeshStandardMaterial({ color: "#8d9399", metalness: 0.7, roughness: 0.4 }), posts.length);
    posts.forEach((m, i) => inst.setMatrixAt(i, m));
    inst.name = "Overline_FencePosts";
    inst.castShadow = true;
    group.add(inst);
  }
  return group;
}
