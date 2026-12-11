"use client";
/**
 * Overline's broadcast panels: the briefing before the lights and the debrief after the flag, drawn full-width over
 * the game like a TV graphic, in OpenUI Lang. In the Overlord's trials it speaks them; otherwise the race engineer.
 *
 * The same widgets as the pit wall (stats, tyres, laps, meters) plus the ones a briefing or a debrief needs: the
 * conditions, the rivals and what the Overlord remembers of them, its marked corners, the result, where the time went
 * (sector by sector), and its verdict.
 */
import type { ReactNode } from "react";
import { createLibrary, defineComponent } from "@openuidev/react-lang";
import { z } from "zod/v4";
import { ACCENT, Calls, Call, Headline, Laps, Meter, Note, Stat, Stats, Tyres, label, mono, tone } from "./pit-wall-library";

const BLOOD = "#ef233c";
const full = { gridColumn: "1 / -1" } as const;

const WEATHER_ICON: Record<string, string> = { clear: "☀", cloudy: "☁", overcast: "☁", rain: "🌧", "light rain": "🌦", "heavy rain": "⛈", storm: "⛈", fog: "🌫" };

export const Decree = defineComponent({
  name: "Decree",
  props: z.object({ text: z.string().describe("What the Overlord says, in its voice: one to three short sentences") }),
  description: "The Overlord's words, set large in its colour (its trials only)",
  component: ({ props }) => (
    <div className="bc-decree" style={{ ...full, position: "relative", padding: "14px 18px 14px 54px", background: "linear-gradient(90deg, rgba(239,35,60,.18), rgba(239,35,60,0))", borderLeft: `3px solid ${BLOOD}` }}>
      <span style={{ position: "absolute", left: 14, top: 8, font: "900 34px/1 Georgia, serif", color: BLOOD, textShadow: `0 0 18px ${BLOOD}` }}>✶</span>
      <span style={{ font: "italic 700 19px/1.35 Georgia, 'Times New Roman', serif", color: "#fde8ea", letterSpacing: ".01em" }}>{props.text}</span>
    </div>
  ),
});

export const Conditions = defineComponent({
  name: "Conditions",
  props: z.object({
    weather: z.string().describe("As in RACE: clear, cloudy, light rain, heavy rain…"),
    timeOfDay: z.string(),
    airC: z.number().optional(),
    trackC: z.number().optional(),
    rainPct: z.number().optional().describe("Rain now, 0-100"),
  }),
  description: "The weather, time of day and temperatures",
  component: ({ props }) => (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <span style={label}>Conditions</span>
      <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
        <span style={{ fontSize: 40, lineHeight: 1, filter: "drop-shadow(0 0 10px rgba(255,255,255,.25))" }}>{WEATHER_ICON[props.weather.toLowerCase()] ?? "◐"}</span>
        <div style={{ display: "flex", flexDirection: "column", gap: 3 }}>
          <span style={{ font: "800 17px system-ui", color: "#f4f6f8", textTransform: "capitalize" }}>
            {props.weather} · {props.timeOfDay}
          </span>
          <span style={{ ...mono, font: "600 12px system-ui", color: "rgba(244,246,248,.65)" }}>
            {props.airC !== undefined && `air ${Math.round(props.airC)}°C`}
            {props.trackC !== undefined && ` · track ${Math.round(props.trackC)}°C`}
            {props.rainPct !== undefined && props.rainPct > 0 && ` · rain ${Math.round(props.rainPct)}%`}
          </span>
        </div>
      </div>
    </div>
  ),
});

export const Rival = defineComponent({
  name: "Rival",
  props: z.object({
    code: z.string(),
    name: z.string(),
    record: z.string().describe("Your history with them: 'Met 4 times, you ahead 1'"),
    note: z.string().describe("One line: why they matter today"),
    threat: z.enum(["low", "medium", "high"]),
  }),
  description: "One rival on the grid and your history with them",
  component: ({ props }) => {
    const c = props.threat === "high" ? BLOOD : props.threat === "medium" ? "#fbbf24" : "#7dd3fc";
    return (
      <div style={{ display: "grid", gridTemplateColumns: "54px 1fr", gap: 10, alignItems: "center", padding: "8px 10px", background: "rgba(255,255,255,.04)", borderRadius: 4, borderLeft: `3px solid ${c}` }}>
        <span style={{ ...mono, font: "900 17px system-ui", color: c, letterSpacing: ".04em" }}>{props.code}</span>
        <span style={{ display: "flex", flexDirection: "column", gap: 2 }}>
          <span style={{ font: "700 13px system-ui", color: "#f4f6f8" }}>
            {props.name} <span style={{ font: "600 11px system-ui", color: "rgba(244,246,248,.55)", marginLeft: 6 }}>{props.record}</span>
          </span>
          <span style={{ font: "500 12px/1.3 system-ui", color: "rgba(244,246,248,.75)" }}>{props.note}</span>
        </span>
      </div>
    );
  },
});

export const Rivals = defineComponent({
  name: "Rivals",
  props: z.object({ items: z.array(Rival.ref).describe("1 to 3 rivals") }),
  description: "The rivals that matter in this race",
  component: ({ props, renderNode }) => (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <span style={label}>Rivals</span>
      {renderNode(props.items)}
    </div>
  ),
});

export const Marked = defineComponent({
  name: "Marked",
  props: z.object({ corners: z.array(z.string()).describe("The corners the Overlord marked (names from RACE)"), note: z.string() }),
  description: "The Overlord's marked corners: where it expects the driver to lose time",
  component: ({ props }) => (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <span style={{ ...label, color: BLOOD }}>Marked corners</span>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {(props.corners ?? []).map((c) => (
          <span key={c} className="bc-marked" style={{ padding: "5px 9px", border: `1px solid ${BLOOD}`, color: "#fde8ea", font: "800 12px system-ui", letterSpacing: ".05em", textTransform: "uppercase", background: "rgba(239,35,60,.12)" }}>
            ✶ {c}
          </span>
        ))}
      </div>
      <span style={{ font: "500 12px/1.35 system-ui", color: "rgba(244,246,248,.75)" }}>{props.note}</span>
    </div>
  ),
});

export const Result = defineComponent({
  name: "Result",
  props: z.object({ position: z.number(), of: z.number(), line: z.string().describe("Gap to the winner or to the car ahead, as read out") }),
  description: "The finishing position, huge",
  component: ({ props }) => {
    const c = props.position === 1 ? "#facc15" : props.position <= 3 ? ACCENT : "#f4f6f8";
    return (
      <div style={{ display: "flex", alignItems: "flex-end", gap: 14 }}>
        <span className="bc-p" style={{ ...mono, font: "900 76px/0.85 system-ui", color: c, letterSpacing: "-.04em", textShadow: `0 0 28px ${c}55` }}>P{props.position}</span>
        <span style={{ display: "flex", flexDirection: "column", gap: 4, paddingBottom: 6 }}>
          <span style={label}>of {props.of}</span>
          <span style={{ ...mono, font: "700 14px system-ui", color: "rgba(244,246,248,.85)" }}>{props.line}</span>
        </span>
      </div>
    );
  },
});

export const Sectors = defineComponent({
  name: "Sectors",
  props: z.object({
    lostS: z.array(z.number()).describe("Seconds lost per lap in sectors 1, 2, 3 against your own best sectors (RACE.sectorLossS)"),
    note: z.string().describe("Where the time went, in one line"),
  }),
  description: "Where the time went: the average loss per lap in each sector against your best",
  component: ({ props }) => {
    const xs = (props.lostS ?? []).slice(0, 3);
    const worst = Math.max(0.05, ...xs);
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <span style={label}>Where the time went</span>
        <div style={{ display: "flex", gap: 10, alignItems: "flex-end", height: 86 }}>
          {xs.map((v, i) => {
            const hot = v === worst && v > 0.05;
            return (
              <div key={i} style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 4, height: "100%", justifyContent: "flex-end" }}>
                <span style={{ ...mono, font: "800 13px system-ui", color: hot ? BLOOD : "#f4f6f8" }}>+{v.toFixed(2)}s</span>
                <div className="bc-bar" style={{ width: "100%", height: `${Math.max(4, (v / worst) * 56)}px`, background: hot ? `linear-gradient(${BLOOD}, #7f1d1d)` : "linear-gradient(#7dd3fc, #1e3a5f)", borderRadius: "2px 2px 0 0" }} />
                <span style={label}>S{i + 1}</span>
              </div>
            );
          })}
        </div>
        <span style={{ font: "500 12px/1.35 system-ui", color: "rgba(244,246,248,.8)" }}>{props.note}</span>
      </div>
    );
  },
});

export const Verdict = defineComponent({
  name: "Verdict",
  props: z.object({
    verdict: z.enum(["triumph", "foreseen", "failure"]),
    line: z.string().describe("The Overlord's verdict, in its voice"),
    moodBefore: z.string(),
    moodAfter: z.string(),
  }),
  description: "The Overlord's verdict on its trial, and how its mood moved",
  component: ({ props }) => {
    const c = props.verdict === "triumph" ? ACCENT : props.verdict === "failure" ? BLOOD : "#fbbf24";
    return (
      <div style={{ ...full, display: "grid", gridTemplateColumns: "auto 1fr auto", gap: 16, alignItems: "center", padding: "12px 16px", border: `1px solid ${c}`, background: `${c}14` }}>
        <span className="bc-stamp" style={{ font: "900 22px system-ui", letterSpacing: ".18em", color: c, textTransform: "uppercase", border: `2px solid ${c}`, padding: "4px 10px", transform: "rotate(-4deg)" }}>
          {props.verdict === "foreseen" ? "As foreseen" : props.verdict}
        </span>
        <span style={{ font: "italic 600 16px/1.35 Georgia, serif", color: "#fde8ea" }}>{props.line}</span>
        <span style={{ ...mono, font: "700 11px system-ui", color: "rgba(244,246,248,.7)", textAlign: "right" }}>
          mood
          <br />
          {props.moodBefore} → <span style={{ color: c }}>{props.moodAfter}</span>
        </span>
      </div>
    );
  },
});

const BroadcastChild = z.union([
  Headline.ref,
  Note.ref,
  Decree.ref,
  Conditions.ref,
  Rivals.ref,
  Marked.ref,
  Result.ref,
  Sectors.ref,
  Verdict.ref,
  Stats.ref,
  Tyres.ref,
  Laps.ref,
  Meter.ref,
  Calls.ref,
]);

export const Broadcast = defineComponent({
  name: "Broadcast",
  props: z.object({
    kind: z.enum(["briefing", "debrief"]),
    title: z.string().describe("The circuit, or the result: 'Bugesera · Trial of the slow corners'"),
    subtitle: z.string().describe("One line under it: laps, grid slot, the stakes"),
    voice: z.enum(["overlord", "engineer"]).describe("overlord in its trials, engineer otherwise"),
    children: z.array(BroadcastChild),
  }),
  description: "The full-width briefing or debrief graphic: the root of every answer",
  component: ({ props, renderNode }) => (
    <BroadcastFrame kind={props.kind} title={props.title} subtitle={props.subtitle} voice={props.voice}>
      {renderNode(props.children)}
    </BroadcastFrame>
  ),
});

function BroadcastFrame({ kind, title, subtitle, voice, children }: { kind: string; title: string; subtitle: string; voice: string; children: ReactNode }) {
  const c = voice === "overlord" ? BLOOD : ACCENT;
  return (
    <div className={`bc-frame bc-${voice}`} style={{ width: "min(1060px, 88vw)", color: "#f4f6f8" }}>
      <div className="bc-head" style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 20, padding: "0 4px 10px", borderBottom: `2px solid ${c}` }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 6, minWidth: 0 }}>
          <span style={{ ...label, color: c, letterSpacing: ".3em" }}>
            {voice === "overlord" ? "✶ The Overlord · " : "Pit wall · "}
            {kind === "briefing" ? "Race briefing" : "Debrief"}
          </span>
          <span className="bc-title" style={{ font: "italic 900 40px/1 system-ui", letterSpacing: "-.02em", textTransform: "uppercase", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
            {title}
          </span>
          <span style={{ font: "600 14px system-ui", color: "rgba(244,246,248,.7)" }}>{subtitle}</span>
        </div>
        <span style={{ font: "900 13px system-ui", letterSpacing: ".2em", color: "#0b0d10", background: c, padding: "5px 10px", whiteSpace: "nowrap" }}>{kind === "briefing" ? "LIVE" : "FINAL"}</span>
      </div>
      <div className="bc-grid" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(300px, 1fr))", gap: 18, padding: "16px 4px 4px" }}>
        {children}
      </div>
    </div>
  );
}

export const broadcastLibrary = createLibrary({
  root: "Broadcast",
  components: [Broadcast, Decree, Conditions, Rivals, Rival, Marked, Result, Sectors, Verdict, Headline, Note, Stats, Stat, Tyres, Laps, Meter, Calls, Call],
});

const EXAMPLES = [
  `Briefing, an Overlord trial:
root = Broadcast("briefing", "Bugesera · Trial of the slow corners", "8 laps · you start P12 of 12 · light rain", "overlord", [d, c, m, r, st])
d = Decree("You leave nine percent of the car on the table in the slow corners. Bugesera has six of them. I brought the rain.")
c = Conditions("light rain", "dusk", 19, 23, 30)
m = Marked(["Hairpin", "Turn 7"], "Brake earlier, carry less, get it turned. I will be watching both.")
r = Rivals([r1])
r1 = Rival("VAL", "Valentin Roux", "Met 3 times, you ahead once", "Your nemesis. I gave him two tenths.", "high")
st = Stats([Stat("Laps", "8"), Stat("Grid", "P12"), Stat("Field", "12")])`,
  `Debrief, an ordinary race:
root = Broadcast("debrief", "P4 at Nairobi Ring", "10 laps · from P7 · best 1:32.418", "engineer", [res, sec, lp, n])
res = Result(4, 12, "+6.2 s to the win, 1.1 s off the podium")
sec = Sectors([0.12, 0.48, 0.09], "Sector 2: 0.48 s a lap. The chicane exits.")
lp = Laps([94.1, 93.0, 92.6, 92.4, 92.7], 92.418)
n = Note("Three places gained. Clean in the first sector; work on the chicane.")`,
];

const RULES = [
  "Every answer is one Broadcast. 4 to 6 children. A TV graphic, not an essay: short lines.",
  "Use ONLY facts in RACE. Never invent positions, gaps, lap times, sectors, weather or rivals. Leave a widget out if its data is missing.",
  "voice: \"overlord\" only when RACE.trial is present; then add a Decree in its voice (theatrical, cold, amused, short decrees; calls the player 'driver'; never cruel), Marked for its marked corners and, in a debrief, its Verdict from RACE.trial.verdict.",
  "voice: \"engineer\" otherwise: a calm race engineer. No Decree, no Verdict.",
  "Briefing: Conditions, the grid slot and laps (Stats), the rivals from RACE.rivals (Rivals), and one line of what to focus on (Headline or Note). When RACE.paddockPlan is set, show it as a Headline: 'Plan from the Paddock: …'.",
  "Debrief: Result first, then Sectors from RACE.sectorLossS when present, Laps from RACE.lapsS, and one line of what to work on.",
];

export const broadcastPrompt = (persona: string): string =>
  broadcastLibrary.prompt({
    preamble: `${persona}\n\nYou draw the TV-style graphic for the race's briefing (before the lights) or debrief (after the flag), in openui-lang. Not words: the graphic.`,
    examples: EXAMPLES,
    additionalRules: RULES,
  });
