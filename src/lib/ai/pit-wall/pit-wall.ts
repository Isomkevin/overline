/**
 * Overline's pit wall: what the engineer draws when the driver asks something, as OpenUI Lang.
 *
 * The same AI as the radio answers (`engineerAi`: Ollama, any OpenAI-compatible server, or Overline Cloud), streaming,
 * so the panel builds on the HUD while the model writes it. It is handed the race as the radio is (`raceContext`)
 * plus what the pit wall needs to offer orders: the crew's plan and compounds, the engine map and brake balance.
 *
 * Without an AI, or when it fails or is slow, the game draws the panel itself from the same facts (`gamePanel`), so
 * the pit wall works offline and never waits on a model.
 */
import type { CarTelemetry } from "@/types/f1";
import { chatLocalAi, errorText, localAiOn, raceContext, type EngineerAiConfig, type RaceContext } from "@/lib/ai/engineer-radio";
import { pitWallPrompt } from "./pit-wall-library";

/** How long the model may take before the game draws the panel itself (ms) */
const PANEL_TIMEOUT_MS = 20_000;

export interface PitWallState extends RaceContext {
  pit?: {
    enabled: boolean;
    boxRequested: boolean;
    nextCompound: string;
    compounds: string[];
    stopsMade: number;
    stopsRequired: number;
    damagePct: number;
  };
  tuner?: { engineMap: number; brakeBiasPct: number };
  recentLapsS?: number[];
  /** Fuel burned per lap (kg) and what the laps left need with a 0.3 kg margin */
  fuelRateKg?: number;
  fuelNeededKg?: number;
  weather?: { rainPct: number; waterMm: number; trackC: number };
  /** Strikes allowed before a penalty, when the race counts them */
  limitsAllowed?: number;
  /** The team's side, from the Paddock (a career round): its plan, money, crew and grey-area plays */
  team?: PitWallTeam;
}

export interface PitWallTeam {
  name: string;
  /** The plan as the race runs it, its stints, and the stop it still has to make */
  plan?: { title: string; source: "paddock" | "pit-wall"; startCompound: string; stops: { lap: number; compound: string }[]; next?: { lap: number; compound: string } };
  budgetK?: number;
  crew?: { level: number; drillPct: number; lastStopS?: number };
  plays: { ref: string; title: string; risk: number; used: boolean }[];
  wingCostK: number;
  frontDamagePct: number;
  newWingOrdered: boolean;
}

export interface PitWallExtras {
  recentLapsS: number[];
  pitEnabled: boolean;
  fuelRateKg?: number | null;
  rain?: number;
  waterMm?: number;
  trackC?: number;
  limitsAllowed?: number;
  team?: PitWallTeam;
}

/** The race as the pit wall may know it: the radio's facts plus the crew's plan and the dials an order may turn */
export function pitWallState(t: CarTelemetry, x: PitWallExtras): PitWallState {
  const { recentLapsS, pitEnabled } = x;
  const s: PitWallState = raceContext(t);
  if (x.fuelRateKg && s.fuelKg !== undefined) {
    s.fuelRateKg = x.fuelRateKg;
    if (s.lapsLeft !== undefined) s.fuelNeededKg = Math.round((x.fuelRateKg * s.lapsLeft + 0.3) * 10) / 10;
  }
  if (x.rain !== undefined || x.waterMm !== undefined)
    s.weather = { rainPct: Math.round((x.rain ?? 0) * 100), waterMm: Math.round((x.waterMm ?? 0) * 100) / 100, trackC: Math.round(x.trackC ?? 0) };
  if (x.limitsAllowed) s.limitsAllowed = x.limitsAllowed;
  if (x.team) s.team = x.team;
  const pit = t.pit;
  if (pit) {
    s.pit = {
      enabled: pitEnabled,
      boxRequested: pit.strategy.boxRequested,
      nextCompound: pit.strategy.nextCompound,
      compounds: [...(pit.compounds ?? ["soft", "medium", "hard", "intermediate", "wet"])],
      stopsMade: pit.stopsMade,
      stopsRequired: pit.stopsRequired,
      damagePct: Math.round(pit.damage * 100),
    };
  }
  const tuner = t.liveTuner;
  if (tuner) s.tuner = { engineMap: tuner.engineMap, brakeBiasPct: Math.round(tuner.brakeBiasPct * 10) / 10 };
  if (recentLapsS.length) s.recentLapsS = recentLapsS.slice(-6);
  return s;
}

export interface PanelStream {
  /** Text so far (OpenUI Lang) */
  onText: (programSoFar: string) => void;
  /** Done: the program, and who wrote it */
  onDone: (program: string, source: "ai" | "game", aiError?: string) => void;
}

/** Draws the answer to `question` on the pit wall. Never throws; `signal` cancels it (a newer question) */
export async function drawPitWall(question: string, state: PitWallState, cfg: EngineerAiConfig, out: PanelStream, signal: AbortSignal): Promise<void> {
  let aiError: string | undefined;
  if (localAiOn(cfg)) {
    const timeout = new AbortController();
    const timer = setTimeout(() => timeout.abort(), PANEL_TIMEOUT_MS);
    const both = anySignal([signal, timeout.signal]);
    try {
      let text = "";
      const messages = [
        { role: "system" as const, content: pitWallPrompt() },
        { role: "user" as const, content: `RACE_STATE: ${JSON.stringify(state)}\n\nDriver: ${question}` },
      ];
      const full = await streamAi(messages, cfg, both, (delta) => {
        text += delta;
        out.onText(clean(text));
      });
      const program = clean(full || text);
      if (/^\s*root\s*=/m.test(program)) return out.onDone(program, "ai");
      aiError = "the model didn't answer in OpenUI Lang";
    } catch (e) {
      if (signal.aborted) return;
      aiError = errorText(e);
    } finally {
      clearTimeout(timer);
    }
  }
  if (signal.aborted) return;
  out.onDone(gamePanel(question, state), "game", aiError);
}

/** Strips what models wrap code in: a fence, a "Here is the panel:" line, thinking */
export function clean(raw: string): string {
  let s = raw.replace(/<think>[\s\S]*?(<\/think>|$)/gi, "");
  const fence = s.match(/```[a-z-]*\s*\n([\s\S]*?)(```|$)/i);
  if (fence) s = fence[1];
  const at = s.search(/^\s*root\s*=/m);
  return at > 0 ? s.slice(at) : s;
}

export function anySignal(signals: AbortSignal[]): AbortSignal {
  const ac = new AbortController();
  for (const s of signals) {
    if (s.aborted) ac.abort();
    else s.addEventListener("abort", () => ac.abort(), { once: true });
  }
  return ac.signal;
}

type Msg = { role: "system" | "user" | "assistant"; content: string };

/** Streams from Ollama or an OpenAI-compatible server; Overline Cloud answers in one piece */
export async function streamAi(messages: Msg[], cfg: EngineerAiConfig, signal: AbortSignal, onDelta: (d: string) => void, maxTokens = 700): Promise<string> {
  if (cfg.provider === "cloud") {
    const text = await chatLocalAi(messages, cfg, signal, { maxTokens, temperature: 0.2, purpose: "engineer" });
    onDelta(text);
    return text;
  }
  const base = cfg.url.trim().replace(/\/+$/, "").replace(/\/v1$/, "");
  const ollama = cfg.provider === "ollama";
  const res = await fetch(ollama ? `${base}/api/chat` : `${base}/v1/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal,
    body: JSON.stringify(
      ollama
        ? { model: cfg.model, messages, stream: true, keep_alive: "15m", options: { temperature: 0.2, num_predict: maxTokens } }
        : { model: cfg.model, messages, temperature: 0.2, max_tokens: maxTokens, stream: true }
    ),
  });
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  let full = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line) continue;
      const json = ollama ? line : line.startsWith("data:") ? line.slice(5).trim() : "";
      if (!json || json === "[DONE]") continue;
      try {
        const j = JSON.parse(json);
        const d: string = ollama ? (j.message?.content ?? "") : (j.choices?.[0]?.delta?.content ?? "");
        if (d) {
          full += d;
          onDelta(d);
        }
      } catch {
        /* a partial line: the next read completes it */
      }
    }
  }
  return full;
}

// ── The game's own panels: the same facts, no model ──

const q = (s: string) => JSON.stringify(s);
const COMPOUNDS = ["supersoft", "soft", "medium", "hard", "intermediate", "wet"];
const fmtLap = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`;

/** A panel for the question from the race state alone, in OpenUI Lang (the same language the model writes) */
export function gamePanel(question: string, c: PitWallState): string {
  const ask = question.toLowerCase();
  const has = (...w: string[]) => w.some((x) => ask.includes(x));
  if (c.team && has("plan", "team", "paddock", "budget", "crew", "play", "grey", "gray", "nose", "front wing", "new wing")) return teamPanel(c, ask);
  if (has("flag", "yellow", "vsc", "safety car", "blue")) return flagPanel(c);
  if (has("rain", "wet", "weather", "inter", "slick", "aquaplan")) return weatherPanel(c);
  if (has("fuel", "lift and coast", "save fuel", "short on")) return fuelPanel(c);
  if (has("damage", "broken", "wing", "repair", "hit")) return damagePanel(c);
  if (has("limit", "penalt", "strike", "warning", "steward")) return limitsPanel(c);
  if (has("battery", "ers", "deploy", "overtake", "get him", "get her", "pass", "attack")) return attackPanel(c);
  if (has("pit", "box", "strategy", "stop", "tyre change", "tire change")) return strategyPanel(c);
  if (has("tyre", "tire", "temps", "grip", "wear")) return tyresPanel(c);
  if (has("gap", "ahead", "behind", "leader", "catch", "defend")) return gapsPanel(c);
  if (has("lap", "pace", "time", "best")) return pacePanel(c);
  return overviewPanel(c);
}

function statsLine(c: PitWallState): string {
  const items: string[] = [];
  if (c.position !== undefined) items.push(`Stat("Position", ${q(`P${c.position}`)})`);
  if (c.lapsLeft !== undefined) items.push(`Stat("Laps left", ${q(String(c.lapsLeft))})`);
  if (c.fuelKg !== undefined) items.push(`Stat("Fuel", ${q(c.fuelKg.toFixed(1))}, "kg")`);
  if (c.ersPct !== undefined && items.length < 4) items.push(`Stat("Battery", ${q(String(c.ersPct))}, "%")`);
  return items.length >= 2 ? `st = Stats([${items.join(", ")}])` : "";
}

function tyreLine(c: PitWallState): string {
  const t = c.tyres;
  if (!t || t.tempsC.length !== 4) return "";
  const [lo, hi] = t.windowC ?? [80, 105];
  const compound = t.compound && COMPOUNDS.includes(t.compound.toLowerCase()) ? t.compound.toLowerCase() : undefined;
  return `ty = Tyres([${t.tempsC.join(", ")}], ${lo}, ${hi}${t.wearPct || compound ? `, [${(t.wearPct ?? []).join(", ")}]` : ""}${compound ? `, ${q(compound)}` : ""})`;
}

function gapLines(c: PitWallState): string[] {
  const out: string[] = [];
  if (c.carAhead) out.push(`ga = Gap(${q(c.carAhead.driver)}, ${c.carAhead.gapS}, "ahead"${c.carAhead.trend ? `, ${q(c.carAhead.trend)}` : ""})`);
  if (c.carBehind) out.push(`gb = Gap(${q(c.carBehind.driver)}, ${c.carBehind.gapS}, "behind"${c.carBehind.trend ? `, ${q(c.carBehind.trend)}` : ""})`);
  return out;
}

/** A Wall of these statements (each one a child), plus statements its children refer to */
function program(topic: string, tone: string, lines: string[], extra: string[] = []): string {
  const body = lines.filter(Boolean);
  const names = body.map((l) => l.split("=")[0].trim());
  return [`root = Wall(${q(topic)}, [${names.join(", ")}], ${q(tone)})`, ...body, ...extra].join("\n");
}

function tyreState(c: PitWallState): "hot" | "cold" | "ok" | null {
  const t = c.tyres;
  if (!t?.windowC) return null;
  if (t.tempsC.some((v) => v > t.windowC![1] + 5)) return "hot";
  if (t.tempsC.some((v) => v < t.windowC![0] - 5)) return "cold";
  return "ok";
}

function tyresPanel(c: PitWallState): string {
  const st = tyreState(c);
  if (!st) return overviewPanel(c);
  const head = st === "hot" ? `h = Headline("Tyres running hot", "warn")` : st === "cold" ? `h = Headline("Tyres still cold", "info")` : `h = Headline("Tyres in the window", "good")`;
  const note = st === "hot" ? `n = Note("Ease the slides and the exits for a lap or two.")` : st === "cold" ? `n = Note("Push to bring them in: harder on the brakes, weave on the straights.")` : "";
  const calls = st === "hot" ? `cs = Calls([Call("Smooth map", @EngineMap(3))])` : "";
  return program("TYRES", st === "hot" ? "warn" : st === "ok" ? "good" : "info", [head, tyreLine(c), note, calls]);
}

function gapsPanel(c: PitWallState): string {
  const gaps = gapLines(c);
  if (!gaps.length) return overviewPanel(c);
  const threat = c.carBehind && c.carBehind.trend === "closing" && c.carBehind.gapS < 1.2;
  const chase = c.carAhead && c.carAhead.trend === "closing";
  const head = threat
    ? `h = Headline(${q(`${c.carBehind!.driver} closing, defend`)}, "urgent")`
    : chase
      ? `h = Headline(${q(`Catching ${c.carAhead!.driver}`)}, "good")`
      : c.carAhead
        ? `h = Headline(${q(`${c.carAhead.gapS.toFixed(1)} s to ${c.carAhead.driver}`)})`
        : `h = Headline(${q(`P${c.position ?? "?"}`)})`;
  const calls = threat ? `cs = Calls([Call("Quali map", @EngineMap(1), "urgent")])` : chase ? `cs = Calls([Call("Push map", @EngineMap(1), "good")])` : "";
  return program("GAPS", threat ? "urgent" : chase ? "good" : "info", [head, ...gaps, calls]);
}

function pacePanel(c: PitWallState): string {
  const laps = c.recentLapsS ?? [];
  const head = c.lastLapS ? `h = Headline(${q(`Last lap ${fmtLap(c.lastLapS)}${c.lastLapValid === false ? ", deleted" : ""}`)}, ${q(c.lastLapValid === false ? "warn" : "info")})` : `h = Headline("No timed lap yet")`;
  const chart = laps.length >= 2 ? `l = Laps([${laps.map((v) => v.toFixed(3)).join(", ")}]${c.bestLapS ? `, ${c.bestLapS}` : ""})` : "";
  return program("PACE", "info", [head, chart, statsLine(c)]);
}

/**
 * The team principal's panel: the Paddock's plan with its next stop and orders to move it, the money, the crew, a new
 * front wing when the nose is damaged, the grey-area plays in use with a button to stand each down
 */
function teamPanel(c: PitWallState, ask: string): string {
  const team = c.team!;
  const lap = c.lap ?? 1;
  const laps = c.totalLaps ?? lap + 10;
  const lines: string[] = [];
  const extra: string[] = [];
  const calls: string[] = [];
  const plan = team.plan;
  const urgentWing = team.frontDamagePct >= 15 && !team.newWingOrdered;
  if (urgentWing && /nose|wing|damage/.test(ask)) lines.push(`h = Headline(${q(`Front wing ${team.frontDamagePct}% damaged`)}, "warn")`);
  else if (plan?.next) lines.push(`h = Headline(${q(`Plan: box lap ${plan.next.lap}, ${plan.next.compound}s`)}, ${q(plan.next.lap <= lap ? "warn" : "good")})`);
  else lines.push(`h = Headline(${q(plan ? "Plan: no more stops" : `${team.name}`)})`);
  const stats = [
    team.budgetK !== undefined ? `Stat("Budget", ${q(`€${Math.round(team.budgetK).toLocaleString()}k`)})` : null,
    team.crew ? `Stat("Crew", ${q(`L${team.crew.level} · drill ${team.crew.drillPct}%`)})` : null,
    team.crew?.lastStopS !== undefined ? `Stat("Last stop", ${q(team.crew.lastStopS.toFixed(1))}, "s")` : null,
  ].filter(Boolean);
  if (stats.length) lines.push(`st = Stats([${stats.join(", ")}])`);
  if (plan) {
    const stints = [plan.startCompound, ...plan.stops.map((s) => s.compound)];
    const ends = [...plan.stops.map((s) => s.lap), laps];
    const desc = stints.map((cp, i) => `${cp} ${i === 0 ? 1 : ends[i - 1] + 1}-${ends[i]}`).join(" · ");
    lines.push(`n = Note(${q(`${plan.title}. ${desc}.${plan.source === "pit-wall" ? " Changed at the pit wall." : " From the Paddock."}`)})`);
    if (plan.next && c.pit?.enabled) {
      const n = plan.next;
      const other = (["medium", "hard", "soft"] as const).find((x) => x !== n.compound && (c.pit?.compounds ?? []).includes(x)) ?? "medium";
      const opts = [
        `o1 = Option(${q(`Box lap ${n.lap}`)}, "As planned", Call("Keep the plan", @PlanStop(${n.lap}, ${q(n.compound)}), "good"))`,
        `o2 = Option(${q(`Box lap ${Math.min(laps - 1, n.lap + 3)}`)}, "Extend the stint three laps", Call("Extend 3 laps", @PlanStop(${Math.min(laps - 1, n.lap + 3)}, ${q(n.compound)}), "info"))`,
        `o3 = Option(${q(`${other}s instead`)}, ${q(`Same lap, ${other} tyres`)}, Call(${q(`Switch to ${other}`)}, @PlanStop(${n.lap}, ${q(other)}), "info"))`,
      ];
      if (n.lap > lap) opts.push(`o4 = Option("Box this lap", "Bring the stop forward", Call("Box now", @PlanStop(${lap}, ${q(n.compound)}), "warn"))`);
      lines.push(`p = Plan([${opts.map((_, i) => `o${i + 1}`).join(", ")}])`);
      extra.push(...opts);
    }
  }
  if (urgentWing && c.pit?.enabled) calls.push(`Call(${q(`New wing · €${team.wingCostK}k`)}, @NewWing(), "warn")`);
  if (team.newWingOrdered) lines.push(`w = Note("New front wing ready for the next stop.")`);
  for (const p of team.plays.slice(0, 2)) calls.push(`Call(${q(`Stand down ${p.ref}`)}, @StandDown(${q(p.ref)}), ${q(p.used ? "warn" : "info")})`);
  if (calls.length) lines.push(`cs = Calls([${calls.join(", ")}])`);
  return program("TEAM", urgentWing ? "warn" : "info", lines, extra);
}

function strategyPanel(c: PitWallState): string {
  const pit = c.pit;
  if (!pit || !pit.enabled) return program("STRATEGY", "info", [`h = Headline("No pit stops this session")`, statsLine(c)]);
  const wear = c.tyres?.wearPct ? Math.max(...c.tyres.wearPct) : undefined;
  const current = c.tyres?.compound?.toLowerCase();
  const pick = (["medium", "hard", "soft"] as const).find((x) => pit.compounds.includes(x) && x !== current) ?? pit.compounds[0];
  const due = pit.stopsRequired > pit.stopsMade || (wear !== undefined && wear > 35);
  const head = pit.boxRequested
    ? `h = Headline(${q(`Boxing this lap, ${pit.nextCompound}`)}, "warn")`
    : due
      ? `h = Headline("Pit window open", "warn")`
      : `h = Headline("Stay out for now", "good")`;
  const note = pit.stopsRequired > pit.stopsMade ? `n = Note(${q(`${pit.stopsRequired - pit.stopsMade} mandatory stop still to make.`)})` : "";
  if (pit.boxRequested) return program("STRATEGY", "warn", [head, statsLine(c), tyreLine(c), note, `cs = Calls([Call("Stay out", @StayOut(), "info")])`]);
  const options = [
    `o1 = Option(${q(`Box for ${pick}s`)}, ${q(wear !== undefined ? `Tyres ${wear}% worn` : "Fresh tyres")}, Call(${q(`Box ${pick}`)}, @Box(${q(pick)}), ${q(due ? "good" : "info")}))`,
    `o2 = Option("Stay out", "Keep track position", Call("Stay out", @StayOut(), "info"))`,
  ];
  return program("STRATEGY", due ? "warn" : "good", [head, statsLine(c), tyreLine(c), note, `p = Plan([o1, o2])`], options);
}

function fuelPanel(c: PitWallState): string {
  if (c.fuelKg === undefined) return overviewPanel(c);
  const need = c.fuelNeededKg;
  const short = need !== undefined ? Math.round((need - c.fuelKg) * 10) / 10 : undefined;
  const pct = need ? Math.max(0, Math.min(100, (c.fuelKg / need) * 100)) : 100;
  const tone = short !== undefined && short > 0 ? (short > 1.5 ? "urgent" : "warn") : "good";
  const head =
    short === undefined
      ? `h = Headline(${q(`${c.fuelKg.toFixed(1)} kg on board`)})`
      : short > 0
        ? `h = Headline(${q(`${short.toFixed(1)} kg short: lift and coast`)}, ${q(tone)})`
        : `h = Headline(${q(`Fuel OK, ${(-short).toFixed(1)} kg spare`)}, "good")`;
  const meter = `m = Meter("Fuel", ${Math.round(pct)}, ${q(need !== undefined ? `${c.fuelKg.toFixed(1)} of ${need.toFixed(1)} kg needed` : `${c.fuelKg.toFixed(1)} kg`)}, ${q(tone)})`;
  const save = short !== undefined && short > 0 && c.lapsLeft ? Math.round((short / c.lapsLeft) * 100) / 100 : 0;
  const note = save > 0 ? `n = Note(${q(`Save ${save.toFixed(2)} kg a lap for ${c.lapsLeft} laps. Lift 80 to 100 m early into the heavy stops.`)})` : c.fuelRateKg ? `n = Note(${q(`${c.fuelRateKg.toFixed(2)} kg a lap.`)})` : "";
  const calls = short !== undefined && short > 0 ? `cs = Calls([Call("Lean map", @EngineMap(4), "warn"), Call("Save map", @EngineMap(5))])` : `cs = Calls([Call("Race map", @EngineMap(2), "good")])`;
  return program("FUEL", tone, [head, meter, note, calls]);
}

function damagePanel(c: PitWallState): string {
  const d = c.pit?.damagePct ?? 0;
  if (!c.pit) return overviewPanel(c);
  const tone = d >= 30 ? "urgent" : d >= 10 ? "warn" : "good";
  const head = d >= 30 ? `h = Headline("Heavy damage: box for repairs", "urgent")` : d >= 10 ? `h = Headline("Some damage, car is driveable", "warn")` : `h = Headline("No damage to speak of", "good")`;
  const meter = `m = Meter("Damage", ${d}, ${q(`${d}%`)}, ${q(tone)})`;
  const current = c.tyres?.compound?.toLowerCase();
  const fit = c.pit.compounds.includes(current ?? "") ? current! : c.pit.compounds.includes("medium") ? "medium" : c.pit.compounds[0];
  const calls = d >= 10 && c.pit.enabled ? `cs = Calls([Call("Box, repair", @Box(${q(fit)}, true), ${q(d >= 30 ? "urgent" : "warn")}), Call("Stay out", @StayOut())])` : "";
  return program("DAMAGE", tone, [head, meter, `n = Note(${q(d >= 30 ? "Downforce is down. Expect less front end in the fast corners." : d >= 10 ? "Watch the balance; we can fix it at the stop." : "Keep it clean.")})`, calls]);
}

function limitsPanel(c: PitWallState): string {
  const tl = c.trackLimits;
  if (!tl) return program("TRACK LIMITS", "info", [`h = Headline("Track limits aren't counted this race", "good")`]);
  const allowed = c.limitsAllowed ?? 4;
  const left = Math.max(0, allowed - tl.strikes);
  const tone = tl.penaltyS > 0 ? "urgent" : left <= 1 ? "warn" : "info";
  const head = tl.penaltyS > 0 ? `h = Headline(${q(`${tl.penaltyS} s penalty on your time`)}, "urgent")` : `h = Headline(${q(left === 0 ? "Next one is a penalty" : `${left} strike${left === 1 ? "" : "s"} left`)}, ${q(tone)})`;
  const meter = `m = Meter("Track limits", ${Math.round((tl.strikes / allowed) * 100)}, ${q(`${tl.strikes} of ${allowed} strikes`)}, ${q(tone)})`;
  const note = tl.penaltyS > 0 && c.carBehind ? `n = Note(${q(`The penalty comes off at the flag: you need ${(tl.penaltyS - c.carBehind.gapS).toFixed(1)} s more over ${c.carBehind.driver}.`)})` : `n = Note("All four wheels over the line counts. Give yourself a car's width at the exits.")`;
  return program("TRACK LIMITS", tone, [head, meter, note]);
}

function weatherPanel(c: PitWallState): string {
  const w = c.weather;
  if (!w) return overviewPanel(c);
  const current = c.tyres?.compound?.toLowerCase() ?? "";
  const onSlicks = !["intermediate", "wet"].includes(current);
  const wet = w.waterMm >= 0.5 || w.rainPct >= 35;
  const damp = !wet && (w.waterMm >= 0.15 || w.rainPct >= 12);
  const pick = w.waterMm >= 1.5 ? "wet" : "intermediate";
  const tone = wet && onSlicks ? "urgent" : damp ? "warn" : "info";
  const head = wet && onSlicks ? `h = Headline(${q(`Wet track: box for ${pick === "wet" ? "full wets" : "inters"}`)}, "urgent")` : damp ? `h = Headline("Drizzle: stay out, it's grip-limited", "warn")` : !onSlicks && !wet ? `h = Headline("Drying line: slicks soon", "good")` : `h = Headline("Dry enough for now")`;
  const st = `st = Stats([Stat("Rain", ${q(String(w.rainPct))}, "%"), Stat("Water", ${q(w.waterMm.toFixed(2))}, "mm"), Stat("Track", ${q(String(w.trackC))}, "°C")])`;
  const can = c.pit?.enabled && c.pit.compounds.includes(pick);
  const calls = wet && onSlicks && can ? `cs = Calls([Call(${q(`Box for ${pick === "wet" ? "wets" : "inters"}`)}, @Box(${q(pick)}), "urgent"), Call("One more lap", @StayOut())])` : !onSlicks && !wet && c.pit?.enabled && c.pit.compounds.includes("medium") ? `cs = Calls([Call("Box for slicks", @Box("medium"), "good")])` : "";
  return program("WEATHER", tone, [head, st, `n = Note(${q(wet ? "Stay off the kerbs and the painted lines. Short-shift out of the slow corners." : "Look for the dry line; it's narrower than you think.")})`, calls]);
}

function attackPanel(c: PitWallState): string {
  const battery = c.ersPct;
  const ahead = c.carAhead;
  const close = ahead && ahead.gapS < 1;
  const full = battery !== undefined && battery >= 45;
  const tone = close && full ? "good" : battery !== undefined && battery < 15 ? "warn" : "info";
  const head = close && full ? `h = Headline(${q(`Attack ${ahead!.driver}: battery's ready`)}, "good")` : battery !== undefined && battery < 15 ? `h = Headline("Battery low: harvest this lap", "warn")` : ahead ? `h = Headline(${q(`${ahead.gapS.toFixed(1)} s to ${ahead.driver}`)})` : `h = Headline("Clear air: build the battery")`;
  const meter = battery !== undefined ? `m = Meter("Battery", ${battery}, ${q(`${battery}%`)}, ${q(battery < 15 ? "warn" : battery >= 45 ? "good" : "info")})` : "";
  const gap = ahead ? `ga = Gap(${q(ahead.driver)}, ${ahead.gapS}, "ahead"${ahead.trend ? `, ${q(ahead.trend)}` : ""})` : "";
  const note = close && full ? `n = Note("Deploy out of the last corner and on the main straight. Get alongside before the braking zone.")` : `n = Note("Lift a touch early into the heavy stops to charge, then attack next lap.")`;
  const calls = close && full ? `cs = Calls([Call("Quali map", @EngineMap(1), "good")])` : "";
  return program("ATTACK", tone, [head, gap, meter, note, calls]);
}

function flagPanel(c: PitWallState): string {
  const flags = c.flags ?? [];
  if (!flags.length) return program("FLAGS", "good", [`h = Headline("Green flag: all clear", "good")`, `f = Flag("green", "Track clear. Racing.")`]);
  const f = flags[0];
  const kind = f.includes("virtual") ? "vsc" : f.includes("blue") ? "blue" : "yellow";
  const text = kind === "vsc" ? "Virtual safety car: hold the delta, no overtaking" : kind === "blue" ? `${f.replace(/^blue flag for /, "Let ")} through at the next corner` : `${f.charAt(0).toUpperCase()}${f.slice(1)}: slow down, no overtaking`;
  const head = kind === "blue" ? `h = Headline("Blue flags: let the leader by", "warn")` : `h = Headline(${q(kind === "vsc" ? "VSC deployed" : "Yellow flag")}, "warn")`;
  const note = kind === "vsc" ? `n = Note("Good moment to pit: a stop under VSC costs much less.")` : "";
  const calls = kind === "vsc" && c.pit?.enabled && c.pit.compounds.length ? `cs = Calls([Call("Box under VSC", @Box(${q(c.pit.compounds.includes("medium") ? "medium" : c.pit.compounds[0])}), "good"), Call("Stay out", @StayOut())])` : "";
  return program("RACE CONTROL", "warn", [head, `f = Flag(${q(kind)}, ${q(text)})`, note, calls]);
}

function overviewPanel(c: PitWallState): string {
  const head = c.position !== undefined ? `h = Headline(${q(`P${c.position} of ${c.fieldSize ?? "?"}`)})` : `h = Headline(${q(`${c.speedKmh} km/h, gear ${c.gear}`)})`;
  return program("RACE", "info", [head, statsLine(c), ...gapLines(c), tyreLine(c)]);
}

// ── When the pit wall speaks up unasked ──

/**
 * Watches the race for the moments that need a decision the engineer's calls don't cover: damage, rain on slicks,
 * a flag, a fuel shortfall, a flat battery, a car to attack. Returns the question the panel answers, at most one
 * per moment and each kind on its own cooldown; the caller adds the overall pace (one panel every 30 s or so).
 */
export class PitWallWatch {
  private last = new Map<string, number>();
  private damage = 0;
  private flags = "";

  reset() {
    this.last.clear();
    this.damage = 0;
    this.flags = "";
  }

  private ready(kind: string, now: number, coolS: number): boolean {
    const at = this.last.get(kind);
    if (at !== undefined && now - at < coolS * 1000) return false;
    this.last.set(kind, now);
    return true;
  }

  check(s: PitWallState, now: number): string | null {
    const dmg = s.pit?.damagePct ?? 0;
    const jumped = dmg - this.damage >= 5;
    this.damage = Math.max(this.damage, dmg);
    if (jumped && this.ready("damage", now, 20)) return "We have damage. How bad is it?";
    const flags = (s.flags ?? []).join("|");
    const newFlag = flags && flags !== this.flags;
    this.flags = flags;
    if (newFlag && this.ready("flag", now, 25)) return "Flag out. What do I do?";
    const compound = s.tyres?.compound?.toLowerCase() ?? "";
    const slicks = !["intermediate", "wet"].includes(compound);
    if (s.weather && slicks && (s.weather.rainPct >= 25 || s.weather.waterMm >= 0.4) && this.ready("rain", now, 90)) return "It's raining. Do we need inters?";
    if (s.weather && !slicks && s.weather.rainPct < 5 && s.weather.waterMm < 0.1 && this.ready("drying", now, 120)) return "Track's drying. Slicks?";
    if (s.fuelNeededKg !== undefined && s.fuelKg !== undefined && s.fuelNeededKg - s.fuelKg > 0.3 && this.ready("fuel", now, 120)) return "Are we OK on fuel?";
    if (s.ersPct !== undefined && s.ersPct < 12 && this.ready("battery", now, 90)) return "Battery's low.";
    if (s.carAhead && s.carAhead.gapS < 0.8 && s.carAhead.trend === "closing" && (s.ersPct ?? 0) >= 45 && this.ready("attack", now, 75)) return `Can I get ${s.carAhead.driver}?`;
    return null;
  }
}
