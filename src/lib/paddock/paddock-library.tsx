"use client";
/**
 * The Paddock's memos in OpenUI Lang: what the staff write to the team principal, and the buttons that decide.
 *
 * A clause is cited by its reference only (`Clause("TL-2")`): the component prints the rule from the rulebook read
 * out of the game's code, so a memo can't misquote it. A play's protest risk and a package's level come from the
 * rulebook and the save too, not from the model.
 */
import { createContext, useContext, type CSSProperties, type ReactNode } from "react";
import { action, createLibrary, defineAction, defineComponent, useIsStreaming, useTriggerAction, type ActionPlan } from "@openuidev/react-lang";
import { z } from "zod/v4";
import type { Clause as ClauseT } from "./rulebook";
import { STAFF, fmtK, type PaddockSave, type StaffId } from "./paddock-state";
import { partById } from "./tech/parts";
import type { TechSummary } from "./tech/summary";

export interface PaddockEnv {
  save: PaddockSave;
  rules: ClauseT[];
  decided?: string;
  /** The technical world's facts (the Factory, the grid, the stewards' room), when a world is open */
  tech?: TechSummary;
}
export const PaddockContextR = createContext<PaddockEnv | null>(null);
const useEnv = () => useContext(PaddockContextR);

// The game's own tokens (app/globals.css), so the memos look like the rest of Overline
const LABEL: CSSProperties = { font: '700 11px/1 "LC Chakra Ext", var(--font-chakra), system-ui', letterSpacing: ".14em", textTransform: "uppercase", color: "var(--color-lc-slate)" };
const TONES: Record<string, string> = { info: "var(--color-lc-info)", good: "var(--color-lc-volt)", warn: "var(--color-lc-caution)", bad: "var(--color-lc-loss)" };
const RED = "var(--color-lc-loss)";
const AMBER = "var(--color-lc-caution)";
const VOLT = "var(--color-lc-volt)";

// ── Actions ──

export const ApproveAction = defineAction({
  name: "Approve",
  description: "Fund a development package: its title, area (aero, mechanical, power or reliability) and cost in thousands of euros",
  params: z.object({ title: z.string(), area: z.enum(["aero", "mechanical", "power", "reliability"]), costK: z.number() }),
});
export const AdoptPlanAction = defineAction({
  name: "AdoptPlan",
  description: "Adopt this race plan for the next round (one line: stints and stops)",
  params: z.object({ title: z.string() }),
});
export const AdoptPlayAction = defineAction({
  name: "AdoptPlay",
  description: "Adopt a grey-area play under a clause of the rulebook (its ref, e.g. TL-2)",
  params: z.object({ ref: z.string(), title: z.string() }),
});
export const ProtestAction = defineAction({
  name: "Protest",
  description: "Lodge a protest against a rival (their code) under a clause (its ref). Costs a 25k deposit.",
  params: z.object({ rival: z.string(), ref: z.string() }),
});
export const CommissionAction = defineAction({
  name: "Commission",
  description: "Commission a part from the Factory's catalogue (its id, e.g. rw-low-drag): the factory builds it over race weekends",
  params: z.object({ partId: z.string() }),
});
export const ProtestPartAction = defineAction({
  name: "ProtestPart",
  description: "Protest a rival constructor's part (the team's id and the part's id) before the Stewards. Costs a 25k deposit.",
  params: z.object({ team: z.string(), partId: z.string() }),
});
export const DeclineAction = defineAction({
  name: "Decline",
  description: "Decline the proposal",
  params: z.object({ title: z.string() }),
});

// ── Components ──

export const PCall = defineComponent({
  name: "PCall",
  props: z.object({
    label: z.string().describe("2-4 words: 'Approve package', 'Adopt plan', 'Protest ROU'"),
    action: action().describe("@Approve(...), @Commission(...), @AdoptPlan(...), @AdoptPlay(...), @Protest(...), @ProtestPart(...), @Decline(...) or @ToAssistant(\"a follow-up question to this staff member\")"),
    tone: z.enum(["info", "good", "warn", "bad"]).optional(),
  }),
  description: "A decision button",
  component: ({ props }) => {
    const trigger = useTriggerAction();
    const streaming = useIsStreaming();
    const env = useEnv();
    const c = TONES[props.tone ?? "good"];
    // a protest already lodged against this rival can't be lodged twice
    const plan = props.action as unknown as { steps?: { type?: string; params?: Record<string, unknown> }[] } | undefined;
    const step = plan?.steps?.[0];
    const dup = step?.params && "rival" in step.params && env?.save.hearings.some((h) => h.status === "pending" && h.against === step.params!.rival);
    return (
      <button
        type="button"
        className="pd-call"
        disabled={streaming || !!dup}
        onClick={() => trigger(props.label, undefined, props.action as unknown as ActionPlan)}
        style={{ border: `1px solid ${c}`, color: props.tone === "good" || !props.tone ? "var(--color-lc-void)" : c, background: props.tone === "good" || !props.tone ? c : "transparent" }}
      >
        {props.label}
      </button>
    );
  },
});

export const Para = defineComponent({
  name: "Para",
  props: z.object({ text: z.string().describe("One short paragraph in the staff member's voice") }),
  description: "A paragraph of the memo",
  component: ({ props }) => <p className="pd-para">{props.text}</p>,
});

export const Fig = defineComponent({
  name: "Fig",
  props: z.object({ label: z.string(), value: z.string(), tone: z.enum(["info", "good", "warn", "bad"]).optional() }),
  description: "One figure",
  component: ({ props }) => (
    <div className="pd-fig">
      <span style={LABEL}>{props.label}</span>
      <b style={{ color: props.tone ? TONES[props.tone] : undefined }}>{props.value}</b>
    </div>
  ),
});

export const Figures = defineComponent({
  name: "Figures",
  props: z.object({ items: z.array(Fig.ref).describe("2 to 4") }),
  description: "A row of key figures",
  component: ({ props, renderNode }) => <div className="pd-figs">{renderNode(props.items)}</div>,
});

const AREA_ICON: Record<string, string> = { aero: "🜁", mechanical: "⚙", power: "⚡", reliability: "⛨" };

export const Package = defineComponent({
  name: "Package",
  props: z.object({
    title: z.string(),
    area: z.enum(["aero", "mechanical", "power", "reliability"]),
    costK: z.number().describe("Cost in thousands of euros"),
    gain: z.string().describe("The expected gain, hedged: '≈0.15 s a lap in slow corners'"),
    detail: z.string().describe("One line: what gets built"),
    call: PCall.ref,
  }),
  description: "A development package to fund",
  component: ({ props, renderNode }) => {
    const env = useEnv();
    const level = env?.save.dev[props.area] ?? 0;
    const funded = env?.save.ledger.some((l) => l.text === `Approved: ${props.title}`);
    const short = env && !funded ? props.costK > env.save.budgetK : false;
    return (
      <div className={`pd-card${short ? " pd-short" : ""}`}>
        <div className="pd-card-top">
          <span className="pd-area">
            {AREA_ICON[props.area]} {props.area}
          </span>
          <span className="pd-cost">{fmtK(props.costK)}</span>
        </div>
        <b className="pd-card-title">{props.title}</b>
        <span className="pd-gain">{props.gain}</span>
        <span className="pd-detail">{props.detail}</span>
        <div className="pd-levels" title={`Development level ${level} of 5`}>
          {[1, 2, 3, 4, 5].map((i) => (
            <span key={i} className={i <= level ? "on" : i === level + 1 ? "next" : ""} />
          ))}
        </div>
        {funded ? <span className="pd-ok">✓ Funded</span> : short ? <span className="pd-warn">Over budget</span> : renderNode(props.call)}
      </div>
    );
  },
});

export const Part = defineComponent({
  name: "Part",
  props: z.object({
    partId: z.string().describe("A part's id from TECH.candidates"),
    gain: z.string().describe("The simulation department's prediction, hedged: '≈0.21 s ± 0.06 a lap'"),
    why: z.string().describe("One line: why this part now"),
    call: PCall.ref,
  }),
  description: "A part from the Factory's catalogue: its name, cost and legality come from the game",
  component: ({ props, renderNode }) => {
    const env = useEnv();
    const part = partById(props.partId);
    if (!part) return null;
    const cand = env?.tech?.candidates.find((c) => c.partId === part.id);
    const building = env?.tech?.projects.some((p) => p.name === part.name) || env?.tech?.shelf.includes(part.name) || env?.tech?.onCar.some((p) => p.name === part.name);
    const short = env ? part.costK > env.save.budgetK : false;
    const grey = cand?.status === "grey";
    return (
      <div className={`pd-card${short && !building ? " pd-short" : ""}`} style={grey ? { borderColor: AMBER } : undefined}>
        <div className="pd-card-top">
          <span className="pd-area">{part.department}</span>
          <span className="pd-cost">{fmtK(part.costK)}</span>
        </div>
        <b className="pd-card-title">{part.name}</b>
        <span className="pd-gain">{props.gain}</span>
        <span className="pd-detail">{props.why}</span>
        {grey && part.concept && (
          <span className="pd-detail" style={{ color: AMBER }}>
            Grey area under {part.concept.clauseId}: passes the test, not the intent
          </span>
        )}
        {building ? <span className="pd-ok">✓ In the factory</span> : short ? <span className="pd-warn">Over budget</span> : renderNode(props.call)}
      </div>
    );
  },
});

export const Plan = defineComponent({
  name: "Plan",
  props: z.object({
    title: z.string().describe("The plan in one line: 'One stop, soft → medium, box lap 6'"),
    stints: z.array(z.string()).describe("Each stint: 'Soft · laps 1-6'"),
    detail: z.string(),
    call: PCall.ref,
  }),
  description: "A race plan for the next round",
  component: ({ props, renderNode }) => {
    const adopted = useEnv()?.save.plans.some((p) => p.text === props.title);
    return (
    <div className="pd-card">
      <b className="pd-card-title">{props.title}</b>
      <div className="pd-stints">
        {(props.stints ?? []).map((s, i) => {
          const c = /soft/i.test(s) ? "#ef4444" : /medium/i.test(s) ? "#facc15" : /hard/i.test(s) ? "#f4f4f5" : /inter/i.test(s) ? "#22c55e" : /wet/i.test(s) ? "#3b82f6" : "#7dd3fc";
          return (
            <span key={i} style={{ borderTopColor: c }}>
              {s}
            </span>
          );
        })}
      </div>
      <span className="pd-detail">{props.detail}</span>
      {adopted ? <span className="pd-ok">✓ Adopted for the next round</span> : renderNode(props.call)}
    </div>
    );
  },
});

export const Clause = defineComponent({
  name: "Clause",
  props: z.object({ ref: z.string().describe("A clause ref from RULEBOOK, e.g. TL-2") }),
  description: "Cites a clause of the rulebook: the game prints its real text and its source file",
  component: ({ props }) => {
    const c = useEnv()?.rules.find((r) => r.ref === props.ref);
    if (!c) return null;
    return (
      <div className="pd-clause">
        <div className="pd-clause-head">
          <span className="pd-ref">{c.ref}</span> {c.title}
        </div>
        <p>{c.text}</p>
        <code>{c.source}</code>
      </div>
    );
  },
});

export const Play = defineComponent({
  name: "Play",
  props: z.object({ ref: z.string(), title: z.string().describe("The play in a few words"), edge: z.string().describe("What it's worth"), call: PCall.ref }),
  description: "A grey-area play under a clause, with its protest risk (from the rulebook)",
  component: ({ props, renderNode }) => {
    const env = useEnv();
    const c = env?.rules.find((r) => r.ref === props.ref);
    const risk = Math.round((c?.loophole?.protestRisk ?? 0.3) * 100);
    const adopted = env?.save.plays.some((p) => p.ref === props.ref);
    return (
      <div className="pd-card pd-play">
        <div className="pd-card-top">
          <span className="pd-ref">{props.ref}</span>
          <span className="pd-risk" style={{ color: risk >= 30 ? RED : risk >= 15 ? AMBER : VOLT }}>
            {risk}% protest risk
          </span>
        </div>
        <b className="pd-card-title">{props.title}</b>
        <span className="pd-gain">{props.edge}</span>
        <div className="pd-riskbar">
          <span style={{ width: `${risk}%`, background: risk >= 30 ? RED : risk >= 15 ? AMBER : VOLT }} />
        </div>
        {adopted ? <span className="pd-ok">✓ Adopted</span> : renderNode(props.call)}
      </div>
    );
  },
});

export const Choices = defineComponent({
  name: "Choices",
  props: z.object({ items: z.array(z.union([Package.ref, Part.ref, Plan.ref, Play.ref])).describe("2 or 3 options side by side") }),
  description: "Options side by side",
  component: ({ props, renderNode }) => <div className="pd-choices">{renderNode(props.items)}</div>,
});

export const Hearing = defineComponent({
  name: "Hearing",
  props: z.object({
    title: z.string(),
    finding: z.string().describe("What the stewards found, in their formal voice"),
    verdict: z.enum(["upheld", "dismissed", "warning"]),
    penalty: z.string().describe("The sanction or 'No further action'"),
  }),
  description: "A stewards' decision document",
  component: ({ props }) => {
    const c = props.verdict === "upheld" ? RED : props.verdict === "warning" ? AMBER : VOLT;
    return (
      <div className="pd-hearing">
        <span style={{ ...LABEL, display: "block", marginBottom: 8 }}>Decision of the Stewards</span>
        <b className="pd-card-title">{props.title}</b>
        <p>{props.finding}</p>
        <div className="pd-hearing-foot">
          <span className="pd-stamp" style={{ color: c, borderColor: c }}>
            {props.verdict}
          </span>
          <span>{props.penalty}</span>
        </div>
      </div>
    );
  },
});

export const Calls = defineComponent({
  name: "Calls",
  props: z.object({ calls: z.array(PCall.ref) }),
  description: "A row of buttons",
  component: ({ props, renderNode }) => <div className="pd-calls">{renderNode(props.calls)}</div>,
});

const MemoChild = z.union([Para.ref, Figures.ref, Choices.ref, Package.ref, Part.ref, Plan.ref, Play.ref, Clause.ref, Hearing.ref, Calls.ref]);

export const Memo = defineComponent({
  name: "Memo",
  props: z.object({
    from: z.enum(["td", "strategist", "loophole", "stewards"]),
    subject: z.string(),
    children: z.array(MemoChild),
  }),
  description: "A memo to the team principal: the root of every answer",
  component: ({ props, renderNode }) => <MemoFrame from={props.from} subject={props.subject}>{renderNode(props.children)}</MemoFrame>,
});

function MemoFrame({ from, subject, children }: { from: StaffId; subject: string; children: ReactNode }) {
  const s = STAFF[from] ?? STAFF.td;
  return (
    <article className="pd-memo" style={{ ["--staff" as string]: s.colour }}>
      <header>
        <span className="pd-avatar">{s.initials}</span>
        <div>
          <span style={LABEL}>
            Memo · {s.role}
          </span>
          <h3>{subject}</h3>
        </div>
      </header>
      <div className="pd-memo-body">{children}</div>
      <footer>
        <span className="pd-sign">{s.name}</span>
        <span style={LABEL}>{s.role}</span>
      </footer>
    </article>
  );
}

export const paddockLibrary = createLibrary({
  root: "Memo",
  components: [Memo, Para, Figures, Fig, Choices, Package, Part, Plan, Play, Clause, Hearing, Calls, PCall],
  actions: [ApproveAction, CommissionAction, AdoptPlanAction, AdoptPlayAction, ProtestAction, ProtestPartAction, DeclineAction],
});
