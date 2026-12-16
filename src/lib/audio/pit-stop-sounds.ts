/**
 * The sounds of a pit stop, synthesised (Web Audio, no files): the wheel guns' rattle off and on at each corner, the
 * jacks going under and the car dropping, the nose crew's clunk at a wing change, the release light's click. Played
 * from the crew's own plan (pit-crew.ts), so what you hear is what the crew does, at the moment it does it.
 */
import type { ServicePlan } from "@/lib/sim/pit/pit-crew";

type Cue = { at: number; kind: "gunOff" | "gunOn" | "jackUp" | "jackDown" | "wing" | "release"; pan: number };

export class PitStopSounds {
  private ctx: AudioContext | null = null;
  private noise: AudioBuffer | null = null;
  private plan: ServicePlan | null = null;
  private cues: Cue[] = [];
  private lastT = -1;

  /** One frame of the stop: `elapsedS` since the car stopped; `volume` 0..1; null plan: no stop under way */
  update(plan: ServicePlan | null, elapsedS: number, volume: number): void {
    if (plan !== this.plan) {
      this.plan = plan;
      this.lastT = -1;
      this.cues = plan ? cuesOf(plan) : [];
    }
    if (!plan || volume <= 0) return;
    for (const c of this.cues) if (c.at > this.lastT && c.at <= elapsedS) this.play(c, volume);
    this.lastT = elapsedS;
  }

  private ensure(): AudioContext | null {
    if (typeof window === "undefined" || !("AudioContext" in window)) return null;
    if (!this.ctx) {
      this.ctx = new AudioContext();
      const len = Math.floor(this.ctx.sampleRate * 0.6);
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
    return this.ctx;
  }

  private play(c: Cue, volume: number): void {
    const ctx = this.ensure();
    if (!ctx || !this.noise) return;
    const t = ctx.currentTime;
    const out = ctx.createGain();
    const pan = ctx.createStereoPanner();
    pan.pan.value = c.pan;
    out.connect(pan).connect(ctx.destination);
    if (c.kind === "gunOff" || c.kind === "gunOn") {
      // an impact gun: a fast rattle (noise through a band, chopped at ~45 Hz) and the motor's whine
      const n = ctx.createBufferSource();
      n.buffer = this.noise;
      const bp = ctx.createBiquadFilter();
      bp.type = "bandpass";
      bp.frequency.value = c.kind === "gunOff" ? 2400 : 2000;
      bp.Q.value = 1.4;
      const chop = ctx.createGain();
      const lfo = ctx.createOscillator();
      lfo.frequency.value = 46;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 0.5;
      chop.gain.value = 0.5;
      lfo.connect(lfoGain).connect(chop.gain);
      n.connect(bp).connect(chop).connect(out);
      const whine = ctx.createOscillator();
      whine.type = "sawtooth";
      whine.frequency.setValueAtTime(c.kind === "gunOff" ? 900 : 760, t);
      whine.frequency.linearRampToValueAtTime(c.kind === "gunOff" ? 1250 : 980, t + 0.22);
      const wg = ctx.createGain();
      wg.gain.value = 0.05;
      whine.connect(wg).connect(out);
      const dur = 0.26;
      out.gain.setValueAtTime(0, t);
      out.gain.linearRampToValueAtTime(0.55 * volume, t + 0.01);
      out.gain.setValueAtTime(0.55 * volume, t + dur - 0.04);
      out.gain.linearRampToValueAtTime(0, t + dur);
      for (const s of [n, lfo, whine]) {
        s.start(t);
        s.stop(t + dur + 0.02);
      }
      return;
    }
    // thuds and clunks: a low sine drop with a little noise on the hit
    const o = ctx.createOscillator();
    o.type = "sine";
    const f0 = c.kind === "jackDown" ? 95 : c.kind === "jackUp" ? 140 : c.kind === "wing" ? 220 : 1800;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(30, f0 * 0.45), t + 0.12);
    const n = ctx.createBufferSource();
    n.buffer = this.noise;
    const lp = ctx.createBiquadFilter();
    lp.type = c.kind === "release" ? "highpass" : "lowpass";
    lp.frequency.value = c.kind === "release" ? 3000 : 900;
    const ng = ctx.createGain();
    ng.gain.value = c.kind === "release" ? 0.08 : 0.25;
    n.connect(lp).connect(ng).connect(out);
    o.connect(out);
    const dur = c.kind === "release" ? 0.05 : 0.18;
    const peak = (c.kind === "release" ? 0.25 : 0.7) * volume;
    out.gain.setValueAtTime(peak, t);
    out.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.start(t);
    n.start(t);
    o.stop(t + dur + 0.02);
    n.stop(t + dur + 0.02);
  }
}

/** The plan as sound cues: each corner's gun off and on, the jacks, the wing, the release */
function cuesOf(p: ServicePlan): Cue[] {
  const pans = [-0.45, 0.45, -0.3, 0.3];
  const cues: Cue[] = [{ at: Math.max(0.01, p.jackUpS - 0.05), kind: "jackUp", pan: 0 }];
  p.corners.forEach((c, i) => {
    cues.push({ at: c.gunOffS, kind: "gunOff", pan: pans[i] });
    cues.push({ at: c.wheelOnS + 0.04, kind: "gunOn", pan: pans[i] });
  });
  if (p.wing) cues.push({ at: p.wing.offS, kind: "wing", pan: 0 }, { at: p.wing.onS, kind: "wing", pan: 0 });
  cues.push({ at: p.jackDownS, kind: "jackDown", pan: 0 }, { at: p.releaseS, kind: "release", pan: 0.2 });
  return cues.sort((a, b) => a.at - b.at);
}
