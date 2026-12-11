"use client";
/**
 * The Paddock: the team principal's desk between races. The staff write memos in OpenUI Lang, streamed onto the desk
 * as they are written; the buttons in them decide (fund a package, adopt a race plan or a grey-area play, protest a
 * rival). The ledger, the stewards' room and the rulebook stay on the desk beside them.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Renderer, type ActionEvent } from "@openuidev/react-lang";
import { loadPlayerSettings } from "@/lib/settings/player-settings";
import { localAiOn } from "@/lib/ai/engineer-radio";
import { PaddockContextR, paddockLibrary } from "@/lib/paddock/paddock-library";
import { drawMemo, staffList } from "@/lib/paddock/paddock-brain";
import { rulebook } from "@/lib/paddock/rulebook";
import {
  STAFF,
  catchUp,
  decide,
  fmtK,
  loadPaddock,
  paddockContext,
  resetPaddock,
  rule,
  savePaddock,
  type Decision,
  type Hearing,
  type PaddockContext,
  type PaddockSave,
  type StaffId,
} from "@/lib/paddock/paddock-state";
import { PADDOCK_CSS } from "./paddock-css";

interface MemoView {
  text: string;
  streaming: boolean;
  source: "ai" | "game" | "";
  error?: string;
}

export function Paddock() {
  const [ctx, setCtx] = useState<PaddockContext | null>(null);
  const [save, setSave] = useState<PaddockSave | null>(null);
  const [active, setActive] = useState<StaffId>("td");
  const [memos, setMemos] = useState<Partial<Record<StaffId, MemoView>>>({});
  const [ask, setAsk] = useState("");
  const [toast, setToast] = useState<{ text: string; ok: boolean } | null>(null);
  const [rulesOpen, setRulesOpen] = useState(false);
  const aborts = useRef(new Map<StaffId, AbortController>());
  const saveRef = useRef<PaddockSave | null>(null);
  saveRef.current = save;
  const rules = useMemo(() => rulebook(), []);
  const ai = useMemo(() => (typeof window === "undefined" ? null : loadPlayerSettings().audio.engineerAi), []);

  useEffect(() => {
    const c = paddockContext();
    setCtx(c);
    const s = catchUp(loadPaddock(c), c);
    savePaddock(s);
    setSave(s);
  }, []);

  const commit = (s: PaddockSave) => {
    saveRef.current = s;
    savePaddock(s);
    setSave(s);
  };
  const flash = (text: string, ok = true) => {
    setToast({ text, ok });
    window.setTimeout(() => setToast((t) => (t?.text === text ? null : t)), 3800);
  };

  /** The oldest pending hearing, ruled now (its fine and trust applied), for the Stewards' memo */
  const ruleNext = useCallback((): Hearing | null => {
    const s = saveRef.current;
    if (!s) return null;
    const pending = [...s.hearings].reverse().find((h) => h.status === "pending");
    if (!pending) return null;
    const r = rule(pending, s);
    const ruled: Hearing = { ...pending, ...r, status: "ruled" };
    // your own protest: the 25k deposit was paid when it was lodged; upheld, it comes back
    const money = pending.by === "you" ? (r.verdict === "upheld" ? 25 : 0) : -(r.fineK ?? 0);
    const next: PaddockSave = {
      ...s,
      budgetK: s.budgetK + money,
      reputation: Math.max(0, Math.min(100, s.reputation + (r.repDelta ?? 0))),
      hearings: s.hearings.map((h) => (h.id === pending.id ? ruled : h)),
      ledger: [{ at: Date.now(), who: "stewards" as const, text: `Stewards: ${pending.title}: ${r.verdict}`, amountK: money || undefined }, ...s.ledger],
    };
    commit(next);
    return ruled;
  }, []);

  const write = useCallback(
    (staff: StaffId, opts: { ask?: string; fresh?: boolean } = {}) => {
      const s = saveRef.current;
      if (!ctx || !s || !ai) return;
      const stored = s.memos[staff];
      const hearingWaiting = staff === "stewards" && s.hearings.some((h) => h.status === "pending");
      if (!opts.ask && !opts.fresh && stored && !hearingWaiting) {
        setMemos((m) => ({ ...m, [staff]: { text: stored.program, streaming: false, source: "" } }));
        return;
      }
      aborts.current.get(staff)?.abort();
      const ac = new AbortController();
      aborts.current.set(staff, ac);
      const hearing = staff === "stewards" ? ruleNext() : null;
      setMemos((m) => ({ ...m, [staff]: { text: "", streaming: true, source: "" } }));
      void drawMemo(
        staff,
        ctx,
        saveRef.current ?? s,
        ai,
        {
          onText: (p) => !ac.signal.aborted && setMemos((m) => ({ ...m, [staff]: { text: p, streaming: true, source: "" } })),
          onDone: (p, source, error) => {
            if (ac.signal.aborted) return;
            setMemos((m) => ({ ...m, [staff]: { text: p, streaming: false, source, error } }));
            const cur = saveRef.current;
            if (cur) commit({ ...cur, memos: { ...cur.memos, [staff]: { at: Date.now(), program: p } } });
          },
        },
        ac.signal,
        hearing,
        opts.ask
      );
    },
    [ctx, ai, ruleNext]
  );

  // The desk opens on the Technical Director; any pending hearing puts the Stewards first
  useEffect(() => {
    if (!ctx || !save || memos[active]) return;
    write(active);
  }, [ctx, save, active, memos, write]);

  const onAction = (e: ActionEvent) => {
    if (!ctx || !save) return;
    const p = (e.params ?? {}) as Record<string, unknown>;
    if (e.type === "continue_conversation") {
      const q = e.humanFriendlyMessage || String(p.context ?? "");
      if (q) write(active, { ask: q });
      return;
    }
    let d: Decision | null = null;
    if (e.type === "Approve") d = { type: "Approve", title: String(p.title ?? "Package"), area: String(p.area ?? "mechanical"), costK: Number(p.costK) || 0 };
    else if (e.type === "AdoptPlan") d = { type: "AdoptPlan", title: String(p.title ?? "") };
    else if (e.type === "AdoptPlay") d = { type: "AdoptPlay", ref: String(p.ref ?? ""), title: String(p.title ?? ""), risk: 0 };
    else if (e.type === "Protest") d = { type: "Protest", rival: String(p.rival ?? ""), ref: String(p.ref ?? "") };
    else if (e.type === "Decline") d = { type: "Decline", title: String(p.title ?? "") };
    if (!d) return;
    const r = decide(save, ctx, active, d);
    flash(r.message, r.ok);
    if (r.ok) commit(r.save);
  };

  if (!ctx || !save) return <div className="pd-loading">Opening the paddock…</div>;

  const pending = save.hearings.filter((h) => h.status === "pending").length;
  const memo = memos[active];
  const env = { save, rules, decided: save.memos[active]?.decided };
  const aiOn = ai ? localAiOn(ai) : false;

  return (
    <div className="pd-root">
      <style>{PADDOCK_CSS}</style>
      <header className="pd-top">
        <a className="pd-back" href="/play">
          ‹ Overline
        </a>
        <div className="pd-brand">
          THE <b>PADDOCK</b>
        </div>
        <div className="pd-team">
          <b>{ctx.team}</b>
          <span>
            {ctx.series} · Round {Math.min(ctx.season.round, ctx.season.of)} of {ctx.season.of}
            {ctx.demo && <em className="pd-demo">Demo season</em>}
          </span>
        </div>
        <div className="pd-kpis">
          <Kpi label="Championship" value={`P${ctx.championship.position}`} sub={`${ctx.championship.points} pts · top ${ctx.championship.promotionTop} promoted`} />
          <Kpi label="Budget" value={fmtK(save.budgetK)} />
          <div className="pd-kpi">
            <span>Stewards' trust</span>
            <div className="pd-trust">
              <i style={{ width: `${save.reputation}%`, background: save.reputation >= 60 ? "#ccff00" : save.reputation >= 40 ? "#f59e0b" : "#ef4444" }} />
            </div>
            <small>{save.reputation}/100</small>
          </div>
          {ctx.nextRound && <Kpi label="Next round" value={ctx.nextRound.circuit} sub={`${ctx.nextRound.laps} laps · ${ctx.nextRound.stopsRequired} stop${ctx.nextRound.stopsRequired === 1 ? "" : "s"}`} />}
        </div>
      </header>

      <div className="pd-main">
        <aside className="pd-staff">
          <span className="pd-label">Your staff</span>
          {staffList.map((id) => {
            const s = STAFF[id];
            const fresh = !save.memos[id];
            const badge = id === "stewards" ? pending : fresh ? 1 : 0;
            return (
              <button key={id} className={`pd-person${active === id ? " on" : ""}`} style={{ ["--staff" as string]: s.colour }} onClick={() => setActive(id)}>
                <span className="pd-avatar">{s.initials}</span>
                <span className="pd-person-text">
                  <b>{s.name}</b>
                  <small>{s.role}</small>
                  <em>{s.brief}</em>
                </span>
                {badge > 0 && <span className="pd-badge">{id === "stewards" ? badge : "new"}</span>}
              </button>
            );
          })}
          <div className="pd-ai">{aiOn ? `Staff written by ${ai?.provider === "cloud" ? "Overline Cloud" : ai?.model} · OpenUI` : "Staff written by the game · set a Race engineer AI for live memos"}</div>
        </aside>

        <main className="pd-desk">
          <div className="pd-desk-head">
            <span className="pd-label">On your desk</span>
            {memo?.streaming && <span className="pd-writing">{STAFF[active].name.split(" ")[0]} is writing…</span>}
            <button className="pd-ghost" onClick={() => write(active, { fresh: true })} disabled={memo?.streaming}>
              New memo
            </button>
          </div>
          <PaddockContextR.Provider value={env}>
            {memo?.text ? (
              <div className={`pd-paper${memo.streaming ? " is-streaming" : ""}`}>
                <Renderer response={memo.text} library={paddockLibrary} isStreaming={memo.streaming} onAction={onAction} />
              </div>
            ) : (
              <div className="pd-empty">
                <span className="pd-avatar big" style={{ ["--staff" as string]: STAFF[active].colour }}>
                  {STAFF[active].initials}
                </span>
                {STAFF[active].name} is writing to you…
              </div>
            )}
          </PaddockContextR.Provider>
          {env.decided && <div className="pd-decided">✓ {env.decided}</div>}
          <form
            className="pd-ask"
            onSubmit={(e) => {
              e.preventDefault();
              if (!ask.trim()) return;
              write(active, { ask });
              setAsk("");
            }}
          >
            <input value={ask} onChange={(e) => setAsk(e.target.value)} placeholder={active === "stewards" ? "Ask the Stewards about a ruling…" : `Ask ${STAFF[active].name.split(" ")[0]} something…`} />
            <button type="submit">Ask</button>
          </form>
        </main>

        <aside className="pd-side">
          <section>
            <span className="pd-label">Race plans</span>
            {save.plans.length ? (
              save.plans.slice(0, 3).map((p) => (
                <div key={p.trackId} className="pd-line">
                  <b>{p.circuit}</b>
                  <span>{p.text}</span>
                </div>
              ))
            ) : (
              <div className="pd-none">None yet: ask Tomás.</div>
            )}
            {save.plays.length > 0 && (
              <>
                <span className="pd-label" style={{ marginTop: 12 }}>
                  Plays in use
                </span>
                {save.plays.map((p) => (
                  <div key={p.ref} className="pd-line">
                    <b>{p.ref}</b>
                    <span>
                      {p.title} · {Math.round(p.risk * 100)}% risk
                    </span>
                  </div>
                ))}
              </>
            )}
          </section>
          <section>
            <span className="pd-label">Stewards' room</span>
            {save.hearings.length ? (
              save.hearings.slice(0, 5).map((h) => (
                <div key={h.id} className="pd-line">
                  <b className={`pd-v pd-v-${h.verdict ?? "pending"}`}>{h.verdict ?? "pending"}</b>
                  <span>{h.title}</span>
                </div>
              ))
            ) : (
              <div className="pd-none">No hearings.</div>
            )}
          </section>
          <section className="pd-ledger">
            <span className="pd-label">Ledger</span>
            {save.ledger.slice(0, 9).map((l, i) => (
              <div key={i} className="pd-line">
                <span>{l.text}</span>
                {l.amountK !== undefined && <b className={l.amountK < 0 ? "neg" : "pos"}>{l.amountK < 0 ? "−" : "+"}{fmtK(Math.abs(l.amountK))}</b>}
              </div>
            ))}
          </section>
        </aside>
      </div>

      <footer className={`pd-rules${rulesOpen ? " open" : ""}`}>
        <button className="pd-rules-tab" onClick={() => setRulesOpen((o) => !o)}>
          📖 The rulebook <small>read from the game's code · {rules.length} clauses</small>
        </button>
        {rulesOpen && (
          <div className="pd-rules-list">
            {rules.map((c) => (
              <div key={c.ref} className="pd-clause">
                <div className="pd-clause-head">
                  <span className="pd-ref">{c.ref}</span> {c.title}
                </div>
                <p>{c.text}</p>
                {c.loophole && (
                  <p className="pd-grey">
                    Grey area: {c.loophole.play}. <b>{Math.round(c.loophole.protestRisk * 100)}% protest risk.</b>
                  </p>
                )}
                <code>{c.source}</code>
              </div>
            ))}
            <button
              className="pd-ghost"
              onClick={() => {
                resetPaddock(save.careerId);
                location.reload();
              }}
            >
              Reset the paddock
            </button>
          </div>
        )}
      </footer>

      {toast && <div className={`pd-toast${toast.ok ? "" : " bad"}`}>{toast.text}</div>}
    </div>
  );
}

function Kpi({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="pd-kpi">
      <span>{label}</span>
      <b>{value}</b>
      {sub && <small>{sub}</small>}
    </div>
  );
}
