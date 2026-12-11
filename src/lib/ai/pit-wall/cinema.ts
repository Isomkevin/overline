/**
 * The pit wall's and the broadcast's look and sound: how a panel arrives (a broadcast-graphics wipe, a scanline,
 * a glitch when it's urgent), the letterbox for the briefing and the debrief, and the radio's chirp and the
 * Overlord's low sting. CSS injected once; sounds made with Web Audio (no files, nothing to download).
 */

const CSS = `
@keyframes pw-in { 0% { transform: translateX(60px) skewX(-12deg); opacity: 0; filter: blur(6px) } 55% { transform: translateX(-6px) skewX(2deg); opacity: 1; filter: blur(0) } 100% { transform: none } }
@keyframes pw-scan { 0% { top: -20% } 100% { top: 120% } }
@keyframes pw-rgb { 0%, 100% { text-shadow: none } 20% { text-shadow: -2px 0 #f43f5e, 2px 0 #22d3ee } 40% { text-shadow: 2px 0 #f43f5e, -2px 0 #22d3ee } 60% { text-shadow: none } }
@keyframes pw-urgent { 0%, 100% { box-shadow: 0 10px 30px rgba(0,0,0,.45), 0 0 0 0 rgba(244,63,94,0) } 50% { box-shadow: 0 10px 30px rgba(0,0,0,.45), 0 0 0 3px rgba(244,63,94,.55) } }
@keyframes pw-glitch { 0%, 92%, 100% { clip-path: none; transform: none } 93% { clip-path: inset(10% 0 60% 0); transform: translateX(-4px) } 95% { clip-path: inset(50% 0 20% 0); transform: translateX(4px) } 97% { clip-path: inset(30% 0 40% 0); transform: translateX(-2px) } }
@keyframes pw-fill { from { width: 0 } }
@keyframes pw-row { from { opacity: 0; transform: translateX(14px) } }
.pw-wall { position: relative; overflow: hidden; animation: pw-in .45s cubic-bezier(.2,.9,.2,1) both; }
.pw-wall::after { content: ""; position: absolute; left: 0; right: 0; height: 40%; pointer-events: none; background: linear-gradient(180deg, transparent, rgba(204,255,0,.08), transparent); animation: pw-scan 1.1s ease-out .1s both; }
.pw-wall > * { animation: pw-row .35s ease-out both; }
.pw-wall > *:nth-child(2) { animation-delay: .06s } .pw-wall > *:nth-child(3) { animation-delay: .12s } .pw-wall > *:nth-child(4) { animation-delay: .18s }
.pw-wall > *:nth-child(5) { animation-delay: .24s } .pw-wall > *:nth-child(6) { animation-delay: .3s } .pw-wall > *:nth-child(7) { animation-delay: .36s }
.pw-tone-urgent { animation: pw-in .45s cubic-bezier(.2,.9,.2,1) both, pw-urgent 1.1s ease-in-out .45s 4; }
.pw-tone-urgent > *:nth-child(2) { animation: pw-row .35s ease-out both, pw-rgb .6s steps(2) .4s 2, pw-glitch 2.4s steps(1) 1s 2; }
.pw-meter-fill { animation: pw-fill .9s cubic-bezier(.2,.9,.2,1) .2s both; }
.pw-flag-cheq { background-image: repeating-conic-gradient(#fff 0 25%, #111 0 50%) !important; background-size: 14px 14px !important; }

@keyframes bc-bars { from { height: 0 } }
@keyframes bc-in { 0% { opacity: 0; transform: translateY(18px) scale(.985); filter: blur(8px) } 100% { opacity: 1; transform: none; filter: none } }
@keyframes bc-title { 0% { clip-path: inset(0 100% 0 0) } 100% { clip-path: inset(0 0 0 0) } }
@keyframes bc-flicker { 0%, 100% { opacity: 1 } 47% { opacity: 1 } 48% { opacity: .55 } 50% { opacity: 1 } 73% { opacity: .8 } 74% { opacity: 1 } }
@keyframes bc-stamp { 0% { transform: rotate(-4deg) scale(2.6); opacity: 0 } 70% { transform: rotate(-4deg) scale(.92); opacity: 1 } 100% { transform: rotate(-4deg) scale(1) } }
@keyframes bc-grow { from { transform: scaleY(0) } }
@keyframes bc-grain { 0% { transform: translate(0,0) } 25% { transform: translate(-3%,2%) } 50% { transform: translate(2%,-3%) } 75% { transform: translate(-2%,-1%) } 100% { transform: translate(0,0) } }
@keyframes bc-sigil { 0%, 100% { text-shadow: 0 0 18px #ef233c } 50% { text-shadow: 0 0 34px #ef233c, 0 0 60px #7f1d1d } }
.bc-overlay { position: absolute; inset: 0; z-index: 44; display: flex; align-items: center; justify-content: center; pointer-events: auto; }
.bc-overlay::before { content: ""; position: absolute; inset: 0; background: radial-gradient(ellipse at center, rgba(4,5,8,.55), rgba(4,5,8,.9)); }
.bc-overlay.bc-v-overlord::before { background: radial-gradient(ellipse at center, rgba(40,4,8,.55), rgba(6,2,3,.93)); }
.bc-bar { transform-origin: bottom; animation: bc-grow .7s cubic-bezier(.2,.9,.2,1) .5s both; }
.bc-letter { position: absolute; left: 0; right: 0; height: 9vh; background: #000; animation: bc-bars .6s cubic-bezier(.2,.9,.2,1) both; z-index: 1; }
.bc-letter.top { top: 0 } .bc-letter.bottom { bottom: 0 }
.bc-grain { position: absolute; inset: -10%; opacity: .07; pointer-events: none; z-index: 1;
  background-image: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='160' height='160'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2'/></filter><rect width='160' height='160' filter='url(%23n)'/></svg>");
  animation: bc-grain .5s steps(4) infinite; }
.bc-stage { position: relative; z-index: 2; animation: bc-in .7s cubic-bezier(.2,.9,.2,1) .35s both; }
.bc-title { display: block; animation: bc-title .9s cubic-bezier(.7,0,.2,1) .6s both; }
.bc-overlord .bc-title { animation: bc-title .9s cubic-bezier(.7,0,.2,1) .6s both, bc-flicker 3.2s linear 1.6s infinite; }
.bc-decree span:first-child { animation: bc-sigil 2.4s ease-in-out infinite; }
.bc-grid > * { animation: bc-in .55s cubic-bezier(.2,.9,.2,1) both; }
.bc-grid > *:nth-child(1) { animation-delay: .9s } .bc-grid > *:nth-child(2) { animation-delay: 1.1s } .bc-grid > *:nth-child(3) { animation-delay: 1.3s }
.bc-grid > *:nth-child(4) { animation-delay: 1.5s } .bc-grid > *:nth-child(5) { animation-delay: 1.7s } .bc-grid > *:nth-child(6) { animation-delay: 1.9s }
.bc-stamp { animation: bc-stamp .5s cubic-bezier(.2,.9,.2,1) 2.1s both; }
/* In the race: see-through, out of the way, dismissed with a CRT switch-off */
@keyframes pw-off { 0% { transform: none; filter: none; opacity: 1 } 35% { transform: scale(1.02, .04); filter: brightness(3) saturate(0); opacity: 1 } 70% { transform: scale(.02, .02); filter: brightness(4); opacity: .9 } 100% { transform: scale(0, 0); opacity: 0 } }
@keyframes pw-dot { 0% { opacity: 0 } 60% { opacity: 1; box-shadow: 0 0 18px 6px #ccff00 } 100% { opacity: 0 } }
.pw-host { transition: opacity .5s ease, transform .5s ease; }
.pw-host .pw-wall { background: linear-gradient(180deg, rgba(10,12,16,.68), rgba(10,12,16,.5)) !important; backdrop-filter: blur(6px) saturate(1.2); -webkit-backdrop-filter: blur(6px) saturate(1.2); }
.pw-host.pw-ghost { opacity: .5; transform: translateX(10px) scale(.97); }
.pw-host.pw-ghost:hover, .pw-host:hover { opacity: 1; transform: none; }
.pw-host.pw-ghost .pw-wall::after { animation: none; }
.pw-host.pw-leaving { animation: pw-off .32s cubic-bezier(.6,0,.9,.4) both; transform-origin: 50% 50%; pointer-events: none !important; }
.pw-x { all: unset; cursor: pointer; display: inline-flex; align-items: center; gap: 6px; padding: 3px 8px; border-radius: 4px; background: rgba(8,10,14,.6); color: rgba(244,246,248,.6); font: 700 10px system-ui, sans-serif; letter-spacing: .12em; text-transform: uppercase; }
.pw-x:hover { color: #0b0d10; background: #ccff00; }
.pw-x kbd { font: 700 10px ui-monospace, monospace; padding: 0 4px; border: 1px solid currentColor; border-radius: 3px; opacity: .8; }
.bc-hud { position: absolute; top: 74px; left: 18px; z-index: 44; pointer-events: auto; transform-origin: top left; transform: scale(.5); opacity: .9; transition: opacity .4s, transform .4s; animation: pw-in .5s cubic-bezier(.2,.9,.2,1) both; }
.bc-hud .bc-stage { animation: none; }
.bc-hud.bc-dim { opacity: .55; }
.bc-hud:hover { opacity: 1; }
.bc-hud > .pw-x { position: absolute; top: -26px; left: 0; transform: scale(1.4); transform-origin: top left; }
.bc-hud.pw-leaving { animation: pw-off .34s cubic-bezier(.6,0,.9,.4) both; transform-origin: 30% 30%; }
.bc-hint { position: absolute; bottom: calc(9vh + 14px); left: 50%; transform: translateX(-50%); z-index: 2; font: 700 11px system-ui; letter-spacing: .2em; color: rgba(244,246,248,.5); text-transform: uppercase; }
`;

let injected = false;
export function injectCinemaCss(): void {
  if (injected || typeof document === "undefined") return;
  injected = true;
  const s = document.createElement("style");
  s.dataset.overline = "pit-wall";
  s.textContent = CSS;
  document.head.appendChild(s);
}

let ctx: AudioContext | null = null;
const audio = (): AudioContext | null => {
  if (typeof window === "undefined") return null;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
};

/** A short burst of radio static */
function noise(a: AudioContext, at: number, dur: number, gain: number, dest: AudioNode) {
  const buf = a.createBuffer(1, Math.ceil(a.sampleRate * dur), a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
  const src = a.createBufferSource();
  src.buffer = buf;
  const bp = a.createBiquadFilter();
  bp.type = "bandpass";
  bp.frequency.value = 1800;
  bp.Q.value = 0.9;
  const g = a.createGain();
  g.gain.value = gain;
  src.connect(bp).connect(g).connect(dest);
  src.start(at);
}

/** The team radio opening: a click of static and two beeps. `volume` 0..1 */
export function radioChirp(volume: number, urgent = false): void {
  const a = audio();
  if (!a || volume <= 0) return;
  const out = a.createGain();
  out.gain.value = 0.25 * volume;
  out.connect(a.destination);
  const t = a.currentTime + 0.01;
  noise(a, t, 0.09, 0.6, out);
  const beeps = urgent ? [1320, 1320, 1320] : [1180, 1560];
  beeps.forEach((f, i) => {
    const o = a.createOscillator();
    const g = a.createGain();
    o.type = "square";
    o.frequency.value = f;
    g.gain.setValueAtTime(0, t + 0.1 + i * 0.11);
    g.gain.linearRampToValueAtTime(0.18, t + 0.11 + i * 0.11);
    g.gain.linearRampToValueAtTime(0, t + 0.18 + i * 0.11);
    o.connect(g).connect(out);
    o.start(t + 0.1 + i * 0.11);
    o.stop(t + 0.2 + i * 0.11);
  });
}

/** The radio keying off: a click and a tail of static, for a panel switched off */
export function radioOff(volume: number): void {
  const a = audio();
  if (!a || volume <= 0) return;
  const out = a.createGain();
  out.gain.value = 0.22 * volume;
  out.connect(a.destination);
  const t = a.currentTime + 0.01;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = "triangle";
  o.frequency.setValueAtTime(900, t);
  o.frequency.exponentialRampToValueAtTime(90, t + 0.18);
  g.gain.setValueAtTime(0.35, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
  o.connect(g).connect(out);
  o.start(t);
  o.stop(t + 0.22);
  noise(a, t + 0.03, 0.12, 0.35, out);
}

/** The Overlord's sting: a sub drop under a rising hiss */
export function overlordSting(volume: number): void {
  const a = audio();
  if (!a || volume <= 0) return;
  const out = a.createGain();
  out.gain.value = 0.5 * volume;
  out.connect(a.destination);
  const t = a.currentTime + 0.02;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = "sine";
  o.frequency.setValueAtTime(110, t);
  o.frequency.exponentialRampToValueAtTime(32, t + 1.6);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.9, t + 0.05);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 2.2);
  o.connect(g).connect(out);
  o.start(t);
  o.stop(t + 2.3);
  const o2 = a.createOscillator();
  const g2 = a.createGain();
  o2.type = "sawtooth";
  o2.frequency.value = 55;
  g2.gain.setValueAtTime(0.0001, t);
  g2.gain.exponentialRampToValueAtTime(0.08, t + 0.3);
  g2.gain.exponentialRampToValueAtTime(0.0001, t + 2);
  const lp = a.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = 300;
  o2.connect(lp).connect(g2).connect(out);
  o2.start(t);
  o2.stop(t + 2.1);
  noise(a, t + 0.2, 1.2, 0.12, out);
}

/** The broadcast's opening: a whoosh and a low hit */
export function broadcastHit(volume: number): void {
  const a = audio();
  if (!a || volume <= 0) return;
  const out = a.createGain();
  out.gain.value = 0.4 * volume;
  out.connect(a.destination);
  const t = a.currentTime + 0.02;
  noise(a, t, 0.5, 0.35, out);
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = "triangle";
  o.frequency.setValueAtTime(180, t + 0.45);
  o.frequency.exponentialRampToValueAtTime(60, t + 0.9);
  g.gain.setValueAtTime(0.0001, t + 0.45);
  g.gain.exponentialRampToValueAtTime(0.7, t + 0.47);
  g.gain.exponentialRampToValueAtTime(0.0001, t + 1.1);
  o.connect(g).connect(out);
  o.start(t + 0.45);
  o.stop(t + 1.2);
}
