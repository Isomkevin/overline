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
}

/** The race as the pit wall may know it: the radio's facts plus the crew's plan and the dials an order may turn */
export function pitWallState(t: CarTelemetry, recentLapsS: number[], pitEnabled: boolean): PitWallState {
  const s: PitWallState = raceContext(t);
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
function clean(raw: string): string {
  let s = raw.replace(/<think>[\s\S]*?(<\/think>|$)/gi, "");
  const fence = s.match(/```[a-z-]*\s*\n([\s\S]*?)(```|$)/i);
  if (fence) s = fence[1];
  const at = s.search(/^\s*root\s*=/m);
  return at > 0 ? s.slice(at) : s;
}

function anySignal(signals: AbortSignal[]): AbortSignal {
  const ac = new AbortController();
  for (const s of signals) {
    if (s.aborted) ac.abort();
    else s.addEventListener("abort", () => ac.abort(), { once: true });
  }
  return ac.signal;
}

type Msg = { role: "system" | "user" | "assistant"; content: string };

/** Streams from Ollama or an OpenAI-compatible server; Overline Cloud answers in one piece */
async function streamAi(messages: Msg[], cfg: EngineerAiConfig, signal: AbortSignal, onDelta: (d: string) => void): Promise<string> {
  if (cfg.provider === "cloud") {
    const text = await chatLocalAi(messages, cfg, signal, { maxTokens: 700, temperature: 0.2, purpose: "engineer" });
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
        ? { model: cfg.model, messages, stream: true, keep_alive: "15m", options: { temperature: 0.2, num_predict: 700 } }
        : { model: cfg.model, messages, temperature: 0.2, max_tokens: 700, stream: true }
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

function overviewPanel(c: PitWallState): string {
  const head = c.position !== undefined ? `h = Headline(${q(`P${c.position} of ${c.fieldSize ?? "?"}`)})` : `h = Headline(${q(`${c.speedKmh} km/h, gear ${c.gear}`)})`;
  return program("RACE", "info", [head, statsLine(c), ...gapLines(c), tyreLine(c)]);
}
