/**
 * Overline's briefing and debrief: what the race is about before the lights, what happened after the flag, drawn as
 * a broadcast graphic in OpenUI Lang (broadcast-library.tsx).
 *
 * In one of the Overlord's trials it speaks them in its own voice, from what it planned and what it remembers (its
 * decree, its marked corners, the nemesis, its verdict and mood). Otherwise the race engineer does.
 *
 * `LapLog` keeps what the HUD forgets: every lap's time, every sector's time (taken at the sector lines from the lap
 * clock, so it never depends on when the telemetry refreshes its own sector fields), and the fuel used per lap.
 */
import type { CarTelemetry, RaceResultEntry, RaceStandingEntry } from "@/types/f1";
import { errorText, localAiOn, type EngineerAiConfig } from "@/lib/ai/engineer-radio";
import { OVERLORD_CHARACTER, moodOf } from "@/lib/ai/overlord/overlord-persona";
import type { RaceRecorded, Rival } from "@/lib/ai/overlord/overlord-memory";
import { anySignal, clean, streamAi, type PanelStream } from "./pit-wall";
import { broadcastPrompt } from "./broadcast-library";

const ENGINEER_PERSONA =
  "You are the race engineer of the player's team in a racing game: calm, precise, warm, a few words at a time. You speak to your driver as 'you'.";

// ── What the HUD forgets ──

export class LapLog {
  private runId: unknown = undefined;
  /** The run the log is on (a restart or a new race starts another) */
  get runIdSeen(): unknown {
    return this.runId;
  }
  private lapCount = -1;
  private sector = 1;
  private boundaryMs = 0;
  private sectorsNow: number[] = [];
  private fuelAtLapStart = NaN;
  /** Completed laps' times (s), oldest first, this run */
  readonly lapsS: number[] = [];
  /** Completed laps' sector times (s), from lap 2 (a standing start would skew the first) */
  readonly sectorsS: number[][] = [];
  /** Fuel burned on each completed lap (kg) */
  readonly fuelPerLapKg: number[] = [];

  update(t: CarTelemetry): void {
    if (t.runId !== this.runId) {
      this.runId = t.runId;
      this.lapsS.length = this.sectorsS.length = this.fuelPerLapKg.length = 0;
      this.lapCount = t.lapCount;
      this.sector = t.currentSector;
      this.boundaryMs = 0;
      this.sectorsNow = [];
      this.fuelAtLapStart = t.fuelKg;
      return;
    }
    if (t.lapCount !== this.lapCount) {
      const lapNo = this.lapCount;
      this.lapCount = t.lapCount;
      if (t.lastLapTimeMs && t.lastLapTimeMs > 0) {
        this.lapsS.push(t.lastLapTimeMs / 1000);
        const s3 = t.lastLapTimeMs - this.boundaryMs;
        if (this.sectorsNow.length === 2 && s3 > 0 && lapNo >= 1) this.sectorsS.push([...this.sectorsNow, s3 / 1000]);
      }
      if (Number.isFinite(this.fuelAtLapStart) && Number.isFinite(t.fuelKg) && this.fuelAtLapStart > t.fuelKg) this.fuelPerLapKg.push(this.fuelAtLapStart - t.fuelKg);
      this.fuelAtLapStart = t.fuelKg;
      this.sector = t.currentSector;
      this.boundaryMs = 0;
      this.sectorsNow = [];
      return;
    }
    if (t.currentSector !== this.sector) {
      // crossed a sector line on this lap: the sector just finished took the lap clock since the last line
      if (t.currentSector === this.sector + 1) {
        this.sectorsNow.push((t.currentLapTimeMs - this.boundaryMs) / 1000);
        this.boundaryMs = t.currentLapTimeMs;
      }
      this.sector = t.currentSector;
    }
  }

  /** Average loss per lap in each sector against the best of that sector this run (s); null with under 2 laps */
  sectorLossS(): number[] | null {
    const laps = this.sectorsS.slice(1); // the first full lap still carries the start
    if (laps.length < 2) return null;
    return [0, 1, 2].map((i) => {
      const xs = laps.map((l) => l[i]).filter((v) => Number.isFinite(v) && v > 0);
      if (!xs.length) return 0;
      const best = Math.min(...xs);
      const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
      return Math.round((mean - best) * 100) / 100;
    });
  }

  /** Fuel per lap (kg), the median of the laps run */
  fuelRateKg(): number | null {
    const xs = [...this.fuelPerLapKg].filter((v) => v > 0.05 && v < 10).sort((a, b) => a - b);
    return xs.length ? Math.round(xs[Math.floor(xs.length / 2)] * 100) / 100 : null;
  }
}

// ── The facts each graphic is drawn from ──

export interface TrialFacts {
  decree: string;
  focus: string;
  marked: string[];
  mood: string;
  nemesis?: string;
  verdict?: "triumph" | "foreseen" | "failure";
  verdictLine?: string;
  moodBefore?: string;
  moodAfter?: string;
}

export interface BriefingState {
  kind: "briefing";
  circuit: string;
  laps?: number;
  grid?: { position: number; of: number };
  conditions: { weather: string; timeOfDay: string; airC?: number; trackC?: number; rainPct?: number };
  compound?: string;
  rivals: { code: string; name: string; record: string; threat: "low" | "medium" | "high"; nemesis?: boolean }[];
  trial?: TrialFacts;
  /** The race plan the team principal adopted in the Paddock for this circuit */
  paddockPlan?: string;
  /** A career round's word from the Paddock: the upgrades on the car, the plays in use, hearings pending */
  paddockNotes?: string[];
}

export interface DebriefState {
  kind: "debrief";
  circuit: string;
  result?: { position: number; of: number; gapToWinnerS: number | null; gapToCarAheadS: number | null; gridStart?: number; dnf?: boolean };
  bestLapS: number | null;
  fieldBestLapS: number | null;
  lapsS: number[];
  sectorLossS: number[] | null;
  trackLimitStrikes?: number;
  penaltiesS?: number;
  battles: { code: string; name: string; youAhead: boolean }[];
  trial?: TrialFacts;
  /** A career round's: what goes back to the Paddock (prize money, hearings, the plays used) */
  paddockNotes?: string[];
}

export type BroadcastState = BriefingState | DebriefState;

const WEATHER_WORDS: Record<string, string> = {};
const weatherWord = (id: string) => WEATHER_WORDS[id] ?? id.replace(/[_-]+/g, " ");
const timeWord = (id: string) => id.replace(/[_-]+/g, " ");

export function briefingState(o: {
  circuit: string;
  t: CarTelemetry;
  weather: { preset: string; timeOfDay: string; airC?: number; trackC?: number; rain?: number };
  rivals: Record<string, Rival>;
  nemesis: Rival | null;
  trial?: TrialFacts;
  paddockPlan?: string | null;
  paddockNotes?: string[];
}): BriefingState {
  const race = o.t.race;
  const st: RaceStandingEntry[] = race?.standings ?? [];
  const me = st.findIndex((s) => s.isPlayer);
  const rivals: BriefingState["rivals"] = [];
  const add = (code: string, name: string) => {
    if (rivals.some((r) => r.code === code) || rivals.length >= 3) return;
    const r = o.rivals[code];
    const nemesis = o.nemesis?.code === code;
    rivals.push({
      code,
      name: r?.name ?? name,
      record: r ? `Met ${r.battles} time${r.battles === 1 ? "" : "s"}, you ahead ${r.won}` : "First meeting",
      threat: nemesis ? "high" : r && r.battles >= 2 ? "medium" : "low",
      nemesis: nemesis || undefined,
    });
  };
  // the nemesis first, then anyone the player has history with, then whoever lines up beside them
  if (o.nemesis) {
    const n = st.find((s) => s.driverCode === o.nemesis!.code);
    if (n) add(n.driverCode, n.name ?? o.nemesis.name ?? n.driverCode);
  }
  for (const s of st) if (!s.isPlayer && o.rivals[s.driverCode]?.battles) add(s.driverCode, s.name ?? s.driverCode);
  for (const i of [me - 1, me + 1, me - 2]) if (i >= 0 && st[i] && !st[i].isPlayer) add(st[i].driverCode, st[i].name ?? st[i].driverCode);
  const compound = st[me]?.compound;
  return {
    kind: "briefing",
    circuit: o.circuit,
    laps: race?.totalLaps,
    grid: me >= 0 ? { position: me + 1, of: st.length } : undefined,
    conditions: {
      weather: weatherWord(o.weather.preset),
      timeOfDay: timeWord(o.weather.timeOfDay),
      airC: o.weather.airC !== undefined ? Math.round(o.weather.airC) : undefined,
      trackC: o.weather.trackC !== undefined ? Math.round(o.weather.trackC) : undefined,
      rainPct: o.weather.rain !== undefined ? Math.round(o.weather.rain * 100) : undefined,
    },
    compound,
    rivals,
    trial: o.trial,
    paddockPlan: o.paddockPlan ?? undefined,
    paddockNotes: o.paddockNotes?.length ? o.paddockNotes : undefined,
  };
}

export function debriefState(o: { circuit: string; t: CarTelemetry; results: readonly RaceResultEntry[]; log: LapLog; gridStart?: number; recorded?: RaceRecorded | null; trial?: TrialFacts }): DebriefState {
  const me = o.results.find((r) => r.isPlayer);
  const ahead = me ? o.results.find((r) => r.position === me.position - 1) : undefined;
  const fieldBest = Math.min(...o.results.map((r) => r.bestLapMs ?? Infinity));
  const trial = o.trial && o.recorded?.verdict
    ? {
        ...o.trial,
        verdict: o.recorded.verdict,
        moodBefore: moodOf(o.recorded.wrathBefore),
        moodAfter: moodOf(o.recorded.wrathAfter),
      }
    : o.trial;
  return {
    kind: "debrief",
    circuit: o.circuit,
    result: me
      ? {
          position: me.position,
          of: o.results.length,
          gapToWinnerS: me.gapS,
          gapToCarAheadS: me.gapS !== null && ahead?.gapS !== undefined ? Math.round(((me.gapS ?? 0) - (ahead?.gapS ?? 0)) * 10) / 10 : me.position === 2 ? me.gapS : null,
          gridStart: o.gridStart,
          dnf: me.dnf || undefined,
        }
      : undefined,
    bestLapS: me?.bestLapMs ? me.bestLapMs / 1000 : o.t.bestLapTimeMs ? o.t.bestLapTimeMs / 1000 : null,
    fieldBestLapS: Number.isFinite(fieldBest) ? fieldBest / 1000 : null,
    lapsS: o.log.lapsS.slice(-12),
    sectorLossS: o.log.sectorLossS(),
    trackLimitStrikes: o.t.trackLimits?.totalStrikes,
    penaltiesS: o.t.trackLimits?.penaltyS,
    battles: (o.recorded?.battles ?? []).slice(0, 3).map((b) => ({ code: b.code, name: b.name, youAhead: b.playerAhead })),
    trial,
  };
}

// ── Drawing ──

/** Streams the graphic from the engineer AI (in the Overlord's character for its trials), else the game draws it */
export async function drawBroadcast(state: BroadcastState, cfg: EngineerAiConfig, out: PanelStream, signal: AbortSignal): Promise<void> {
  let aiError: string | undefined;
  if (localAiOn(cfg)) {
    const timeout = new AbortController();
    const timer = setTimeout(() => timeout.abort(), 25_000);
    try {
      let text = "";
      const persona = state.trial ? OVERLORD_CHARACTER : ENGINEER_PERSONA;
      const full = await streamAi(
        [
          { role: "system", content: broadcastPrompt(persona) },
          { role: "user", content: `RACE: ${JSON.stringify(state)}\n\nDraw the ${state.kind}.` },
        ],
        cfg,
        anySignal([signal, timeout.signal]),
        (d) => {
          text += d;
          out.onText(clean(text));
        },
        1100
      );
      const program = clean(full || text);
      if (/^\s*root\s*=\s*Broadcast/m.test(program)) return out.onDone(program, "ai");
      aiError = "the model didn't answer in OpenUI Lang";
    } catch (e) {
      if (signal.aborted) return;
      aiError = errorText(e);
    } finally {
      clearTimeout(timer);
    }
  }
  if (signal.aborted) return;
  out.onDone(state.kind === "briefing" ? gameBriefing(state) : gameDebrief(state), "game", aiError);
}

/** What is said aloud as the graphic lands */
export function spokenLine(state: BroadcastState): string {
  if (state.kind === "briefing") {
    if (state.trial) return state.trial.decree;
    const g = state.grid ? `You start P${state.grid.position}.` : "";
    const n = state.rivals.find((r) => r.nemesis) ?? state.rivals[0];
    return `${g} ${state.laps ? `${state.laps} laps.` : ""} ${n ? `Watch ${n.name}.` : ""} Good luck.`.replace(/\s+/g, " ").trim();
  }
  if (state.trial?.verdictLine) return state.trial.verdictLine;
  const r = state.result;
  if (!r) return "Session over.";
  if (r.dnf) return "That's a retirement. We'll regroup.";
  const worst = state.sectorLossS ? state.sectorLossS.indexOf(Math.max(...state.sectorLossS)) : -1;
  const where = worst >= 0 && state.sectorLossS![worst] >= 0.1 ? ` Sector ${worst + 1} cost you ${state.sectorLossS![worst].toFixed(1)} a lap.` : "";
  return `P${r.position}. ${r.position === 1 ? "Brilliant drive, that's the win." : r.position <= 3 ? "Podium. Well done." : "Solid work."}${where}`;
}

// ── The game's own graphics (no model) ──

const q = (s: string) => JSON.stringify(s);
const fmtLap = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(3).padStart(6, "0")}`;

function program(kind: string, title: string, subtitle: string, voice: string, lines: string[], extra: string[] = []): string {
  const body = lines.filter(Boolean);
  const names = body.map((l) => l.split("=")[0].trim());
  return [`root = Broadcast(${q(kind)}, ${q(title)}, ${q(subtitle)}, ${q(voice)}, [${names.join(", ")}])`, ...body, ...extra].join("\n");
}

export function gameBriefing(s: BriefingState): string {
  const voice = s.trial ? "overlord" : "engineer";
  const title = s.trial ? `${s.circuit} · The Overlord's trial` : s.circuit;
  const sub = [s.laps ? `${s.laps} laps` : "", s.grid ? `you start P${s.grid.position} of ${s.grid.of}` : "", s.conditions.weather].filter(Boolean).join(" · ");
  const c = s.conditions;
  const lines: string[] = [];
  if (s.trial) lines.push(`d = Decree(${q(s.trial.decree)})`);
  lines.push(`c = Conditions(${q(c.weather)}, ${q(c.timeOfDay)}${c.airC !== undefined ? `, ${c.airC}` : ", null"}${c.trackC !== undefined ? `, ${c.trackC}` : ", null"}${c.rainPct ? `, ${c.rainPct}` : ""})`);
  if (s.trial?.marked.length) lines.push(`m = Marked([${s.trial.marked.map(q).join(", ")}], ${q(`${s.trial.focus}. It will be watching.`)})`);
  const extra: string[] = [];
  if (s.rivals.length) {
    lines.push(`r = Rivals([${s.rivals.map((_, i) => `r${i}`).join(", ")}])`);
    s.rivals.forEach((r, i) =>
      extra.push(`r${i} = Rival(${q(r.code)}, ${q(r.name)}, ${q(r.record)}, ${q(r.nemesis ? (s.trial ? "Your nemesis. It put them here." : "Your nemesis. You know how they race.") : r.threat === "medium" ? "You have history." : "Lines up next to you.")}, ${q(r.threat)})`)
    );
  }
  const stats = [s.laps ? `Stat("Laps", ${q(String(s.laps))})` : "", s.grid ? `Stat("Grid", ${q(`P${s.grid.position}`)})` : "", s.grid ? `Stat("Field", ${q(String(s.grid.of))})` : "", s.compound ? `Stat("Tyres", ${q(s.compound)})` : ""].filter(Boolean);
  if (stats.length >= 2) lines.push(`st = Stats([${stats.join(", ")}])`);
  if (s.paddockPlan) lines.push(`pl = Headline(${q(`Plan from the Paddock: ${s.paddockPlan}`)}, "good")`);
  if (s.paddockNotes?.length) lines.push(`pn = Note(${q(s.paddockNotes.join(" "))})`);
  if (!s.trial && !s.paddockPlan && !s.paddockNotes?.length) lines.push(`n = Note(${q(c.rainPct && c.rainPct > 10 ? "Wet out there: be gentle on the first lap and mind the paint." : "Clean start, then settle into a rhythm. Tyres come in after two laps.")})`);
  return program("briefing", title, sub || "Race", voice, lines, extra);
}

export function gameDebrief(s: DebriefState): string {
  const voice = s.trial ? "overlord" : "engineer";
  const r = s.result;
  const title = r ? (r.dnf ? `DNF at ${s.circuit}` : `P${r.position} at ${s.circuit}`) : s.circuit;
  const sub = [s.lapsS.length ? `${s.lapsS.length} laps` : "", r?.gridStart ? `from P${r.gridStart}` : "", s.bestLapS ? `best ${fmtLap(s.bestLapS)}` : ""].filter(Boolean).join(" · ");
  const lines: string[] = [];
  if (r) {
    const gap = r.position === 1 ? "Winner" : r.gapToWinnerS !== null ? `+${r.gapToWinnerS.toFixed(1)} s to the win` : "Classified";
    lines.push(`res = Result(${r.position}, ${r.of}, ${q(gap)})`);
  }
  if (s.trial?.verdict && s.trial.verdictLine) lines.push(`v = Verdict(${q(s.trial.verdict)}, ${q(s.trial.verdictLine)}, ${q(s.trial.moodBefore ?? s.trial.mood)}, ${q(s.trial.moodAfter ?? s.trial.mood)})`);
  if (s.sectorLossS) {
    const worst = s.sectorLossS.indexOf(Math.max(...s.sectorLossS));
    lines.push(`sec = Sectors([${s.sectorLossS.join(", ")}], ${q(s.sectorLossS[worst] >= 0.1 ? `Sector ${worst + 1}: ${s.sectorLossS[worst].toFixed(2)} s a lap against your best there.` : "Consistent everywhere. The time is in the car now.")})`);
  }
  if (s.lapsS.length >= 2) lines.push(`lp = Laps([${s.lapsS.map((v) => v.toFixed(3)).join(", ")}]${s.bestLapS ? `, ${s.bestLapS}` : ""})`);
  const stats = [
    s.bestLapS ? `Stat("Best lap", ${q(fmtLap(s.bestLapS))}${s.fieldBestLapS && s.bestLapS <= s.fieldBestLapS + 0.0005 ? `, null, "good"` : ""})` : "",
    s.fieldBestLapS ? `Stat("Field best", ${q(fmtLap(s.fieldBestLapS))})` : "",
    s.trackLimitStrikes !== undefined ? `Stat("Track limits", ${q(String(s.trackLimitStrikes))}${s.trackLimitStrikes > 2 ? `, null, "warn"` : ""})` : "",
    s.penaltiesS ? `Stat("Penalties", ${q(`+${s.penaltiesS}`)}, "s", "urgent")` : "",
  ].filter(Boolean);
  if (stats.length >= 2) lines.push(`st = Stats([${stats.slice(0, 4).join(", ")}])`);
  if (s.paddockNotes?.length) lines.push(`pd = Note(${q(`For the Paddock: ${s.paddockNotes.join(" ")}`)})`);
  if (!s.trial) {
    const b = s.battles[0];
    lines.push(`n = Note(${q(b ? `${b.youAhead ? "You came out ahead of" : "You lost the fight with"} ${b.name}. ${s.sectorLossS ? "Work on the sector in red." : ""}` : "Good data from that one. We'll look at it before the next race.")})`);
  }
  return program("debrief", title, sub || "Race", voice, lines);
}
