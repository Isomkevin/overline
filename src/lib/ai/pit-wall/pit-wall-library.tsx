"use client";
/**
 * Overline's pit wall: the race engineer answers with a panel on the HUD, written in OpenUI Lang.
 *
 * This is the vocabulary the engineer may draw with: a handful of motorsport widgets (tyres, gaps, lap trend, a
 * strategy call) and the orders a button may give the car (box this lap, stay out, an engine map, brake balance).
 * Small on purpose: the prompt stays short enough for a small model on the player's own machine.
 *
 * Every number on a panel comes from the race as the engineer was given it; the orders go through the same
 * functions as the MFD (pit strategy, live tuner), so a panel can do nothing the player couldn't do by hand.
 */
import type { CSSProperties, ReactNode } from "react";
import { action, createLibrary, defineAction, defineComponent, useIsStreaming, useTriggerAction, type ActionPlan } from "@openuidev/react-lang";
import { z } from "zod/v4";

export const ACCENT = "#ccff00";
export const TONE: Record<string, string> = { info: "#7dd3fc", good: ACCENT, warn: "#fbbf24", urgent: "#f43f5e" };
export const tone = (t?: string) => TONE[t ?? "info"] ?? TONE.info;
const COMPOUND_COLOUR: Record<string, string> = {
  supersoft: "#c084fc",
  soft: "#ef4444",
  medium: "#facc15",
  hard: "#f4f4f5",
  intermediate: "#22c55e",
  wet: "#3b82f6",
};

export const label: CSSProperties = { font: "700 10px/1 system-ui, sans-serif", letterSpacing: ".12em", textTransform: "uppercase", color: "rgba(244,246,248,.55)" };
export const mono: CSSProperties = { fontVariantNumeric: "tabular-nums", fontFeatureSettings: '"tnum"' };

// ── Orders a button can give ──

export const COMPOUNDS = ["supersoft", "soft", "medium", "hard", "intermediate", "wet"] as const;

export const BoxAction = defineAction({
  name: "Box",
  description: "Box this lap: the crew fits this compound at the stop (and repairs damage when repair is true)",
  params: z.object({
    compound: z.enum(COMPOUNDS).describe("Tyre compound to fit; only one the crew has (RACE_STATE.pit.compounds)"),
    repair: z.boolean().optional().describe("Repair damage at the stop (default true)"),
  }),
});

export const StayOutAction = defineAction({
  name: "StayOut",
  description: "Cancel the call to box: stay out this lap",
  params: z.object({}),
});

export const EngineMapAction = defineAction({
  name: "EngineMap",
  description: "Engine map: 1 Quali (max power), 2 Race, 3 Smooth/Wet, 4 Lean, 5 Save fuel",
  params: z.object({ map: z.number().int().min(1).max(5) }),
});

export const BrakeBiasAction = defineAction({
  name: "BrakeBias",
  description: "Front brake balance in % (e.g. 56.5). Within 3% of the current value",
  params: z.object({ pct: z.number() }),
});

export const PlanStopAction = defineAction({
  name: "PlanStop",
  description: "Change the team's race plan (kept in the Paddock): its next stop moves to this lap with this compound",
  params: z.object({ lap: z.number().int().min(1), compound: z.enum(COMPOUNDS) }),
});

export const NewWingAction = defineAction({
  name: "NewWing",
  description: "Fit a new front wing at the next stop, paid from the team's budget (RACE_STATE.team.wingCostK)",
  params: z.object({}),
});

export const StandDownAction = defineAction({
  name: "StandDown",
  description: "Stop using one of the team's grey-area plays for the rest of the race (RACE_STATE.team.plays)",
  params: z.object({ ref: z.string() }),
});

// ── Widgets ──

const CallSchema = z.object({
  label: z.string().describe("What the button does, 2-4 words: 'Box for mediums', 'Lean map'"),
  action: action().describe("@Box(...), @StayOut(), @EngineMap(n), @BrakeBias(pct), @PlanStop(lap, compound), @NewWing(), @StandDown(ref), or @ToAssistant(\"follow-up question\")"),
  tone: z.enum(["info", "good", "warn", "urgent"]).optional(),
});

export const Call = defineComponent({
  name: "Call",
  props: CallSchema,
  description: "A button on the pit wall: an order to the car, or a follow-up question to the engineer",
  component: ({ props }) => {
    const trigger = useTriggerAction();
    const streaming = useIsStreaming();
    const c = tone(props.tone);
    return (
      <button
        type="button"
        disabled={streaming}
        onClick={() => trigger(props.label, undefined, props.action as unknown as ActionPlan)}
        style={{
          pointerEvents: "auto",
          cursor: streaming ? "default" : "pointer",
          padding: "7px 12px",
          borderRadius: 4,
          border: `1px solid ${c}`,
          background: props.tone === "urgent" || props.tone === "good" ? c : "rgba(255,255,255,.04)",
          color: props.tone === "urgent" || props.tone === "good" ? "#0b0d10" : c,
          font: "800 12px/1 system-ui, sans-serif",
          letterSpacing: ".04em",
          textTransform: "uppercase",
          opacity: streaming ? 0.5 : 1,
        }}
      >
        {props.label}
      </button>
    );
  },
});

export const Calls = defineComponent({
  name: "Calls",
  props: z.object({ calls: z.array(Call.ref).describe("1 to 3 buttons") }),
  description: "A row of 1-3 Call buttons",
  component: ({ props, renderNode }) => <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 2 }}>{renderNode(props.calls)}</div>,
});

export const Headline = defineComponent({
  name: "Headline",
  props: z.object({ text: z.string().describe("The answer in a few words: 'Box now, mediums', '1.4 s to VER, closing'"), tone: z.enum(["info", "good", "warn", "urgent"]).optional() }),
  description: "The answer in a few big words",
  component: ({ props }) => <div style={{ font: "800 20px/1.15 system-ui, sans-serif", color: tone(props.tone), letterSpacing: "-.01em" }}>{props.text}</div>,
});

export const Note = defineComponent({
  name: "Note",
  props: z.object({ text: z.string().describe("One short sentence of why") }),
  description: "One short line of explanation",
  component: ({ props }) => <div style={{ font: "500 13px/1.35 system-ui, sans-serif", color: "rgba(244,246,248,.85)" }}>{props.text}</div>,
});

export const Stat = defineComponent({
  name: "Stat",
  props: z.object({
    label: z.string(),
    value: z.string().describe("The figure as read out: 'P4', '1:21.4', '38.2'"),
    unit: z.string().optional().describe("kg, s, %, °C, km/h"),
    tone: z.enum(["info", "good", "warn", "urgent"]).optional(),
  }),
  description: "One figure with its label",
  component: ({ props }) => (
    <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 70 }}>
      <span style={label}>{props.label}</span>
      <span style={{ ...mono, font: "800 18px/1 system-ui, sans-serif", color: props.tone ? tone(props.tone) : "#f4f6f8" }}>
        {props.value}
        {props.unit && <span style={{ fontSize: 11, fontWeight: 600, opacity: 0.6, marginLeft: 3 }}>{props.unit}</span>}
      </span>
    </div>
  ),
});

export const Stats = defineComponent({
  name: "Stats",
  props: z.object({ items: z.array(Stat.ref).describe("2 to 4 Stat") }),
  description: "A row of 2-4 figures",
  component: ({ props, renderNode }) => <div style={{ display: "flex", gap: 18, flexWrap: "wrap" }}>{renderNode(props.items)}</div>,
});

export const Tyres = defineComponent({
  name: "Tyres",
  props: z.object({
    temps: z.array(z.number()).describe("Tread temperatures °C in order FL, FR, RL, RR"),
    windowLow: z.number().describe("Bottom of the compound's window °C"),
    windowHigh: z.number().describe("Top of the window °C"),
    wear: z.array(z.number()).optional().describe("Wear % FL, FR, RL, RR"),
    compound: z.enum(COMPOUNDS).optional(),
  }),
  description: "The four tyres seen from above, coloured cold/in window/hot, with wear",
  component: ({ props }) => {
    const t = props.temps ?? [];
    const colour = (v: number) => (v > props.windowHigh + 5 ? TONE.urgent : v > props.windowHigh ? TONE.warn : v < props.windowLow - 5 ? "#60a5fa" : v < props.windowLow ? "#93c5fd" : ACCENT);
    const cell = (i: number, name: string) => (
      <div key={name} style={{ display: "flex", alignItems: "center", gap: 8, flexDirection: i % 2 ? "row-reverse" : "row" }}>
        <div style={{ width: 20, height: 34, borderRadius: 5, background: t[i] !== undefined ? colour(t[i]) : "#444", boxShadow: "inset 0 0 0 2px rgba(0,0,0,.35)" }} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: i % 2 ? "flex-end" : "flex-start" }}>
          <span style={{ ...mono, font: "800 15px/1 system-ui, sans-serif", color: "#f4f6f8" }}>{t[i] !== undefined ? `${Math.round(t[i])}°` : "–"}</span>
          {props.wear?.[i] !== undefined && <span style={{ ...mono, font: "600 11px/1.3 system-ui", color: "rgba(244,246,248,.6)" }}>{Math.round(props.wear[i])}% worn</span>}
        </div>
      </div>
    );
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span style={label}>Tyres</span>
          {props.compound && (
            <span style={{ display: "flex", alignItems: "center", gap: 6, font: "700 11px system-ui", color: "#f4f6f8", textTransform: "uppercase" }}>
              <span style={{ width: 10, height: 10, borderRadius: "50%", border: `3px solid ${COMPOUND_COLOUR[props.compound]}` }} />
              {props.compound}
            </span>
          )}
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px 28px", padding: "4px 6px" }}>
          {cell(0, "fl")}
          {cell(1, "fr")}
          {cell(2, "rl")}
          {cell(3, "rr")}
        </div>
        <span style={{ ...label, letterSpacing: ".06em", textTransform: "none" }}>
          window {Math.round(props.windowLow)}–{Math.round(props.windowHigh)}°C
        </span>
      </div>
    );
  },
});

export const Gap = defineComponent({
  name: "Gap",
  props: z.object({
    driver: z.string().describe("Driver code, e.g. VER"),
    seconds: z.number().describe("Gap in seconds"),
    side: z.enum(["ahead", "behind"]),
    trend: z.enum(["closing", "dropping back", "steady"]).optional(),
  }),
  description: "The gap to the car ahead or behind, as a bar, with its trend",
  component: ({ props }) => {
    const pct = Math.max(4, Math.min(100, 100 - (Math.min(props.seconds, 5) / 5) * 100));
    const threat = props.side === "behind" && props.trend === "closing";
    const chase = props.side === "ahead" && props.trend === "closing";
    const c = threat ? TONE.urgent : chase ? ACCENT : TONE.info;
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
          <span style={label}>{props.side === "ahead" ? "Car ahead" : "Car behind"}</span>
          <span style={{ ...mono, font: "800 15px system-ui", color: "#f4f6f8" }}>
            {props.driver} <span style={{ color: c }}>{props.side === "ahead" ? "+" : "−"}{props.seconds.toFixed(1)}s</span>
            {props.trend && props.trend !== "steady" && <span style={{ font: "600 11px system-ui", color: c, marginLeft: 6 }}>{props.trend === "closing" ? "▼ closing" : "▲ dropping"}</span>}
          </span>
        </div>
        <div style={{ height: 6, borderRadius: 3, background: "rgba(255,255,255,.1)", overflow: "hidden", direction: props.side === "behind" ? "rtl" : "ltr" }}>
          <div style={{ width: `${pct}%`, height: "100%", background: c, transition: "width .4s" }} />
        </div>
      </div>
    );
  },
});

export const Laps = defineComponent({
  name: "Laps",
  props: z.object({
    times: z.array(z.number()).describe("Recent lap times in seconds, oldest first"),
    best: z.number().optional().describe("Personal best lap in seconds"),
  }),
  description: "A small chart of recent lap times against the best",
  component: ({ props }) => {
    const xs = (props.times ?? []).filter((v) => Number.isFinite(v) && v > 0);
    if (xs.length < 2) return null;
    const lo = Math.min(...xs, props.best ?? Infinity);
    const hi = Math.max(...xs);
    const span = Math.max(0.2, hi - lo);
    const w = 220;
    const h = 46;
    const pts = xs.map((v, i) => `${(i / (xs.length - 1)) * w},${h - 4 - ((hi - v) / span) * (h - 8)}`);
    const fmt = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`;
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <span style={label}>Lap times</span>
        <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{ overflow: "visible" }}>
          {props.best && <line x1={0} x2={w} y1={h - 4 - ((hi - props.best) / span) * (h - 8)} y2={h - 4 - ((hi - props.best) / span) * (h - 8)} stroke="#c084fc" strokeDasharray="3 3" />}
          <polyline points={pts.join(" ")} fill="none" stroke={ACCENT} strokeWidth={2} />
          {pts.map((p, i) => {
            const [x, y] = p.split(",").map(Number);
            return <circle key={i} cx={x} cy={y} r={2.5} fill={ACCENT} />;
          })}
        </svg>
        <span style={{ ...mono, font: "600 11px system-ui", color: "rgba(244,246,248,.6)" }}>
          last {fmt(xs[xs.length - 1])}
          {props.best ? ` · best ${fmt(props.best)}` : ""}
        </span>
      </div>
    );
  },
});

export const Option = defineComponent({
  name: "Option",
  props: z.object({
    title: z.string().describe("The plan in a few words: 'Box now for mediums'"),
    detail: z.string().describe("One line: what it costs and gains"),
    call: Call.ref,
  }),
  description: "One strategy option with its button",
  component: ({ props, renderNode }) => (
    <div style={{ flex: "1 1 150px", display: "flex", flexDirection: "column", gap: 6, padding: 10, borderRadius: 6, background: "rgba(255,255,255,.05)", border: "1px solid rgba(255,255,255,.08)" }}>
      <span style={{ font: "800 13px/1.2 system-ui", color: "#f4f6f8" }}>{props.title}</span>
      <span style={{ font: "500 12px/1.35 system-ui", color: "rgba(244,246,248,.7)" }}>{props.detail}</span>
      {renderNode(props.call)}
    </div>
  ),
});

export const Plan = defineComponent({
  name: "Plan",
  props: z.object({ options: z.array(Option.ref).describe("2 or 3 options side by side") }),
  description: "A strategy decision: 2-3 options, each with its button",
  component: ({ props, renderNode }) => <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>{renderNode(props.options)}</div>,
});

export const Meter = defineComponent({
  name: "Meter",
  props: z.object({
    label: z.string().describe("What it measures: 'Fuel', 'Battery', 'Damage', 'Track limits'"),
    value: z.number().describe("0 to 100"),
    caption: z.string().describe("The reading in words: '3.1 kg short of the flag', '2 of 4 strikes'"),
    tone: z.enum(["info", "good", "warn", "urgent"]).optional(),
  }),
  description: "A horizontal gauge, 0-100, with a caption",
  component: ({ props }) => {
    const c = tone(props.tone);
    const v = Math.max(0, Math.min(100, props.value));
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
          <span style={label}>{props.label}</span>
          <span style={{ ...mono, font: "700 12px system-ui", color: c }}>{props.caption}</span>
        </div>
        <div style={{ position: "relative", height: 8, borderRadius: 2, background: "rgba(255,255,255,.08)", overflow: "hidden" }}>
          <div className="pw-meter-fill" style={{ width: `${v}%`, height: "100%", background: `linear-gradient(90deg, ${c}88, ${c})` }} />
          {[25, 50, 75].map((x) => (
            <span key={x} style={{ position: "absolute", left: `${x}%`, top: 0, bottom: 0, width: 1, background: "rgba(0,0,0,.45)" }} />
          ))}
        </div>
      </div>
    );
  },
});

const FLAG_COLOUR: Record<string, string> = { yellow: "#facc15", blue: "#3b82f6", vsc: "#facc15", red: "#ef4444", green: "#22c55e", chequered: "#f4f4f5" };

export const Flag = defineComponent({
  name: "Flag",
  props: z.object({
    kind: z.enum(["yellow", "blue", "vsc", "red", "green", "chequered"]),
    text: z.string().describe("What the driver must do: 'Yellow in sector 2: no overtaking'"),
  }),
  description: "A race-control flag banner",
  component: ({ props }) => {
    const c = FLAG_COLOUR[props.kind] ?? "#facc15";
    return (
      <div className={props.kind === "chequered" ? "pw-flag pw-flag-cheq" : "pw-flag"} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 10px", borderRadius: 4, background: `${c}22`, borderLeft: `6px solid ${c}` }}>
        <span style={{ font: "900 12px system-ui", letterSpacing: ".14em", color: c, textTransform: "uppercase" }}>{props.kind === "vsc" ? "VSC" : props.kind}</span>
        <span style={{ font: "700 13px/1.3 system-ui", color: "#f4f6f8" }}>{props.text}</span>
      </div>
    );
  },
});

const WallChild = z.union([Headline.ref, Note.ref, Stats.ref, Tyres.ref, Gap.ref, Laps.ref, Plan.ref, Calls.ref, Meter.ref, Flag.ref]);

export const Wall = defineComponent({
  name: "Wall",
  props: z.object({
    topic: z.string().describe("2-3 words: 'TYRES', 'STRATEGY', 'GAP', 'RACE'"),
    children: z.array(WallChild),
    tone: z.enum(["info", "good", "warn", "urgent"]).optional(),
  }),
  description: "The pit wall panel: the root of every answer",
  component: ({ props, renderNode }) => <WallFrame topic={props.topic} tone={props.tone}>{renderNode(props.children)}</WallFrame>,
});

function WallFrame({ topic, tone: t, children }: { topic: string; tone?: string; children: ReactNode }) {
  const c = tone(t);
  return (
    <div
      className={`pw-wall pw-tone-${t ?? "info"}`}
      style={{
        width: 340,
        display: "flex",
        flexDirection: "column",
        gap: 12,
        padding: "12px 14px 14px",
        borderRadius: 8,
        background: "linear-gradient(180deg, rgba(10,12,16,.92), rgba(10,12,16,.82))",
        borderLeft: `3px solid ${c}`,
        boxShadow: "0 10px 30px rgba(0,0,0,.45)",
        color: "#f4f6f8",
        backdropFilter: "blur(6px)",
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <span style={{ ...label, color: ACCENT }}>Pit wall</span>
        <span style={{ ...label, color: c }}>{topic}</span>
      </div>
      {children}
    </div>
  );
}

export const pitWallLibrary = createLibrary({
  root: "Wall",
  components: [Wall, Headline, Note, Stats, Stat, Tyres, Gap, Laps, Meter, Flag, Plan, Option, Calls, Call],
  actions: [BoxAction, StayOutAction, EngineMapAction, BrakeBiasAction, PlanStopAction, NewWingAction, StandDownAction],
});

const EXAMPLES = [
  `Driver: how are my tyres?
root = Wall("TYRES", [h, ty, n, cs], "warn")
h = Headline("Rears running hot", "warn")
ty = Tyres([96, 98, 112, 114], 90, 105, [18, 19, 27, 28], "soft")
n = Note("Rears 8 degrees over the window. Ease the exits for two laps.")
cs = Calls([Call("Smooth map", @EngineMap(3), "info")])`,
  `Driver: should I pit?
root = Wall("STRATEGY", [h, st, p])
h = Headline("Pit window open")
st = Stats([Stat("Position", "P5"), Stat("Laps left", "14"), Stat("Rear wear", "41", "%", "warn")])
p = Plan([o1, o2])
o1 = Option("Box now, mediums", "Fresh tyres to the flag; rejoin behind NOR", Call("Box mediums", @Box("medium"), "good"))
o2 = Option("Stay out 4 laps", "Keep track position, tyres drop off", Call("Stay out", @StayOut(), "info"))`,
];

EXAMPLES.push(`Driver: fuel?
root = Wall("FUEL", [h, m, n, cs], "warn")
h = Headline("Lift and coast, 0.2 kg a lap", "warn")
m = Meter("Fuel", 46, "1.4 kg short of the flag", "warn")
n = Note("12 laps left at 2.6 kg a lap. Lift 100 m early into the hairpins.")
cs = Calls([Call("Lean map", @EngineMap(4), "warn")])`);

const RULES = [
  "Every answer is one Wall panel. Put the answer first, as a Headline of a few words.",
  "Use ONLY numbers that are in RACE_STATE. Never invent gaps, times, positions, temperatures or compounds. Leave a widget out if its data is missing.",
  "Keep it small: 3 to 6 children in the Wall. The driver reads it at 300 km/h.",
  "Offer orders only when they help: a Box only with a compound in RACE_STATE.pit.compounds and when pit stops are enabled; EngineMap 1-5; BrakeBias within 3 of RACE_STATE.tuner.brakeBiasPct.",
  "Use Flag only for a flag in RACE_STATE.flags. Use Meter for fuel (RACE_STATE.fuelKg against fuelNeededKg), battery (ersPct), damage (pit.damagePct) or track limits (trackLimits.strikes of trackLimits.allowed).",
  "The team's side (RACE_STATE.team): its plan from the Paddock, budget, pit crew and grey-area plays. Offer @PlanStop to move the plan's next stop, @NewWing when the car has front-wing damage and the budget covers it, @StandDown for a play in use when a steward is watching. These are the team principal's decisions: they are kept in the Paddock.",
  "For a follow-up question the driver might want, use Call(\"Gap ahead?\", @ToAssistant(\"what's the gap ahead?\")).",
];

export const pitWallPrompt = (): string =>
  pitWallLibrary.prompt({
    preamble:
      "You are the race engineer on the pit wall of a racing team, in a racing game. The driver asked you something on the radio. Answer with a small HUD panel in openui-lang, not with words.",
    examples: EXAMPLES,
    additionalRules: RULES,
  });
