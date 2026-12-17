/**
 * The garage's screens, live: each screen is a kind of work (timing, telemetry, the strategy model running its
 * simulations, the tyre engineer's temperatures, a terminal of the data engineers' jobs, the umbilical's channels, the
 * oil lab's spectrometer, the composite oven's cure…) drawn by its own function at any size, so the same picture shows
 * on the screen in the room and, crisp, in the viewer when the screen is clicked (view only: nothing there decides).
 *
 * The room's screens are slots: a canvas texture each, a spec (its kind, title and whose screen it is), redrawn a few
 * at a time each frame so that every screen moves at a few frames a second at little cost.
 */
import * as THREE from "three";

export type ScreenKind =
  | "championship"
  | "timing"
  | "telemetry"
  | "map"
  | "tyres"
  | "strategy"
  | "weather"
  | "ers"
  | "terminal"
  | "aero"
  | "onboard"
  | "sectors"
  | "crew"
  | "parts"
  | "budget"
  | "umbilical"
  | "oil"
  | "cure"
  | "blankets"
  | "driver"
  | "engine"
  | "radio"
  | "fuel";

export interface ScreenSpec {
  id: string;
  kind: ScreenKind;
  /** What it shows, as its header says it */
  title: string;
  /** Whose screen it is (a role) */
  owner: string;
}

/** The facts the screens show from the Paddock (the garage's own data) */
export interface ScreenFacts {
  colour: string;
  teamName: string;
  number: string;
  standings: { name: string; points: number; colour: string; player: boolean }[];
  budgetK: number;
  parts: string[];
  nextRound?: string;
  crew?: { level: number; drill: number; practice: { totalS: number; error: string | null }[]; race: { trackId: string; lap: number; stationaryS: number; error: string | null }[] };
}

export interface ScreenSlot {
  spec: ScreenSpec;
  tex: THREE.CanvasTexture;
}

const BG = "#0a0d13";
const INK = "#e6e9ef";
const DIM = "#7f8899";
const GRID = "#18202c";
const CODES = ["KIG", "MUS", "NYA", "YOU", "RUB", "HUY", "BOL", "WAS", "COM", "PUM", "MAK", "HAW", "OKO", "TEM"];

/** A small seeded noise, smooth in t */
function wave(seed: number, t: number): number {
  return Math.sin(t * 1.3 + seed) * 0.5 + Math.sin(t * 2.9 + seed * 1.7) * 0.3 + Math.sin(t * 7.1 + seed * 0.3) * 0.2;
}

function header(g: CanvasRenderingContext2D, w: number, s: number, accent: string, title: string, right?: string) {
  g.fillStyle = accent;
  g.fillRect(0, 0, w, 20 * s);
  g.fillStyle = "#0a0d13";
  g.font = `800 ${12 * s}px Inter, Arial, sans-serif`;
  g.textBaseline = "middle";
  g.textAlign = "left";
  g.fillText(title.toUpperCase(), 8 * s, 10.5 * s);
  if (right) {
    g.textAlign = "right";
    g.fillText(right.toUpperCase(), w - 8 * s, 10.5 * s);
    g.textAlign = "left";
  }
  g.textBaseline = "alphabetic";
}

function grid(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, nx: number, ny: number) {
  g.strokeStyle = GRID;
  g.lineWidth = 1;
  for (let i = 0; i <= nx; i++) {
    g.beginPath();
    g.moveTo(x + (w * i) / nx, y);
    g.lineTo(x + (w * i) / nx, y + h);
    g.stroke();
  }
  for (let j = 0; j <= ny; j++) {
    g.beginPath();
    g.moveTo(x, y + (h * j) / ny);
    g.lineTo(x + w, y + (h * j) / ny);
    g.stroke();
  }
}

/** The lap's speed (km/h) at a fraction of it: a circuit's straights and corners */
function speedAt(f: number): number {
  const corners = [0.12, 0.27, 0.41, 0.55, 0.68, 0.83, 0.94];
  let v = 318;
  for (const c of corners) {
    const d = Math.abs(((f - c + 1.5) % 1) - 0.5);
    v = Math.min(v, 95 + d * 2300);
  }
  return v;
}

function track(a: number): [number, number] {
  const r = 1 + Math.sin(a * 3) * 0.22 + Math.cos(a * 5) * 0.09;
  return [Math.cos(a) * r * 1.35, Math.sin(a) * r * 0.78];
}

/**
 * Draws a screen of `kind` into `g` (w × h px) at time `t` (s). `s` is the drawing's scale (1 at 512 px wide), so the
 * viewer's large copy is the same picture, sharper
 */
export function drawScreen(spec: ScreenSpec, g: CanvasRenderingContext2D, w: number, h: number, t: number, f: ScreenFacts): void {
  const s = w / 512;
  const A = f.colour;
  const seed = spec.id.split("").reduce((a, c) => a + c.charCodeAt(0), 0);
  g.save();
  g.fillStyle = BG;
  g.fillRect(0, 0, w, h);
  const font = (px: number, weight = 700) => (g.font = `${weight} ${px * s}px Inter, Arial, sans-serif`);
  const top = 26 * s;
  switch (spec.kind) {
    case "championship": {
      header(g, w, s, A, `Championship${f.nextRound ? ` · next: ${f.nextRound}` : ""}`);
      const rows = f.standings.length ? f.standings : CODES.slice(0, 10).map((n, i) => ({ name: n, points: 200 - i * 17, colour: "#888", player: i === 3 }));
      const rh = (h - top - 4 * s) / Math.min(12, rows.length);
      rows.slice(0, 12).forEach((r, i) => {
        const y = top + i * rh;
        g.fillStyle = r.player ? A : i % 2 ? "#121823" : "#0f141d";
        g.fillRect(6 * s, y, w - 12 * s, rh - 2 * s);
        g.fillStyle = r.player ? BG : r.colour;
        g.fillRect(8 * s, y + 3 * s, 5 * s, rh - 8 * s);
        g.fillStyle = r.player ? BG : INK;
        font(Math.min(14, rh / s - 8));
        g.fillText(`${i + 1}`, 20 * s, y + rh * 0.68);
        g.fillText(r.name.slice(0, 28), 48 * s, y + rh * 0.68);
        g.textAlign = "right";
        g.fillText(`${r.points}`, w - 14 * s, y + rh * 0.68);
        g.textAlign = "left";
      });
      break;
    }
    case "timing":
    case "sectors": {
      header(g, w, s, A, spec.kind === "timing" ? "Live timing" : "Sectors · best and personal", `lap ${14 + Math.floor(t / 85)}`);
      const rh = (h - top) / 12;
      for (let r = 0; r < 12; r++) {
        const y = top + r * rh;
        const me = r === 3;
        g.fillStyle = me ? A : r % 2 ? "#121823" : "#0f141d";
        g.fillRect(6 * s, y, w - 12 * s, rh - 2 * s);
        g.fillStyle = me ? BG : INK;
        font(12);
        g.fillText(`${r + 1}`, 14 * s, y + rh * 0.7);
        g.fillText(me ? `#${f.number}` : CODES[r], 40 * s, y + rh * 0.7);
        for (let k = 0; k < 3; k++) {
          const v = 24 + ((seed + r * 7 + k * 13 + Math.floor(t / 4 + r)) % 97) / 100;
          const best = (r + k + Math.floor(t / 7)) % 9 === 0;
          const pb = (r * 3 + k + Math.floor(t / 5)) % 4 === 0;
          g.fillStyle = me ? BG : best ? "#c86bff" : pb ? "#5cff7a" : "#ffd84a";
          g.fillText(v.toFixed(3), (130 + k * 90) * s, y + rh * 0.7);
        }
        g.fillStyle = me ? BG : DIM;
        g.textAlign = "right";
        g.fillText(r === 0 ? "LEADER" : `+${(r * 0.412 + wave(r, t / 9) * 0.1).toFixed(3)}`, w - 12 * s, y + rh * 0.7);
        g.textAlign = "left";
      }
      break;
    }
    case "telemetry":
    case "umbilical": {
      const live = spec.kind === "umbilical";
      header(g, w, s, A, live ? `Car ${f.number} · umbilical · live` : "Telemetry · speed, throttle, brake", live ? "connected" : `lap ${14 + Math.floor(t / 85)}`);
      if (live) {
        // the channels the car streams down its umbilical while it sits in the garage
        const ch = [
          ["OIL T", 92 + wave(1, t) * 2, "°C"],
          ["WATER T", 88 + wave(2, t) * 2, "°C"],
          ["FUEL P", 5.1 + wave(3, t) * 0.08, "bar"],
          ["HYD P", 210 + wave(4, t) * 3, "bar"],
          ["ES SOC", 61 + wave(5, t / 4) * 0.5, "%"],
          ["ES T", 38 + wave(6, t) * 0.6, "°C"],
          ["LV BATT", 13.4 + wave(7, t) * 0.05, "V"],
          ["BRAKE FL", 310 - (t % 60) * 2, "°C"],
          ["TYRE P FL", 1.61 + wave(8, t) * 0.004, "bar"],
          ["CAN LOAD", 41 + wave(9, t * 3) * 6, "%"],
        ] as const;
        ch.forEach(([name, v, u], i) => {
          const col = i % 2, row = Math.floor(i / 2);
          const x = 10 * s + col * (w / 2), y = top + 8 * s + row * ((h - top - 14 * s) / 5);
          g.fillStyle = "#101622";
          g.fillRect(x, y, w / 2 - 20 * s, (h - top - 30 * s) / 5);
          g.fillStyle = DIM;
          font(10);
          g.fillText(name, x + 8 * s, y + 14 * s);
          g.fillStyle = INK;
          font(20, 800);
          g.fillText(`${typeof v === "number" ? v.toFixed(v < 20 ? 2 : 0) : v}`, x + 8 * s, y + 38 * s);
          g.fillStyle = DIM;
          font(10);
          g.fillText(u, x + 100 * s, y + 38 * s);
          g.fillStyle = (Math.floor(t * 4 + i) % 7 === 0 ? "#5cff7a" : "#1d4b2a");
          g.beginPath();
          g.arc(x + w / 2 - 34 * s, y + 20 * s, 4 * s, 0, Math.PI * 2);
          g.fill();
        });
        break;
      }
      const H = (h - top - 10 * s) / 3;
      const names = ["SPEED", "THROTTLE", "BRAKE"];
      const cols = ["#29d8ff", "#7cff6b", "#ff5a5a"];
      for (let k = 0; k < 3; k++) {
        const y0 = top + k * H;
        grid(g, 6 * s, y0 + 4 * s, w - 12 * s, H - 8 * s, 8, 2);
        g.fillStyle = DIM;
        font(10);
        g.fillText(names[k], 10 * s, y0 + 16 * s);
        g.strokeStyle = cols[k];
        g.lineWidth = 2 * s;
        g.beginPath();
        for (let x = 0; x <= w - 12 * s; x += 3 * s) {
          const fr = ((t / 85 + x / (w * 1.4)) % 1 + 1) % 1;
          const v = speedAt(fr);
          const dv = speedAt((fr + 0.004) % 1) - v;
          const val = k === 0 ? v / 330 : k === 1 ? (dv >= 0 ? Math.min(1, 0.3 + dv / 3) : 0) : dv < -2 ? Math.min(1, -dv / 9) : 0;
          const y = y0 + H - 6 * s - val * (H - 16 * s);
          if (x === 0) g.moveTo(6 * s + x, y);
          else g.lineTo(6 * s + x, y);
        }
        g.stroke();
      }
      break;
    }
    case "map": {
      header(g, w, s, A, "Track · positions", f.nextRound ?? "");
      const cx = w / 2, cy = top + (h - top) / 2, R = Math.min(w / 3.2, (h - top) / 1.9);
      g.strokeStyle = "#2a3344";
      g.lineWidth = 12 * s;
      g.beginPath();
      for (let a = 0; a <= Math.PI * 2 + 0.01; a += 0.04) {
        const [x, y] = track(a);
        if (a === 0) g.moveTo(cx + x * R, cy + y * R);
        else g.lineTo(cx + x * R, cy + y * R);
      }
      g.stroke();
      g.strokeStyle = INK;
      g.lineWidth = 2.5 * s;
      g.stroke();
      for (let i = 0; i < 12; i++) {
        const a = ((t * 0.074 - i * 0.065) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
        const [x, y] = track(a);
        g.fillStyle = i === 3 ? A : `hsl(${(i * 47) % 360} 60% 60%)`;
        g.beginPath();
        g.arc(cx + x * R, cy + y * R, (i === 3 ? 7 : 5) * s, 0, Math.PI * 2);
        g.fill();
        if (i === 3) {
          g.fillStyle = INK;
          font(11);
          g.fillText(f.number, cx + x * R + 9 * s, cy + y * R - 6 * s);
        }
      }
      break;
    }
    case "tyres":
    case "blankets": {
      const bl = spec.kind === "blankets";
      header(g, w, s, A, bl ? "Tyre blankets · controller" : "Tyres · surface and carcass", bl ? "set 80 °C front · 70 °C rear" : "live");
      const pos = ["FL", "FR", "RL", "RR"];
      pos.forEach((p, i) => {
        const x = 20 * s + (i % 2) * (w / 2), y = top + 10 * s + Math.floor(i / 2) * ((h - top) / 2);
        const tw = w / 2 - 40 * s, th = (h - top) / 2 - 20 * s;
        g.fillStyle = DIM;
        font(11);
        g.fillText(p, x, y + 10 * s);
        const base = bl ? (i < 2 ? 79 : 69) + wave(i, t / 3) * 0.6 : 92 + i * 3 + wave(i, t) * 4;
        for (let k = 0; k < 3; k++) {
          const v = base + (k - 1) * (bl ? 0.4 : 3) + wave(i * 3 + k, t * 1.7) * (bl ? 0.3 : 2);
          const hue = Math.max(0, Math.min(240, 240 - (v - (bl ? 60 : 70)) * (bl ? 8 : 4.5)));
          g.fillStyle = `hsl(${hue} 85% 50%)`;
          g.fillRect(x + (k * tw) / 3, y + 16 * s, tw / 3 - 3 * s, th - 30 * s);
          g.fillStyle = BG;
          font(14, 800);
          g.fillText(v.toFixed(0), x + (k * tw) / 3 + 8 * s, y + 16 * s + (th - 30 * s) / 2 + 5 * s);
        }
        g.fillStyle = INK;
        font(11);
        g.fillText(bl ? `${(Math.floor(t / 60) % 90) + 15} min on` : `${(1.6 + wave(i, t / 5) * 0.01).toFixed(2)} bar`, x, y + th);
      });
      break;
    }
    case "strategy": {
      const n = 1000 + Math.floor(t * 37) % 9000;
      header(g, w, s, A, "Strategy model · race simulations", `${n.toLocaleString()} runs`);
      grid(g, 10 * s, top + 6 * s, w - 20 * s, h - top - 60 * s, 10, 4);
      const plans = [
        { name: "1 STOP · M-H · L24", col: "#ffd84a", off: 0 },
        { name: "2 STOP · S-M-S · L15/L33", col: "#ff5a5a", off: 1.5 },
        { name: "1 STOP · S-H · L18", col: "#e6e9ef", off: -1.1 },
      ];
      const H = h - top - 60 * s;
      plans.forEach((p, k) => {
        g.strokeStyle = p.col;
        g.lineWidth = 2 * s;
        g.beginPath();
        for (let i = 0; i <= 50; i++) {
          const x = 10 * s + (i / 50) * (w - 20 * s);
          const lap = i;
          const stop = k === 1 ? (lap > 15 ? 21 : 0) + (lap > 33 ? 21 : 0) : lap > (k === 0 ? 24 : 18) ? 21 : 0;
          const gap = stop - lap * (0.35 + k * 0.05) + wave(k, t / 3 + i / 9) * 1.2 + p.off;
          const y = top + 6 * s + H / 2 - gap * (H / 60);
          if (i === 0) g.moveTo(x, y);
          else g.lineTo(x, y);
        }
        g.stroke();
        const win = [41 + wave(k, t / 6) * 3, 33 + wave(k + 1, t / 6) * 3, 26 + wave(k + 2, t / 6) * 3][k];
        g.fillStyle = p.col;
        font(11);
        g.fillText(`${p.name}  ·  P(win) ${win.toFixed(1)}%`, 12 * s, h - 40 * s + k * 14 * s);
      });
      break;
    }
    case "weather": {
      header(g, w, s, A, "Weather · radar", `rain risk ${(18 + wave(4, t / 20) * 10).toFixed(0)}%`);
      g.fillStyle = "#0d1420";
      g.fillRect(6 * s, top, w - 12 * s, h - top - 6 * s);
      for (let i = 0; i < 9; i++) {
        const x = ((i * 97 + t * 6 * s) % (w + 120 * s)) - 60 * s;
        const y = top + ((i * 53) % (h - top));
        const r = (24 + (i % 4) * 14) * s;
        const grd = g.createRadialGradient(x, y, 2, x, y, r);
        grd.addColorStop(0, i % 3 === 0 ? "rgba(255,216,74,.75)" : "rgba(60,170,255,.65)");
        grd.addColorStop(1, "rgba(60,170,255,0)");
        g.fillStyle = grd;
        g.fillRect(x - r, y - r, r * 2, r * 2);
      }
      g.strokeStyle = INK;
      g.lineWidth = 2 * s;
      g.beginPath();
      for (let a = 0; a <= Math.PI * 2 + 0.01; a += 0.05) {
        const [x, y] = track(a);
        const px = w / 2 + x * 60 * s, py = top + (h - top) / 2 + y * 60 * s;
        if (a === 0) g.moveTo(px, py);
        else g.lineTo(px, py);
      }
      g.stroke();
      break;
    }
    case "ers":
    case "engine": {
      const eng = spec.kind === "engine";
      header(g, w, s, A, eng ? "Power unit · dyno run" : "ERS · state of charge and deploy", eng ? `PU-${(seed % 4) + 2} · ${Math.floor(t / 30) % 2 ? "warm-up" : "map 3"}` : "race map");
      grid(g, 10 * s, top + 6 * s, w - 20 * s, h - top - 40 * s, 10, 4);
      const H = h - top - 40 * s;
      const lines = eng ? [["RPM", "#29d8ff"], ["OIL P", "#ffd84a"], ["EGT", "#ff5a5a"]] : [["SOC", "#7cff6b"], ["DEPLOY", "#29d8ff"], ["HARVEST", "#ffd84a"]];
      lines.forEach(([name, col], k) => {
        g.strokeStyle = col;
        g.lineWidth = 2 * s;
        g.beginPath();
        for (let x = 0; x <= w - 20 * s; x += 3 * s) {
          const fr = t / 20 + x / (w * 0.7);
          const v = eng ? 0.5 + 0.35 * Math.sin(fr * 2 + k) * (k === 0 ? 1 : 0.6) + wave(k, fr * 4) * 0.05 : k === 0 ? 0.6 + 0.25 * Math.sin(fr) : Math.max(0, Math.sin(fr * 3 + k * 2)) * 0.8;
          const y = top + 6 * s + H - v * H;
          if (x === 0) g.moveTo(10 * s + x, y);
          else g.lineTo(10 * s + x, y);
        }
        g.stroke();
        g.fillStyle = col;
        font(11);
        g.fillText(name, (12 + k * 90) * s, h - 14 * s);
      });
      break;
    }
    case "terminal":
    case "radio": {
      const radio = spec.kind === "radio";
      header(g, w, s, A, radio ? "Team radio · log" : "Data jobs · terminal", radio ? "channel 1" : "running");
      const jobs = radio
        ? ["ENG: box this lap, box this lap", "DRV: copy", "ENG: target 1:24.3, tyres are good", "STRAT: plan B is live", "ENG: lift and coast turn 11", "DRV: rear is going away", "ENG: understood, 4 more laps", "PIT: crew ready, mediums"]
        : [
            "$ sim run strategy --runs 10000 --track next",
            "  batch {n}/100 · mean gap -2.41 s",
            "$ setup-solver --objective laptime",
            "  ride height F 32.5 R 74.0 · wing 6/8",
            "  iter {n} · Δ -0.018 s",
            "$ tyre-model fit --stint 2 --compound M",
            "  deg 0.071 s/lap · r² 0.94",
            "$ umbilical sync car-01",
            "  420 channels · 12.4 MB · ok",
            "$ correlate cfd-run-{n} windtunnel",
            "  ΔCL 0.6% · ΔCD 0.2% · within band",
          ];
      const lh = 16 * s;
      const shift = Math.floor(t * (radio ? 0.6 : 2.2));
      const count = Math.floor((h - top) / lh) - 1;
      font(radio ? 13 : 12, 600);
      for (let i = 0; i < count; i++) {
        const line = jobs[(shift + i) % jobs.length].replace("{n}", `${(shift + i) % 100}`);
        g.fillStyle = line.startsWith("$") ? "#7cff6b" : radio ? (line.startsWith("DRV") ? "#ffd84a" : INK) : "#b7c0cf";
        g.font = `600 ${(radio ? 13 : 12) * s}px "JetBrains Mono", Menlo, monospace`;
        g.fillText(line, 10 * s, top + 16 * s + i * lh);
      }
      if (!radio && Math.floor(t * 2) % 2) {
        g.fillStyle = "#7cff6b";
        g.fillRect(10 * s, top + 16 * s + (count - 1) * lh + 4 * s, 8 * s, 2 * s);
      }
      break;
    }
    case "aero": {
      header(g, w, s, A, "Aero · CFD pressure on the front wing", `run ${410 + (Math.floor(t / 20) % 30)}`);
      const H = h - top - 10 * s;
      for (let y = 0; y < H; y += 6 * s) {
        for (let x = 0; x < w; x += 6 * s) {
          const fx = x / w, fy = y / H;
          const v = Math.sin(fx * 7 + t * 0.3) * 0.3 + Math.exp(-(((fy - 0.5) * 4) ** 2)) * (0.7 - fx * 0.5) + wave(fx * 9, fy * 6 + t * 0.2) * 0.1;
          g.fillStyle = `hsl(${Math.max(0, Math.min(240, 240 - v * 240))} 80% 45%)`;
          g.fillRect(x, top + y, 6 * s, 6 * s);
        }
      }
      g.fillStyle = "#0a0d13";
      g.beginPath();
      g.ellipse(w / 2, top + H / 2, w * 0.32, H * 0.08, -0.08, 0, Math.PI * 2);
      g.fill();
      break;
    }
    case "onboard": {
      header(g, w, s, A, `Onboard · car ${f.number}`, "live");
      const H = h - top;
      const sky = g.createLinearGradient(0, top, 0, top + H * 0.45);
      sky.addColorStop(0, "#4b7fb8");
      sky.addColorStop(1, "#a9c9e8");
      g.fillStyle = sky;
      g.fillRect(0, top, w, H * 0.45);
      g.fillStyle = "#3e6b34";
      g.fillRect(0, top + H * 0.45, w, H * 0.55);
      const bend = Math.sin(t * 0.4) * 0.35;
      g.fillStyle = "#3a3d43";
      g.beginPath();
      g.moveTo(w * (0.5 + bend * 0.2) - 6 * s, top + H * 0.45);
      g.lineTo(w * (0.5 + bend * 0.2) + 6 * s, top + H * 0.45);
      g.lineTo(w * 0.95, top + H);
      g.lineTo(w * 0.05, top + H);
      g.fill();
      for (let k = 0; k < 8; k++) {
        const z = ((k / 8 + t * 0.9) % 1);
        const y = top + H * 0.45 + z * z * H * 0.55;
        const half = 6 * s + z * z * w * 0.45;
        const cx = w * (0.5 + bend * 0.2 * (1 - z));
        g.fillStyle = k % 2 ? "#d22" : "#eee";
        g.fillRect(cx - half - 10 * s * z, y, 10 * s * z + 2, 4 * s * z + 1);
        g.fillRect(cx + half, y, 10 * s * z + 2, 4 * s * z + 1);
      }
      g.fillStyle = "#111";
      g.fillRect(w * 0.3, top + H * 0.82, w * 0.4, H * 0.18);
      g.fillStyle = A;
      font(14, 800);
      g.textAlign = "center";
      g.fillText(`${Math.round(speedAt((t / 85) % 1))} km/h`, w / 2, top + H * 0.94);
      g.textAlign = "left";
      break;
    }
    case "crew": {
      header(g, w, s, A, f.crew ? `Pit crew · level ${f.crew.level} · drill ${Math.round(f.crew.drill * 100)}%` : "Pit crew");
      const rows = f.crew ? [...f.crew.race.slice(0, 5).map((r) => ({ tag: `race · lap ${r.lap}`, v: r.stationaryS, bad: !!r.error })), ...f.crew.practice.slice(0, 5).map((r) => ({ tag: "practice", v: r.totalS, bad: !!r.error }))] : [];
      font(13);
      if (!rows.length) {
        g.fillStyle = DIM;
        g.fillText("No stops yet", 12 * s, top + 24 * s);
      }
      rows.slice(0, 9).forEach((r, i) => {
        const y = top + 22 * s + i * 30 * s;
        g.fillStyle = DIM;
        g.fillText(r.tag.toUpperCase(), 12 * s, y);
        g.fillStyle = r.bad ? "#ff5a4f" : A;
        g.fillRect(150 * s, y - 12 * s, Math.min(w - 230 * s, (r.v / 5) * (w - 230 * s)), 14 * s);
        g.fillStyle = r.bad ? "#ff5a4f" : INK;
        g.textAlign = "right";
        g.fillText(`${r.v.toFixed(2)} s`, w - 12 * s, y);
        g.textAlign = "left";
      });
      break;
    }
    case "parts": {
      header(g, w, s, A, "On the car · build sheet", `car ${f.number}`);
      font(15);
      const list = f.parts.length ? f.parts : ["Baseline package"];
      list.slice(0, 9).forEach((p, i) => {
        g.fillStyle = INK;
        g.fillText(`· ${p}`, 12 * s, top + 26 * s + i * 28 * s);
        g.fillStyle = "#5cff7a";
        g.textAlign = "right";
        g.fillText("FITTED", w - 12 * s, top + 26 * s + i * 28 * s);
        g.textAlign = "left";
      });
      break;
    }
    case "budget": {
      header(g, w, s, A, "Budget · cost cap");
      g.fillStyle = INK;
      font(64, 800);
      g.fillText(`${Math.round(f.budgetK).toLocaleString()}k`, 18 * s, top + 90 * s);
      g.fillStyle = DIM;
      font(13);
      g.fillText("Left this season", 20 * s, top + 118 * s);
      g.fillStyle = "#18202c";
      g.fillRect(20 * s, top + 140 * s, w - 40 * s, 16 * s);
      g.fillStyle = A;
      g.fillRect(20 * s, top + 140 * s, (w - 40 * s) * Math.max(0.05, Math.min(1, f.budgetK / 5000)), 16 * s);
      break;
    }
    case "oil": {
      header(g, w, s, A, "Oil analysis · spectrometer", `sample ${120 + (Math.floor(t / 40) % 40)} · PU-3`);
      const el = ["Fe", "Cu", "Al", "Cr", "Ni", "Pb", "Sn", "Si", "Mo", "Zn"];
      const lim = [12, 8, 6, 3, 2, 4, 3, 10, 40, 900];
      const bw = (w - 30 * s) / el.length;
      const H = h - top - 60 * s;
      el.forEach((e, i) => {
        const v = (0.25 + ((seed * (i + 3)) % 50) / 100 + wave(i, t / 8) * 0.03) * lim[i];
        const frac = Math.min(1.1, v / lim[i]);
        const x = 15 * s + i * bw;
        g.fillStyle = "#18202c";
        g.fillRect(x + 3 * s, top + 10 * s, bw - 6 * s, H);
        g.fillStyle = frac > 0.8 ? "#ffd84a" : "#29d8ff";
        g.fillRect(x + 3 * s, top + 10 * s + H - frac * H * 0.9, bw - 6 * s, frac * H * 0.9);
        g.fillStyle = INK;
        font(12);
        g.fillText(e, x + 6 * s, h - 34 * s);
        g.fillStyle = DIM;
        font(10);
        g.fillText(`${v.toFixed(v > 100 ? 0 : 1)}`, x + 6 * s, h - 18 * s);
      });
      g.fillStyle = "#5cff7a";
      font(11);
      g.textAlign = "right";
      g.fillText("ppm · within limits", w - 12 * s, h - 4 * s);
      g.textAlign = "left";
      break;
    }
    case "cure": {
      const cycle = (t / 2) % 240;
      header(g, w, s, A, "Oven · cure cycle · front wing endplate repair", `${Math.floor(cycle)} / 240 min`);
      grid(g, 10 * s, top + 6 * s, w - 20 * s, h - top - 46 * s, 8, 4);
      const H = h - top - 46 * s;
      const prof = (m: number) => (m < 40 ? 20 + (m / 40) * 100 : m < 160 ? 120 : m < 200 ? 120 - ((m - 160) / 40) * 90 : 30);
      g.strokeStyle = "#3a4556";
      g.lineWidth = 2 * s;
      g.beginPath();
      for (let m = 0; m <= 240; m += 2) {
        const x = 10 * s + (m / 240) * (w - 20 * s), y = top + 6 * s + H - (prof(m) / 140) * H;
        if (m === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.stroke();
      g.strokeStyle = "#ff8a3a";
      g.beginPath();
      for (let m = 0; m <= cycle; m += 2) {
        const x = 10 * s + (m / 240) * (w - 20 * s), y = top + 6 * s + H - ((prof(m) + wave(m, 0) * 0.8) / 140) * H;
        if (m === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.stroke();
      g.fillStyle = INK;
      font(13);
      g.fillText(`${prof(cycle).toFixed(1)} °C  ·  vacuum -0.95 bar  ·  ramp 2.5 °C/min`, 12 * s, h - 14 * s);
      break;
    }
    case "driver": {
      header(g, w, s, A, `Car ${f.number} · driver`, "garage");
      font(13);
      const rows: [string, string][] = [
        ["SESSION", "FP2 · 34:12"],
        ["LAST LAP", `1:24.${(312 + (Math.floor(t / 40) % 400)).toString().padStart(3, "0")}`],
        ["BEST", "1:23.904"],
        ["POSITION", "P4"],
        ["TYRES", "M · 6 laps"],
        ["FUEL", `${(42 - (t / 60) % 10).toFixed(1)} kg`],
        ["NEXT RUN", "high fuel · 8 laps"],
      ];
      rows.forEach(([k, v], i) => {
        const y = top + 24 * s + i * ((h - top - 20 * s) / rows.length);
        g.fillStyle = DIM;
        g.fillText(k, 14 * s, y);
        g.fillStyle = INK;
        g.textAlign = "right";
        g.fillText(v, w - 14 * s, y);
        g.textAlign = "left";
      });
      break;
    }
    case "fuel": {
      header(g, w, s, A, "Fuel rig · car 01", "metered");
      const kg = 10 + ((t * 0.8) % 90);
      g.fillStyle = INK;
      font(54, 800);
      g.fillText(`${kg.toFixed(1)} kg`, 18 * s, top + 74 * s);
      g.fillStyle = DIM;
      font(13);
      g.fillText(`target 100.0 kg · ${(18 + wave(1, t) * 0.4).toFixed(1)} °C · bonded · sample sealed`, 20 * s, top + 104 * s);
      g.fillStyle = "#18202c";
      g.fillRect(20 * s, top + 124 * s, w - 40 * s, 16 * s);
      g.fillStyle = A;
      g.fillRect(20 * s, top + 124 * s, (w - 40 * s) * (kg / 100), 16 * s);
      break;
    }
  }
  g.restore();
}

/** The room's live screens: slots redrawn a few per frame */
export class LiveScreens {
  private next = 0;
  private acc = 0;
  constructor(readonly slots: ScreenSlot[]) {}

  /** Redraws everything now (a new set of facts) */
  drawAll(t: number, f: ScreenFacts): void {
    for (const s of this.slots) this.draw(s, t, f);
  }

  /** Each frame: about `perSecond` redraws a second, round the slots */
  update(dt: number, t: number, f: ScreenFacts, perSecond = 40): void {
    if (!this.slots.length) return;
    this.acc += dt * perSecond;
    let n = Math.min(this.slots.length, Math.floor(this.acc));
    this.acc -= n;
    while (n-- > 0) {
      this.draw(this.slots[this.next], t, f);
      this.next = (this.next + 1) % this.slots.length;
    }
  }

  private draw(s: ScreenSlot, t: number, f: ScreenFacts): void {
    const c = s.tex.image as HTMLCanvasElement;
    const g = c.getContext("2d");
    if (!g) return;
    drawScreen(s.spec, g, c.width, c.height, t, f);
    s.tex.needsUpdate = true;
  }

  byId(id: string): ScreenSlot | undefined {
    return this.slots.find((s) => s.spec.id === id);
  }
}

/** A registry the garage's builders make their screens through: a canvas texture and a spec per screen */
export class ScreenRegistry {
  readonly slots: ScreenSlot[] = [];
  private n = 0;
  make(kind: ScreenKind, title: string, owner: string, w = 512, h = 320): THREE.CanvasTexture {
    const c = typeof document !== "undefined" ? document.createElement("canvas") : ({ width: w, height: h, getContext: () => null } as unknown as HTMLCanvasElement);
    c.width = w;
    c.height = h;
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    this.slots.push({ spec: { id: `${kind}-${this.n++}`, kind, title, owner }, tex });
    return tex;
  }
  /** Marks each mesh showing a slot's texture with that slot's id (for a click on it) */
  tag(root: THREE.Object3D): void {
    const byTex = new Map(this.slots.map((s) => [s.tex, s.spec.id]));
    root.traverse((o) => {
      const m = o as THREE.Mesh;
      const map = (m.material as THREE.MeshBasicMaterial | undefined)?.map as THREE.CanvasTexture | undefined;
      if (m.isMesh && map && byTex.has(map)) m.userData.screen = byTex.get(map);
    });
  }
}
