/**
 * Race commentary checks (lib/commentary), on a scripted race with no browser: the vertical slice and the rules.
 *
 *   npx tsx scripts/verify/verify-commentary.ts
 *
 * A ten-lap race of six cars: the grid, lights out, a fight for the lead that ends in a pass, the player passing a car,
 * a stop, a retirement, a fastest lap, the final lap and the flag. The engineer's radio cuts in just after the pass for
 * the lead. Run four ways: AI off (the library), a mock AI, a mock AI that invents things and fails, and commentary off.
 */
import type { RaceStatus, RaceStandingEntry } from "@/types/f1";
import { DEFAULT_COMMENTARY, applyPreset, type CommentarySettings } from "@/lib/commentary/config";
import { CommentaryDirector } from "@/lib/commentary/director";
import { mockProvider, type CommentaryAiProvider } from "@/lib/commentary/ai";
import { VoiceArbiter, type VoiceOutput } from "@/lib/commentary/voice";
import type { CommentaryLine, PlayerRole } from "@/lib/commentary/types";

let failures = 0;
const check = (ok: boolean, what: string) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failures++;
};

/** A voice that "speaks" at 16 characters a second on the test's clock */
class FakeVoice implements VoiceOutput {
  available = true;
  cur: { line: CommentaryLine; start: number; onEnd: (s: number) => void } | null = null;
  now = 0;
  log: { t: number; line: CommentaryLine }[] = [];
  get speaking() {
    return this.cur !== null;
  }
  speak(line: CommentaryLine, _v: number, onEnd: (s: number) => void) {
    this.cur = { line, start: this.now, onEnd };
    this.log.push({ t: this.now, line });
  }
  stop() {
    const c = this.cur;
    if (!c) return;
    this.cur = null;
    c.onEnd(Math.min(1, (this.now - c.start) / (c.line.text.length * 62.5)));
  }
  duck(on: boolean): "ducked" | "stopped" {
    if (on) this.stop();
    return "stopped";
  }
  advance(now: number) {
    this.now = now;
    const c = this.cur;
    if (c && now - c.start >= c.line.text.length * 62.5) {
      this.cur = null;
      c.onEnd(1);
    }
  }
}

const NAMES: Record<string, string> = { KIP: "Kiprono Mutai", LAN: "Lana Ferreira", ODE: "Odera Bassey", HAL: "Hal Jensen", RIM: "Rima Haddad", YOU: "You" };
const LAP_MS = 60_000;
const START_MS = 6_000;

/** The race at `t` ms: who is where, the gaps, the stops; a script, as the field would report it */
function raceAt(t: number): RaceStatus {
  const phase: RaceStatus["phase"] = t < START_MS ? "lights" : t >= START_MS + 10 * LAP_MS + 2000 ? "finished" : "racing";
  const lapF = Math.max(0, (t - START_MS) / LAP_MS);
  const lap = Math.min(11, Math.floor(lapF) + 1);
  let order = ["KIP", "LAN", "ODE", "HAL", "YOU", "RIM"];
  // the player gets past HAL on lap 3
  if (lapF > 2.2) order = ["KIP", "LAN", "ODE", "YOU", "HAL", "RIM"];
  // LAN takes the lead from KIP on lap 5
  if (lapF > 4.35) order = ["LAN", "KIP", "ODE", "YOU", "HAL", "RIM"];
  // ODE in the pits on lap 6: drops behind YOU and HAL, comes out ahead of HAL
  const odePit = lapF > 5.5 && lapF < 5.56;
  if (lapF > 5.5) order = ["LAN", "KIP", "YOU", "ODE", "HAL", "RIM"];
  const st: RaceStandingEntry[] = order.map((code, i) => {
    const battle = (code === "LAN" || code === "KIP") && lapF > 1 && lapF < 7 && i === 1;
    return {
      driverCode: code,
      name: NAMES[code],
      teamColorHex: "#888888",
      isPlayer: code === "YOU",
      lap,
      gapToLeaderS: i * 2.4,
      intervalS: i === 0 ? undefined : battle ? 0.6 - Math.min(0.3, lapF * 0.05) : 2.4,
      bestLapMs: code === "LAN" && lapF > 4 ? 61_234 : 62_000 + i * 150,
      compound: code === "ODE" && lapF > 5.56 ? "medium" : "soft",
      pitStops: code === "ODE" && lapF > 5.56 ? 1 : 0,
      inPit: code === "ODE" && odePit,
      pitBox: code === "ODE" && odePit ? { elapsedS: 1, totalS: 2.6 } : undefined,
      retired: code === "RIM" && lapF > 6.5,
      dnfReason: code === "RIM" && lapF > 6.5 ? "collision" : undefined,
      finished: phase === "finished" || (lapF >= 10 && i === 0),
    } as RaceStandingEntry;
  });
  return { phase, position: order.indexOf("YOU") + 1, fieldSize: 6, lap, standings: st, totalLaps: 10, raceControl: [] } as unknown as RaceStatus;
}

async function run(label: string, settings: CommentarySettings, provider: CommentaryAiProvider | null, role: PlayerRole = "driver") {
  const voice = new FakeVoice();
  const arbiter = new VoiceArbiter();
  const director = new CommentaryDirector({ settings: () => settings, role: () => role, voice, arbiter, ai: () => provider, masterVolume: () => 1 });
  let leadPassAt = -1;
  let engineerOn = false;
  let overlap = 0;
  const frameMs: number[] = [];
  const end = START_MS + 10 * LAP_MS + 12_000;
  for (let t = 0; t < end; t += 100) {
    voice.advance(t);
    // the engineer's radio: 4 s, half a second after the pass for the lead is said
    const passLine = voice.log.find((l) => /(new leader|leads the race|the lead|takes the lead)/i.test(l.line.text) && /Ferreira|LAN/.test(l.line.text) && /Mutai|KIP/.test(l.line.text) && !/back of the leader/.test(l.line.text));
    if (passLine && leadPassAt < 0) leadPassAt = passLine.t;
    if (leadPassAt >= 0 && t >= leadPassAt + 500 && t < leadPassAt + 4500) {
      if (!engineerOn) arbiter.begin("engineer");
      engineerOn = true;
    } else if (engineerOn) {
      arbiter.end("engineer");
      engineerOn = false;
    }
    const t0 = performance.now();
    director.update({ race: raceAt(t), nowMs: t, trackName: "Elderhill Raceway", rain: 0 });
    frameMs.push(performance.now() - t0);
    if (engineerOn && voice.speaking) overlap++;
    if (provider) await new Promise((r) => setTimeout(r, 0));
  }
  const lines = voice.log.map((l) => l.line);
  console.log(`\n── ${label}: ${lines.length} lines`);
  for (const l of voice.log) console.log(`  ${(l.t / 1000).toFixed(1).padStart(6)} s  ${l.line.speaker.padEnd(7)} ${l.line.source.padEnd(7)} ${l.line.text}`);
  const st = director.stats;
  const avg = frameMs.reduce((a, b) => a + b, 0) / frameMs.length;
  return { lines, st, overlap, avg, max: Math.max(...frameMs) };
}

const named = (text: string) => (text.match(/\b(Mutai|Ferreira|Bassey|Jensen|Haddad|You|[A-Z]{3})\b/g) ?? []);

(async () => {
  // 1. AI off: the library, a full broadcast
  const full = applyPreset({ ...DEFAULT_COMMENTARY }, "fullBroadcast");
  const a = await run("Library, full broadcast, driving", full, null);
  const texts = a.lines.map((l) => l.text);
  check(texts.some((t) => /Elderhill/.test(t) && /Mutai/.test(t)), "introduces the race: the circuit and the pole sitter");
  check(texts.some((t) => /lights out|away (we|they) go|they're gone/i.test(t)), "calls the start");
  check(texts.some((t) => /Ferreira/.test(t) && /Mutai/.test(t) && /lead/i.test(t)), "calls the pass for the lead with the right two drivers");
  check(!texts.some((t) => /Mutai/.test(t) && /(past|passes|goes by|through on) Ferreira/.test(t)), "never has the passed driver passing the passer");
  check(texts.some((t) => /Haddad/.test(t) && /out|retired/i.test(t)), "calls the retirement");
  check(texts.some((t) => /Ferreira/.test(t) && /(win|victory)/i.test(t)), "calls the winner");
  check(a.lines.every((l) => named(l.text).every((n) => /Mutai|Ferreira|Bassey|Jensen|Haddad|You|VSC/.test(n))), "names only drivers in the race");
  check(new Set(texts).size === texts.length, "no line repeated word for word (an interrupted line comes back with a way in)");
  check(texts.some((t) => /^(As we were saying|Meanwhile|Back to the racing|As I was saying|Where was I)/.test(t)), "the line the engineer cut across comes back after the radio, with a way back in");
  check(a.overlap === 0, "silent while the engineer is on the radio (no frame with both)");
  check(a.st.interruptions >= 1, `the engineer's radio cut across the booth (${a.st.interruptions} time(s))`);
  check(!a.lines.some((l) => l.tone === "wry" && /Haddad/.test(l.text)), "no humour about the retirement");
  check(a.st.libraryMsMax < 5, `library line chosen in under 5 ms (slowest ${a.st.libraryMsMax.toFixed(2)} ms)`);
  check(a.avg < 0.3, `a frame costs under 0.3 ms on average (${a.avg.toFixed(3)} ms; slowest ${a.max.toFixed(2)} ms)`);
  const gaps = a.lines.length;
  // 2. Driver focus: fewer lines than the full broadcast
  const df = await run("Library, driver focus", applyPreset({ ...DEFAULT_COMMENTARY }, "driverFocus"), null);
  check(df.lines.length < gaps, `driver focus says less (${df.lines.length}) than the full broadcast (${gaps})`);
  check(df.lines.some((l) => /(new leader|leads the race|takes the lead|the lead)/i.test(l.text) && /Ferreira/.test(l.text)), "driver focus still calls the big moments (the lead changing hands)");
  // 3. Engineer focus on the pit wall: the field, with analysis
  const ef = await run("Library, engineer focus on the pit wall", applyPreset({ ...DEFAULT_COMMENTARY }, "engineerFocus"), null, "engineer");
  check(ef.lines.some((l) => l.speaker === "analyst"), "engineer focus has the analyst's lines");
  // 4. AI on, a mock that answers in time
  const ai = await run("Mock AI", { ...full, ai: true }, mockProvider({ delayMs: 0 }));
  check(ai.st.aiCalls > 0 && ai.st.aiUsed > 0, `AI lines used (${ai.st.aiUsed} of ${ai.st.aiCalls} calls)`);
  check(ai.lines.some((l) => l.source === "ai"), "AI lines are said");
  check(ai.lines.some((l) => l.source === "library"), "the library still speaks for what the AI is not asked (serious moments)");
  check(ai.overlap === 0, "AI booth silent under the engineer too");
  // 5. A mock that invents a record and fails: every invention caught, every failure covered
  const bad = await run("Mock AI that invents and fails", { ...full, ai: true }, mockProvider({ delayMs: 0, inventEvery: 2, failEvery: 3 }));
  check(bad.st.aiRejectedLines > 0, `invented lines rejected by the grounding check (${bad.st.aiRejectedLines})`);
  check(!bad.lines.some((l) => /record|47 seconds/.test(l.text)), "no invented record reaches the air");
  check(bad.st.aiFailures > 0 && bad.lines.length >= a.lines.length * 0.6, `outages covered by the library (${bad.st.aiFailures} failures, ${bad.lines.length} lines)`);
  // 6. A provider that is away (no connection)
  const away: CommentaryAiProvider = { id: "away", available: () => false, generate: () => Promise.reject(new Error("offline")) };
  const off = await run("AI on but unreachable (offline)", { ...full, ai: true }, away);
  check(off.lines.length > 0 && off.lines.every((l) => l.source === "library"), "offline: the library carries the whole race");
  // 7. Commentary off
  const silent = await run("Commentary off", applyPreset({ ...DEFAULT_COMMENTARY }, "off"), null);
  check(silent.lines.length === 0, "off means silent");
  console.log(failures ? `\n${failures} commentary check(s) failed` : "\nAll commentary checks passed.");
  process.exit(failures ? 1 : 0);
})();
