/**
 * A team's garage, inside: the room the Paddock's garage is (and the bay behind a pit box seen close). Built in code,
 * licence-clean, lit like a modern Formula garage:
 *
 * - an epoxy floor with a soft sheen, the car's bay painted on it, the team's mark and the yellow lines of the working
 *   area; white soffits overhead with long light panels set in them (real area lights, so the floor and the car's
 *   paint catch them);
 * - the back wall in the team's colour under a dark band, the car's number large on it, a big timing screen;
 * - down one side the engineers' run of cabinets (drawers and handles, a worktop), monitor arms with live-looking
 *   telemetry, a laptop, a stool; down the other, tyres in their blankets on racks and a tool trolley;
 * - the car's stand position, where the caller puts the car (on stands, a front wheel off), and the people.
 *
 * The room is 12 m wide, 15 m deep and 5.2 m high; +Z toward the open door (the pit lane), the car's nose toward it.
 */
import { lightness, type KitColours } from "@/lib/mods/team-kit";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { RectAreaLightUniformsLib } from "three/examples/jsm/lights/RectAreaLightUniformsLib.js";
import { Reflector } from "three/examples/jsm/objects/Reflector.js";
import { buildGarageRig } from "./garage-rig";
import { LiveScreens, ScreenRegistry, type ScreenFacts, type ScreenKind } from "./garage-screens";

export interface TeamGarageOptions {
  /** The team's colour (#rrggbb) and the car's number */
  colour: string;
  number: string;
  /** The team's name for its wordmark */
  name?: string;
  /** A team kit (team-kit.ts): its walls, accent, blankets, floor and wordmark in place of the colour's own */
  kit?: KitColours;
  /** Real area lights from the light panels (WebGL; a weak device draws them as emissive panels only) */
  areaLights?: boolean;
  /** The epoxy floor's reflection of the room, the car and the people (a second render of the scene, at half size) */
  reflections?: boolean;
  /** The room's size (m): the Paddock's own garage is 12 × 15; a race's bay in the pit lane is narrower */
  width?: number;
  depth?: number;
  /** For the race's scene: no lights of its own (the room's surfaces glow a little instead), no shadow casters on the
   * small parts, so it costs the circuit almost nothing */
  lite?: boolean;
  /** The car's stands (off in a race, when the car is out on track) */
  stands?: boolean;
}

export interface TeamGarage {
  readonly group: THREE.Group;
  /** Where the car stands (its rig origin, on the ground) and its heading */
  readonly carSpot: THREE.Vector3;
  /** Spots for people by name, each with a facing */
  readonly spots: Record<string, { p: THREE.Vector3; yaw: number }>;
  /** The screens' canvases, to draw live data on (call `needsUpdate` on the texture after): the big screen on the back
   * wall first, then the engineers' monitors along the left run, in order from the back */
  readonly screens: THREE.CanvasTexture[];
  /** Every screen in the room, live: the Paddock's garage keeps them moving, and a click on one opens it */
  readonly live: LiveScreens;
  /** The opening into the back of the garage, and the guests' viewing area (for the walking camera) */
  readonly doorway: { x: number; w: number; h: number };
  readonly viewing: { x0: number; x1: number; z0: number; z1: number } | null;
  /** Where each air line's coupling hangs over the car (FL, FR, RL, RR), for a gun held on its line */
  readonly airDrops: THREE.Vector3[];
  /** The blankets' material (the kit's) and where their controller stands, for blankets on the car */
  readonly blanket: THREE.Material;
  readonly blanketController: THREE.Vector3;
  /** Advance the screens (their traces scroll) */
  update(timeS: number): void;
  dispose(): void;
}

export const GARAGE_W = 12;
export const GARAGE_D = 15;
export const GARAGE_H = 5.2;

function canvasTexture(w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  draw(c.getContext("2d")!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** The floor: light grey epoxy, a faint mottle, the bay's lines, the team's mark, the work area's yellow lines */
function floorTexture(team: string, number: string, floor: "light" | "dark" = "light"): THREE.CanvasTexture {
  return canvasTexture(2048, 2560, (g) => {
    const W = 2048, H = 2560;
    const px = W / GARAGE_W;
    g.fillStyle = floor === "dark" ? "#3a3d43" : "#a9adb3";
    g.fillRect(0, 0, W, H);
    // the mottle of a poured floor
    for (let i = 0; i < 9000; i++) {
      const x = Math.random() * W, y = Math.random() * H, r = 2 + Math.random() * 14;
      g.fillStyle = `rgba(${Math.random() < 0.5 ? "255,255,255" : "120,124,130"},${0.025 + Math.random() * 0.03})`;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
    // the car's bay: two white lines either side, a team-colour band across the front
    g.strokeStyle = "rgba(245,246,248,0.95)";
    g.lineWidth = 0.08 * px;
    const bayX0 = W / 2 - 1.55 * px, bayX1 = W / 2 + 1.55 * px;
    g.beginPath();
    g.moveTo(bayX0, 2.2 * px);
    g.lineTo(bayX0, H - 2.4 * px);
    g.moveTo(bayX1, 2.2 * px);
    g.lineTo(bayX1, H - 2.4 * px);
    g.stroke();
    g.fillStyle = team;
    g.fillRect(bayX0, H - 2.4 * px, bayX1 - bayX0, 0.22 * px);
    // the work area's yellow lines down both sides
    g.strokeStyle = "#f2c318";
    g.lineWidth = 0.1 * px;
    g.setLineDash([0.6 * px, 0.35 * px]);
    g.beginPath();
    g.moveTo(2.3 * px, 1 * px);
    g.lineTo(2.3 * px, H - 1 * px);
    g.moveTo(W - 2.3 * px, 1 * px);
    g.lineTo(W - 2.3 * px, H - 1 * px);
    g.stroke();
    g.setLineDash([]);
    // the number in the bay, in front of the car
    g.save();
    g.translate(W / 2, H - 1.4 * px);
    g.fillStyle = "#f2c318";
    g.font = `italic 900 ${0.9 * px}px Inter, Arial, sans-serif`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(number, 0, 0);
    g.restore();
  });
}

/** The back wall: the team's colour under a dark band, the number and the wordmark */
function wallTexture(team: string, number: string, name: string): THREE.CanvasTexture {
  return canvasTexture(2048, 900, (g) => {
    const W = 2048, H = 900;
    g.fillStyle = "#26292f";
    g.fillRect(0, 0, W, H);
    const grad = g.createLinearGradient(0, H * 0.42, 0, H);
    grad.addColorStop(0, team);
    grad.addColorStop(1, shade(team, 0.72));
    g.fillStyle = grad;
    g.fillRect(0, H * 0.42, W, H * 0.58);
    // a thin bright line at the band's top
    g.fillStyle = "rgba(255,255,255,0.85)";
    g.fillRect(0, H * 0.42 - 4, W, 4);
    // the number and the name: white on a dark or bright colour, ink on a pale one (a white kit's wall)
    g.fillStyle = lightness(team) > 0.55 ? "rgba(18,21,27,0.9)" : "rgba(255,255,255,0.92)";
    g.font = `italic 900 ${H * 0.34}px Inter, Arial, sans-serif`;
    g.textAlign = "right";
    g.textBaseline = "alphabetic";
    g.fillText(number, W * 0.96, H * 0.93);
    g.font = `italic 800 ${H * 0.11}px Inter, Arial, sans-serif`;
    g.textAlign = "left";
    g.fillText(name.toUpperCase(), W * 0.05, H * 0.6);
    // panel seams
    g.strokeStyle = "rgba(0,0,0,0.25)";
    g.lineWidth = 2;
    for (let x = 0; x < W; x += W / 8) {
      g.beginPath();
      g.moveTo(x, H * 0.42);
      g.lineTo(x, H);
      g.stroke();
    }
  });
}

function shade(hex: string, k: number): string {
  const c = new THREE.Color(hex).multiplyScalar(k);
  return `#${c.getHexString()}`;
}


/**
 * The floor's reflection, laid over the lit floor: the mirrored view blurred (a sealed epoxy floor is glossy, not a
 * mirror), strongest at a grazing view (Fresnel), never more than a sheen over the floor's own colour
 */
const FLOOR_REFLECTION = {
  name: "GarageFloorReflection",
  uniforms: {
    color: { value: null },
    tDiffuse: { value: null },
    textureMatrix: { value: null },
    strength: { value: 0.32 },
    blur: { value: 1 / 420 },
  },
  vertexShader: /* glsl */ `
    uniform mat4 textureMatrix;
    varying vec4 vUv;
    varying vec3 vWorld;
    #include <common>
    #include <logdepthbuf_pars_vertex>
    void main() {
      vUv = textureMatrix * vec4(position, 1.0);
      vec4 w = modelMatrix * vec4(position, 1.0);
      vWorld = w.xyz;
      gl_Position = projectionMatrix * viewMatrix * w;
      #include <logdepthbuf_vertex>
    }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float strength;
    uniform float blur;
    varying vec4 vUv;
    varying vec3 vWorld;
    #include <logdepthbuf_pars_fragment>
    void main() {
      #include <logdepthbuf_fragment>
      vec2 uv = vUv.xy / vUv.w;
      vec3 acc = vec3(0.0);
      float tot = 0.0;
      for (int i = -2; i <= 2; i++) {
        for (int j = -2; j <= 2; j++) {
          float w = 1.0 / (1.0 + float(i * i + j * j));
          acc += texture2D(tDiffuse, uv + vec2(float(i), float(j)) * blur).rgb * w;
          tot += w;
        }
      }
      vec3 refl = acc / tot;
      vec3 V = normalize(cameraPosition - vWorld);
      float fres = 0.04 + 0.96 * pow(1.0 - max(V.y, 0.0), 5.0);
      float a = clamp(strength * (0.3 + 1.7 * fres), 0.0, 0.8);
      gl_FragColor = vec4(refl, a);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
};

export function createTeamGarage(o: TeamGarageOptions): TeamGarage {
  const group = new THREE.Group();
  group.name = "team-garage";
  const disposables: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(x: T) => (disposables.push(x), x);
  const W = o.width ?? GARAGE_W, D = o.depth ?? GARAGE_D, H = GARAGE_H;
  const lite = o.lite === true;
  const team = o.kit?.primary ?? o.colour;
  const accent = o.kit?.accent ?? team;
  const teamC = new THREE.Color(team);

  const mat = {
    floor: keep(new THREE.MeshStandardMaterial({ map: keep(floorTexture(accent, o.number, o.kit?.floor)), roughness: 0.36, metalness: 0.0 })),
    wall: keep(new THREE.MeshStandardMaterial({ map: keep(wallTexture(team, o.number, o.kit?.wordmark || o.name || "Overline")), roughness: 0.55 })),
    white: keep(new THREE.MeshStandardMaterial({ color: 0xeceef1, roughness: 0.45 })),
    grey: keep(new THREE.MeshStandardMaterial({ color: 0x3a3e46, roughness: 0.6 })),
    dark: keep(new THREE.MeshStandardMaterial({ color: 0x1a1d22, roughness: 0.5 })),
    team: keep(new THREE.MeshStandardMaterial({ color: teamC, roughness: 0.35, metalness: 0.05 })),
    teamGloss: keep(new THREE.MeshStandardMaterial({ color: teamC, roughness: 0.18, metalness: 0.1 })),
    steel: keep(new THREE.MeshStandardMaterial({ color: 0xb8bec7, roughness: 0.25, metalness: 0.9 })),
    handle: keep(new THREE.MeshStandardMaterial({ color: 0xd9dde3, roughness: 0.2, metalness: 1 })),
    rubber: keep(new THREE.MeshStandardMaterial({ color: 0x111214, roughness: 0.85 })),
    light: keep(new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false })),
    worktop: keep(new THREE.MeshStandardMaterial({ color: 0x2b2f36, roughness: 0.3, metalness: 0.4 })),
  };
  if (lite) {
    // no lights of its own: the room lit from within by its own surfaces, as its light panels would
    for (const m of [mat.floor, mat.wall, mat.white, mat.grey, mat.team, mat.teamGloss, mat.worktop]) {
      m.emissive.copy(m.color).multiplyScalar(0.28);
      if (m.map) m.emissiveMap = m.map;
    }
  }
  const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number, r = 0, ry = 0) => {
    const g = keep(r > 0 ? new RoundedBoxGeometry(w, h, d, 3, r) : new THREE.BoxGeometry(w, h, d));
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(x, y, z);
    mesh.rotation.y = ry;
    mesh.castShadow = !lite;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };

  // ── The room ──
  const floor = new THREE.Mesh(keep(new THREE.PlaneGeometry(W, D)), mat.floor);
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, 0, 0);
  floor.receiveShadow = true;
  group.add(floor);
  if (o.reflections && !lite) {
    const refl = new Reflector(keep(new THREE.PlaneGeometry(W, D)), {
      textureWidth: 1024,
      textureHeight: 1024,
      clipBias: 0.003,
      multisample: 0,
      shader: FLOOR_REFLECTION,
    });
    refl.rotation.x = -Math.PI / 2;
    refl.position.y = 0.002;
    const rm = refl.material as THREE.ShaderMaterial;
    rm.transparent = true;
    rm.depthWrite = false;
    group.add(refl);
    disposables.push({ dispose: () => refl.dispose() });
  }
  // back wall (-Z), side walls, ceiling
  // the back wall, in pieces round the opening into the back of the garage (the far side from the big screen); each
  // piece takes its own part of the wall's texture
  const doorway = { x: W / 2 - 2.6, w: 1.6, h: 2.4 };
  const wallPiece = (x0: number, x1: number, y0: number, y1: number) => {
    const g = keep(new THREE.PlaneGeometry(x1 - x0, y1 - y0));
    const uv = g.getAttribute("uv");
    for (let i = 0; i < uv.count; i++) {
      const u = uv.getX(i), v = uv.getY(i);
      uv.setXY(i, (x0 + u * (x1 - x0) + W / 2) / W, (y0 + v * (y1 - y0)) / H);
    }
    const m = new THREE.Mesh(g, mat.wall);
    m.position.set((x0 + x1) / 2, (y0 + y1) / 2, -D / 2);
    m.receiveShadow = true;
    group.add(m);
  };
  const dx0 = doorway.x - doorway.w / 2, dx1 = doorway.x + doorway.w / 2;
  wallPiece(-W / 2, dx0, 0, H);
  wallPiece(dx1, W / 2, 0, H);
  wallPiece(dx0, dx1, doorway.h, H);
  for (const sx of [-1, 1]) {
    const side = new THREE.Mesh(keep(new THREE.PlaneGeometry(D, H)), mat.grey);
    side.position.set((sx * W) / 2, H / 2, 0);
    side.rotation.y = -sx * (Math.PI / 2);
    side.receiveShadow = true;
    group.add(side);
    // a team-colour band along the side wall, under a white rail
    box(0.04, 1.1, D - 0.4, mat.team, sx * (W / 2 - 0.03), 1.55, 0);
    box(0.06, 0.05, D - 0.4, mat.white, sx * (W / 2 - 0.04), 2.13, 0);
  }
  const ceil = new THREE.Mesh(keep(new THREE.PlaneGeometry(W, D)), mat.dark);
  ceil.rotation.x = Math.PI / 2;
  ceil.position.set(0, H, 0);
  group.add(ceil);
  // the soffits: white curved-edge boxes down the room, light panels set in their undersides
  const lights: THREE.Vector3[] = [];
  for (const sx of [-1, 1]) {
    const sxW = W * 0.25;
    box(W * 0.267, 0.5, D - 1, mat.white, sx * sxW, H - 0.6, 0, 0.18);
    const panels = Math.max(2, Math.round((D - 1.6) / 3.4));
    for (let k = 0; k < panels; k++) {
      const z = -D / 2 + 2.2 + k * ((D - 4.4) / Math.max(1, panels - 1));
      const lp = new THREE.Mesh(keep(new THREE.PlaneGeometry(W * 0.2, 1.1)), mat.light);
      lp.rotation.x = Math.PI / 2;
      lp.position.set(sx * sxW, H - 0.86, z);
      group.add(lp);
      lights.push(lp.position.clone());
    }
  }
  // the centre spine over the car: a white beam, a strip light
  box(1.0, 0.35, D - 2, mat.white, 0, H - 0.4, -0.5, 0.12);
  const strip = new THREE.Mesh(keep(new THREE.PlaneGeometry(0.3, D - 3)), mat.light);
  strip.rotation.x = Math.PI / 2;
  strip.position.set(0, H - 0.58, -0.5);
  group.add(strip);

  if (o.areaLights !== false && !lite) {
    RectAreaLightUniformsLib.init();
    for (const p of lights) {
      const l = new THREE.RectAreaLight(0xfff6ec, 2.6, 2.4, 1.1);
      l.position.copy(p).add(new THREE.Vector3(0, -0.02, 0));
      l.lookAt(p.x, 0, p.z);
      group.add(l);
    }
  }
  // soft fill and a shadow-casting key from above the car (the Paddock's own room only)
  if (!lite) group.add(new THREE.HemisphereLight(0xf4f6ff, 0x8a8c90, 0.62));
  const key = new THREE.SpotLight(0xffffff, 15, 18, Math.PI / 3.2, 0.7, 1.6);
  key.position.set(0.5, H - 0.7, 1.2);
  key.target.position.set(0, 0, -0.5);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.bias = -0.0004;
  key.shadow.radius = 4;
  if (!lite) group.add(key, key.target);

  // the room's screens, live (garage-screens.ts): each made through the registry, a kind and whose it is
  const screens = new ScreenRegistry();

  // ── The engineers' run of cabinets down the left side ──
  const leftX = -W / 2 + 0.45;
  const runZ0 = -D / 2 + 1.2, runZ1 = Math.min(3.2, D / 2 - 3.2);
  for (let z = runZ0; z < runZ1 - 0.5; z += 1.0) {
    box(0.85, 0.92, 0.96, mat.team, leftX + 0.05, 0.46 + 0.04, z + 0.5, 0.02);
    // drawers: lines and long handles
    for (let k = 0; k < 4; k++) {
      box(0.02, 0.012, 0.86, mat.dark, leftX + 0.48, 0.2 + k * 0.21, z + 0.5);
      box(0.03, 0.025, 0.5, mat.handle, leftX + 0.5, 0.27 + k * 0.21, z + 0.5);
    }
  }
  box(0.95, 0.05, runZ1 - runZ0, mat.worktop, leftX + 0.05, 0.96, (runZ0 + runZ1) / 2);
  // ── The engineering wall: a black glass wall over the run, a video wall of ten panels two high, its lit header,
  //    team-colour light lines along it, pairs of desk monitors at each engineer's place, the wall's glow on the room ──
  const wallZ0 = runZ0 - 0.1, wallZ1 = runZ1 + 0.1, wallZc = (wallZ0 + wallZ1) / 2;
  const glassBlack = keep(new THREE.MeshStandardMaterial({ color: 0x07080b, roughness: 0.08, metalness: 0.6 }));
  const wallX = -W / 2 + 0.03;
  box(0.05, 3.2, wallZ1 - wallZ0, glassBlack, wallX, 2.62, wallZc);
  const bezel = keep(new THREE.MeshStandardMaterial({ color: 0x0c0d10, roughness: 0.35, metalness: 0.4 }));
  const led = keep(new THREE.MeshBasicMaterial({ color: new THREE.Color(accent), toneMapped: false }));
  const cols = 5, pw = Math.min(1.3, (wallZ1 - wallZ0 - 0.6) / cols - 0.04), ph = pw * 0.5625, gap = 0.035;
  const span = cols * (pw + gap) - gap;
  const rowY = [2.05 + ph / 2, 2.05 + ph * 1.5 + gap];
  const wallKinds: [ScreenKind, string, string][][] = [
    [
      ["telemetry", "Telemetry", "Performance engineer"],
      ["tyres", "Tyres", "Tyre engineer"],
      ["ers", "Energy", "Power unit engineer"],
      ["sectors", "Sectors", "Race engineer"],
      ["terminal", "Data jobs", "Data engineers"],
    ],
    [
      ["map", "Track", "Race engineer"],
      ["timing", "Live timing", "Race engineer"],
      ["strategy", "Strategy model", "Strategist"],
      ["weather", "Weather", "Strategist"],
      ["onboard", "Onboard", "Race engineer"],
    ],
  ];
  // the panels sit flat on the wall, the two outer columns angled a little in toward the room
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < cols; c++) {
      const z = wallZc - span / 2 + pw / 2 + c * (pw + gap);
      const [kind, title, owner] = wallKinds[r][c];
      const tex = screens.make(kind, title, owner, 512, 288);
      const panel = new THREE.Group();
      panel.position.set(wallX + 0.06, rowY[r], z);
      panel.rotation.y = Math.PI / 2 + (c === 0 ? -0.12 : c === cols - 1 ? 0.12 : 0);
      group.add(panel);
      const fr = new THREE.Mesh(keep(new THREE.BoxGeometry(pw + 0.012, ph + 0.012, 0.03)), bezel);
      fr.position.z = -0.016;
      const scr = new THREE.Mesh(keep(new THREE.PlaneGeometry(pw, ph)), keep(new THREE.MeshBasicMaterial({ map: tex, toneMapped: false })));
      scr.position.z = 0.001;
      panel.add(fr, scr);
    }
  }
  // the header: the team's name in light over the wall
  if (typeof document !== "undefined") {
    const hc = document.createElement("canvas");
    hc.width = 1024;
    hc.height = 64;
    const hg = hc.getContext("2d")!;
    hg.fillStyle = "#07080b";
    hg.fillRect(0, 0, 1024, 64);
    hg.fillStyle = "#f2f3f5";
    hg.font = "italic 900 34px Inter, Arial, sans-serif";
    hg.textBaseline = "middle";
    hg.fillText(`${(o.kit?.wordmark || o.name || "Overline").toUpperCase()}`, 24, 33);
    hg.fillStyle = accent;
    hg.textAlign = "right";
    hg.font = "800 22px Inter, Arial, sans-serif";
    hg.fillText("RACE ENGINEERING · CAR " + o.number, 1000, 34);
    const ht = keep(new THREE.CanvasTexture(hc));
    ht.colorSpace = THREE.SRGBColorSpace;
    const head = new THREE.Mesh(keep(new THREE.PlaneGeometry(span, span / 16)), keep(new THREE.MeshBasicMaterial({ map: ht, toneMapped: false })));
    head.position.set(wallX + 0.06, rowY[1] + ph / 2 + 0.12 + span / 32, wallZc);
    head.rotation.y = Math.PI / 2;
    group.add(head);
  }
  // light lines along the wall, over and under the video wall
  for (const y of [rowY[0] - ph / 2 - 0.08, rowY[1] + ph / 2 + 0.06]) {
    const l = new THREE.Mesh(keep(new THREE.BoxGeometry(0.012, 0.018, span + 0.4)), led);
    l.position.set(wallX + 0.04, y, wallZc);
    group.add(l);
  }
  // the desk monitors: a pair at each engineer's place, on a stand, angled toward the chair
  const deskKinds: [ScreenKind, string, string][] = [
    ["crew", "Pit crew", "Chief mechanic"],
    ["parts", "Build sheet", "Technical director"],
    ["umbilical", "Car 01 · umbilical", "Systems engineer"],
    ["budget", "Budget", "Team manager"],
    ["aero", "Aero", "Aero engineer"],
    ["engine", "Power unit", "Power unit engineer"],
    ["radio", "Team radio", "Race engineer"],
    ["championship", "Championship", "Strategist"],
  ];
  const places = Math.min(4, Math.max(2, Math.floor((runZ1 - runZ0) / 2.2)));
  for (let k = 0; k < places; k++) {
    const z = runZ0 + 1.0 + k * ((runZ1 - runZ0 - 2.0) / Math.max(1, places - 1));
    box(0.06, 0.22, 0.06, mat.steel, leftX + 0.05, 1.09, z);
    box(0.22, 0.015, 0.3, mat.steel, leftX + 0.05, 0.985, z);
    for (const side of [-1, 1]) {
      const [kind, title, owner] = deskKinds[(k * 2 + (side > 0 ? 1 : 0)) % deskKinds.length];
      const tex = screens.make(kind, title, owner, 512, 300);
      const m = new THREE.Group();
      m.position.set(leftX + 0.08, 1.38, z + side * 0.3);
      m.rotation.y = Math.PI / 2 - side * 0.22;
      group.add(m);
      const fr = new THREE.Mesh(keep(new THREE.BoxGeometry(0.58, 0.35, 0.025)), bezel);
      fr.position.z = -0.014;
      const scr = new THREE.Mesh(keep(new THREE.PlaneGeometry(0.55, 0.322)), keep(new THREE.MeshBasicMaterial({ map: tex, toneMapped: false })));
      m.add(fr, scr);
    }
  }
  // the wall's glow on the room (a soft cool area light from the screens)
  if (o.areaLights !== false && !lite) {
    const glow = new THREE.RectAreaLight(0xbfe3ff, 1.4, span, ph * 2);
    glow.position.set(wallX + 0.12, (rowY[0] + rowY[1]) / 2, wallZc);
    glow.lookAt(wallX + 3, (rowY[0] + rowY[1]) / 2, wallZc);
    group.add(glow);
  }
  // a laptop and a stool at the run
  box(0.3, 0.015, 0.38, mat.steel, leftX + 0.25, 1.0, -1.0);
  const lid = box(0.015, 0.25, 0.38, mat.dark, leftX + 0.11, 1.12, -1.0);
  lid.rotation.z = -0.25;
  box(0.36, 0.05, 0.36, mat.dark, leftX + 1.1, 0.68, -0.4, 0.02);
  box(0.05, 0.66, 0.05, mat.steel, leftX + 1.1, 0.33, -0.4);

  // ── Tyres in blankets on racks down the right side; the tool trolley ──
  // a tyre: black sidewalls and rim showing, the blanket round its tread in the team's colour, its zip a dark line
  const tyreGeo = keep(new THREE.CylinderGeometry(0.36, 0.36, 0.36, 32, 1, true));
  const sideGeo = keep(new THREE.RingGeometry(0.2, 0.355, 32));
  const rimGeo = keep(new THREE.CircleGeometry(0.2, 24));
  const bandGeo = keep(new THREE.CylinderGeometry(0.368, 0.368, 0.2, 32, 1, true));
  const blanket = keep(new THREE.MeshStandardMaterial({ color: o.kit ? new THREE.Color(o.kit.blanket) : new THREE.Color(team).multiplyScalar(0.8), roughness: 0.92, side: THREE.DoubleSide }));
  const stripeGeo = keep(new THREE.CylinderGeometry(0.371, 0.371, 0.03, 32, 1, true));
  const compound = [0xe2312b, 0xf3c41b, 0xeeeeee].map((c) => keep(new THREE.MeshStandardMaterial({ color: c, roughness: 0.7, side: THREE.DoubleSide })));
  const rightX = W / 2 - 0.6;
  for (let r = 0; r < 3; r++) {
    for (let k = 0; k < 4; k++) {
      const g = new THREE.Group();
      g.position.set(rightX, 0.2 + k * 0.385, -D / 2 + 1.4 + r * 0.9);
      const t = new THREE.Mesh(tyreGeo, mat.rubber);
      t.castShadow = t.receiveShadow = true;
      const band = new THREE.Mesh(bandGeo, blanket);
      // the compound's colour on the blanket (soft red, medium yellow, hard white), a rack to each
      const stripe = new THREE.Mesh(stripeGeo, compound[r]);
      stripe.position.y = 0.075;
      g.add(t, band, stripe);
      for (const sy of [-1, 1]) {
        const sw = new THREE.Mesh(sideGeo, mat.rubber);
        sw.rotation.x = -sy * (Math.PI / 2);
        sw.position.y = sy * 0.181;
        const rim = new THREE.Mesh(rimGeo, mat.dark);
        rim.rotation.x = -sy * (Math.PI / 2);
        rim.position.y = sy * 0.17;
        g.add(sw, rim);
      }
      group.add(g);
    }
  }
  box(0.9, 0.05, 3.0, mat.steel, rightX, 1.65, -D / 2 + 2.3);
  // the blankets' controller at the racks: a box on a post, its screen toward the tyre technician
  box(0.05, 1.05, 0.05, mat.steel, rightX - 0.42, 0.52, -D / 2 + 2.9);
  box(0.12, 0.3, 0.42, mat.dark, rightX - 0.42, 1.2, -D / 2 + 2.9);
  {
    const ct = screens.make("blankets", "Tyre blankets · controller", "Tyre technician", 512, 320);
    const cs = new THREE.Mesh(keep(new THREE.PlaneGeometry(0.36, 0.225)), keep(new THREE.MeshBasicMaterial({ map: ct, toneMapped: false })));
    cs.position.set(rightX - 0.485, 1.22, -D / 2 + 2.9);
    cs.rotation.y = -Math.PI / 2;
    group.add(cs);
  }
  const trolley = box(1.1, 0.95, 0.6, mat.teamGloss, W / 2 - 1.6, 0.55, 1.2, 0.03);
  void trolley;
  for (let k = 0; k < 5; k++) box(0.95, 0.012, 0.02, mat.dark, W / 2 - 1.6, 0.25 + k * 0.15, 1.51);
  box(1.12, 0.03, 0.62, mat.worktop, W / 2 - 1.6, 1.04, 1.2);
  // the big screen on the back wall
  const big = screens.make("championship", "Championship", "The team", 512, 300);
  box(2.9, 1.7, 0.08, mat.dark, -1.8, 3.15, -D / 2 + 0.06, 0.02);
  const bs = new THREE.Mesh(keep(new THREE.PlaneGeometry(2.76, 1.56)), keep(new THREE.MeshBasicMaterial({ map: big, toneMapped: false })));
  bs.position.set(-1.8, 3.15, -D / 2 + 0.11);
  group.add(bs);

  // ── The car's stands (the caller sets the car on them): front and rear stands, a spare nose ──
  const carSpot = new THREE.Vector3(0, 0.12, -0.6);
  // ── What hangs over and round the car, the opening to the back, the headsets, the partners (garage-rig.ts) ──
  const rig = buildGarageRig({
    group,
    W,
    D,
    H,
    carSpot,
    mats: { dark: mat.dark, steel: mat.steel, white: mat.white, team: mat.team, light: mat.light, rubber: mat.rubber, handle: mat.handle },
    keep,
    lite,
    carIn: o.stands !== false,
    areaLights: o.areaLights !== false,
    accent,
    screen: (kind, title, owner) => screens.make(kind, title, owner),
    doorway,
    viewingX: -1.8,
  });
  if (o.stands !== false) {
    box(0.5, 0.12, 0.3, mat.steel, 0, 0.06, carSpot.z + 3.1);
    box(0.5, 0.12, 0.3, mat.steel, 0, 0.06, carSpot.z - 2.1);
    box(0.06, 0.12, 0.06, mat.steel, 0, 0.12, carSpot.z + 3.1);
  }

  // every screen tagged for a click, and drawn once (the Paddock's garage then keeps them moving)
  screens.tag(group);
  const facts: ScreenFacts = { colour: accent, teamName: o.name ?? "Overline", number: o.number, standings: [], budgetK: 0, parts: [] };
  const live = new LiveScreens(screens.slots);
  live.drawAll(0, facts);
  for (const sl of screens.slots) disposables.push(sl.tex);

  return {
    group,
    screens: [big, ...screens.slots.map((sl) => sl.tex).filter((t) => t !== big)],
    live,
    carSpot,
    doorway,
    viewing: rig.viewing,
    airDrops: rig.airDrops,
    blanket,
    blanketController: new THREE.Vector3(rightX - 0.42, 0.05, -D / 2 + 2.9),
    spots: {
      engineer: { p: new THREE.Vector3(-W / 2 + 1.75, 0, -1.6), yaw: Math.PI / 2 + 0.35 },
      engineer2: { p: new THREE.Vector3(-W / 2 + 1.6, 0, 0.6), yaw: -Math.PI / 2 + 2.4 },
      mechanicFront: { p: new THREE.Vector3(-1.25, 0, carSpot.z + 1.7), yaw: Math.PI / 2 },
      mechanicRear: { p: new THREE.Vector3(1.3, 0, carSpot.z - 1.1), yaw: -Math.PI / 2 },
      mechanicSide: { p: new THREE.Vector3(1.9, 0, carSpot.z + 0.9), yaw: -Math.PI / 2 - 0.4 },
      chief: { p: new THREE.Vector3(2.9, 0, carSpot.z + 3.2), yaw: -2.6 },
      under: { p: new THREE.Vector3(-0.95, 0, carSpot.z + 2.2), yaw: Math.PI / 2 },
    },
    update(timeS) {
      rig.update(timeS);
    },
    dispose() {
      group.removeFromParent();
      for (const d of disposables) d.dispose();
    },
  };
}
