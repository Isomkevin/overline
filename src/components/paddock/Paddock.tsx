"use client";
/**
 * The Paddock: the team principal's desk between races, in the same shell and UI kit as the career screen.
 *
 * Everything the game knows for certain (standing, budget, the stewards' trust, race plans, hearings, the ledger,
 * the rulebook) is drawn by the game itself, deterministically. One window is left for the staff: their memo,
 * written in OpenUI Lang and streamed into it as they write. The buttons in a memo decide (fund a package, adopt a
 * race plan or a grey-area play, protest a rival) through the same rules as everything else here.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button, Card, Disclosure, Meter, Sheet, TextField, ToastRegion, Well, cx, useToasts } from "@/components/ui";
import { Icon } from "@/components/ui/icons";
import { chosenKit, onKitsChange } from "@/lib/mods/team-kit";
import { TeamKitCard } from "./TeamKitCard";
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
import { devEffectLine } from "@/lib/paddock/paddock-race";
import { TechPanel, type TechActions } from "./TechPanel";
import { GarageView } from "./GarageView";
import type { GarageData } from "@/lib/render/garage-scene";
import { TECH_KEY, demoRound, loadDemoTech, loadTech, resetTech, saveTech, type SavedWorld } from "@/lib/paddock/tech/store";
import { commission, defend, fitPart, hireStaff, practiceStop, protest, STAFF_HIRE_K, unfitPart, type ActionResult } from "@/lib/paddock/tech/world";
import { PitCrewCard } from "./PitCrewCard";
import { raceStops, type LoggedStop } from "@/lib/paddock/pit-log";
import { crewOf, DRILL_MAX, DRILL_RUNS_PER_ROUND } from "@/lib/paddock/tech/constructors";
import type { ServicePlan } from "@/lib/sim/pit/pit-crew";
import { techSummary } from "@/lib/paddock/tech/summary";
import { teamSpec } from "@/lib/paddock/tech/constructors";
import { combineSpecs } from "@/lib/sim/performance-spec";
import { partById } from "@/lib/paddock/tech/parts";
import { SimTestHost, type SimTest } from "@/lib/paddock/tech/sim-test-host";
import { getTrackInfo } from "@/lib/track-registry";
import { carById, isCarId } from "@/lib/cars/car-registry";
import { withBasePath } from "@/lib/base-path";

/**
 * One bank account: the Paddock's ledger. What the technical world earned or spent since the two last agreed (its
 * sponsors, the Federation's prize fund, fines, deposits back) is booked in the ledger, and the world's copy of the
 * budget is set to the ledger's
 */
function reconcile(w: SavedWorld, s: PaddockSave, label: string): { world: SavedWorld; save: PaddockSave } {
  const me = w.teams.find((t) => t.player)!;
  const delta = Math.round(me.budgetK - (me.syncedK ?? me.budgetK));
  const budgetK = s.budgetK + delta;
  const save: PaddockSave = delta ? { ...s, budgetK, ledger: [{ at: Date.now(), who: "you", text: label, amountK: delta }, ...s.ledger] } : s;
  const world: SavedWorld = { ...w, teams: w.teams.map((t) => (t.player ? { ...t, budgetK, syncedK: budgetK } : t)) };
  return { world, save };
}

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
  /** The interface opened over the live garage (from one of the engineers there) */
  const [consoleOpen, setConsoleOpen] = useState(false);
  const [memos, setMemos] = useState<Partial<Record<StaffId, MemoView>>>({});
  const [ask, setAsk] = useState("");
  const toasts = useToasts(3800);
  const aborts = useRef(new Map<StaffId, AbortController>());
  const saveRef = useRef<PaddockSave | null>(null);
  saveRef.current = save;
  const rules = useMemo(() => rulebook(), []);
  const ai = useMemo(() => (typeof window === "undefined" ? null : loadPlayerSettings().audio.engineerAi), []);
  const [world, setWorld] = useState<SavedWorld | null>(null);
  const worldRef = useRef<SavedWorld | null>(null);
  worldRef.current = world;
  const [tests, setTests] = useState<Record<string, SimTest>>({});
  const simHost = useMemo(() => (typeof window !== "undefined" && SimTestHost.available() ? new SimTestHost() : null), []);
  useEffect(() => () => simHost?.stop(), [simHost]);

  /** The season as the game has it now, and the rounds raced since: prize money, hearings, protests */
  const sync = useCallback(() => {
    const c = paddockContext();
    setCtx(c);
    let s = catchUp(loadPaddock(c), c);
    // The technical world: the career's, or the demo's when no career is under way
    const w0 = c.grid ? loadTech(c.grid) : loadDemoTech(c.team);
    const r = reconcile(w0, s, "The Federation: sponsors, prize fund, fines and deposits");
    s = r.save;
    saveTech(c.grid?.careerId ?? "demo", r.world);
    worldRef.current = r.world;
    setWorld(r.world);
    savePaddock(s);
    saveRef.current = s;
    setSave(s);
  }, []);
  useEffect(() => sync(), [sync]);
  // In sync with the game: a round finished in another tab (the career's save, or the round's log, changes), or the
  // player coming back to this one
  useEffect(() => {
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === "overline.paddock" || e.key === TECH_KEY || /career/i.test(e.key)) sync();
    };
    const onFocus = () => document.visibilityState === "visible" && sync();
    window.addEventListener("storage", onStorage);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      window.removeEventListener("storage", onStorage);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [sync]);

  const commit = (s: PaddockSave) => {
    saveRef.current = s;
    savePaddock(s);
    setSave(s);
  };
  const flash = (text: string, ok = true) => toasts.show(text, { tone: ok ? "good" : "bad" });

  /** A decision in the technical world, paid from (or into) the one ledger */
  const act = (f: (w: SavedWorld) => ActionResult, label: string) => {
    const w = worldRef.current;
    const s = saveRef.current;
    if (!w || !s || !ctx) return;
    // The world spends what the ledger has
    const synced: SavedWorld = { ...w, teams: w.teams.map((t) => (t.player ? { ...t, budgetK: s.budgetK, syncedK: s.budgetK } : t)) };
    const res = f(synced);
    flash(res.message, res.ok);
    if (!res.ok) return;
    const r = reconcile({ ...(res.world as SavedWorld), gridKey: w.gridKey, roundsRecorded: w.roundsRecorded }, s, `${label}: ${res.message}`);
    saveTech(ctx.grid?.careerId ?? "demo", r.world);
    worldRef.current = r.world;
    setWorld(r.world);
    commit(r.save);
  };
  const techActions: TechActions = {
    commission: (id) => act((w) => commission(w, id), "Factory"),
    fit: (id) => act((w) => fitPart(w, id), "Factory"),
    unfit: (id) => act((w) => unfitPart(w, id), "Factory"),
    hire: (d) => act((w) => hireStaff(w, d), "Staff"),
    protest: (team, part) => act((w) => protest(w, team, part), "Stewards"),
    defend: (id, choice) => act((w) => defend(w, id, choice), "Stewards"),
    backgroundRound: ctx?.demo ? () => act((w) => ({ world: demoRound(w as SavedWorld), ok: true, message: `Round ${w.round + 1} raced in the background` }), "Demo") : undefined,
    simTest: simHost
      ? (partId) => {
          const w = worldRef.current;
          const part = partById(partId);
          if (!w || !part || !ctx) return;
          const me = w.teams.find((t) => t.player)!;
          const before = combineSpecs(teamSpec(me), {});
          const after = teamSpec({ ...me, fitted: [...me.fitted.filter((id) => partById(id)?.slot !== part.slot), part.id] });
          // The next round's circuit when it has data, else a generated one every copy ships
          const fallback = { trackId: "gen_04zkdax", trackUrl: new URL(withBasePath("/tracks/gen_04zkdax/track_data.json"), window.location.href).href };
          const id = ctx.nextRound?.trackId ?? fallback.trackId;
          let url = fallback.trackUrl;
          try {
            const info = getTrackInfo(id);
            if (info.dataUrl) url = new URL(withBasePath(info.dataUrl), window.location.href).href;
          } catch {}
          // The career's car, where its physics can take a spec
          let vehicle = "f12026-car";
          try {
            if (!ctx.demo && isCarId(ctx.car)) vehicle = carById(ctx.car).physics;
          } catch {}
          setTests((t) => ({ ...t, [partId]: { state: "running", deltaS: null, trapKmh: null } }));
          simHost.run({ trackId: url === fallback.trackUrl ? fallback.trackId : id, trackUrl: url, fallback, vehicle, before, after }, (r) => setTests((t) => ({ ...t, [partId]: r })));
        }
      : null,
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
        opts.ask,
        worldRef.current ? techSummary(worldRef.current) : undefined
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
    else if (e.type === "Commission") return techActions.commission(String(p.partId ?? ""));
    else if (e.type === "ProtestPart") return techActions.protest(String(p.team ?? ""), String(p.partId ?? ""));
    if (!d) return;
    const r = decide(save, ctx, active, d);
    flash(r.message, r.ok);
    if (r.ok) commit(r.save);
  };

  // Esc goes back to the game, like every other menu screen
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !(e.target instanceof HTMLInputElement)) window.location.assign("/play");
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);

  // The garage's data: the team's colour and the championship from the technical world, the parts on the car, the
  // Paddock's people (render/garage-scene.ts)
  // The pit crew: the race's own numbers, its practice in the garage, its stops in the career's races
  const [practice, setPractice] = useState<{ plan: ServicePlan; n: number } | null>(null);
  const [practising, setPractising] = useState(false);
  const [stops, setStops] = useState<LoggedStop[]>([]);
  useEffect(() => setStops(raceStops(ctx?.grid?.careerId ?? null)), [ctx?.grid?.careerId]);
  const runPractice = () => {
    let plan: ServicePlan | undefined;
    act((w) => {
      const r = practiceStop(w, String(Date.now()));
      plan = r.plan;
      return r;
    }, "Pit crew");
    if (plan) {
      setPractising(true);
      setPractice((p) => ({ plan: plan!, n: (p?.n ?? 0) + 1 }));
    }
  };

  const [kitTick, setKitTick] = useState(0);
  useEffect(() => onKitsChange(() => setKitTick((n) => n + 1)), []);
  const garageData = useMemo<GarageData | null>(() => {
    if (!ctx || !save || !world) return null;
    const me = world.teams.find((t) => t.player);
    return {
      colour: me?.colour ?? "#ccff00",
      kit: chosenKit(me?.colour ?? "#ccff00"),
      number: "01",
      teamName: ctx.team,
      standings: [...world.teams]
        .sort((a, b) => b.points - a.points)
        .map((t) => ({ name: t.player ? ctx.team : t.name, points: t.points, colour: t.colour, player: t.player })),
      budgetK: save.budgetK,
      parts: (me?.fitted ?? []).map((id) => partById(id)?.name ?? id),
      nextRound: ctx.nextRound?.circuit,
      staff: (["td", "strategist", "loophole"] as StaffId[]).map((id) => ({ id, name: STAFF[id].name, role: STAFF[id].role })),
      crew: me
        ? {
            level: me.staff.pitcrew,
            drill: (me.drill ?? 0) / DRILL_MAX,
            practice: me.practiceLog ?? [],
            race: stops,
          }
        : undefined,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- kitTick: a kit chosen or changed
  }, [ctx, save, world, stops, kitTick]);

  if (!ctx || !save)
    return (
      <div className="lc-menu-screen fixed inset-0 grid place-items-center bg-lc-void text-lc-volt">
        <span className="lc-h3 pd-writing">Opening the paddock…</span>
      </div>
    );

  const pending = save.hearings.filter((h) => h.status === "pending").length;
  const memo = memos[active];
  const env = { save, rules, decided: save.memos[active]?.decided, tech: world ? techSummary(world) : undefined };
  const aiOn = ai ? localAiOn(ai) : false;
  const staff = STAFF[active];
  const trustTone = save.reputation >= 60 ? "good" : save.reputation >= 40 ? "warn" : "bad";

  // the Paddock's interface: the staff, the memo window the staff write into, the car and the race weekend. It shows
  // here on the page, or over the live garage when opened from the garage (a click on one of the engineers)
  const iface = (
        <div className="grid min-h-0 flex-1 gap-5 lg:grid-cols-[260px_minmax(0,1fr)_300px]">
          <Card title="Your staff" bodyClassName="gap-2">
            {staffList.map((id) => {
              const s = STAFF[id];
              const fresh = !save.memos[id];
              const badge = id === "stewards" ? pending : fresh ? 1 : 0;
              const on = active === id;
              return (
                <button
                  key={id}
                  onClick={() => setActive(id)}
                  style={{ ["--staff" as string]: s.colour }}
                  className={cx(
                    "group relative flex w-full items-center gap-3 rounded-lc-row border p-3 text-left transition-colors",
                    on ? "border-[var(--staff)] bg-lc-titanium" : "border-lc-line bg-lc-well hover:border-lc-keyline",
                  )}
                >
                  <span className="grid size-10 shrink-0 place-items-center rounded-full bg-[var(--staff)] font-[family-name:var(--font-chakra)] text-[15px] font-bold text-lc-void">{s.initials}</span>
                  <span className="flex min-w-0 flex-col">
                    <span className="lc-h3 truncate text-[15px]">{s.name}</span>
                    <span className="truncate text-[12px] font-semibold text-[var(--staff)]">{s.role}</span>
                  </span>
                  {badge > 0 && (
                    <Badge tone={id === "stewards" ? "bad" : "player"} size="sm" className="ms-auto">
                      {id === "stewards" ? badge : "new"}
                    </Badge>
                  )}
                </button>
              );
            })}
            <p className="lc-hint m-0 mt-2">{aiOn ? `Memos written live by ${ai?.provider === "cloud" ? "Overline Cloud" : ai?.model}, drawn in OpenUI.` : "Memos written by the game. Set a race engineer AI in Settings for live memos."}</p>
          </Card>

          {/* The one window the staff write into */}
          <Sheet className="pd-window-in flex min-w-0 flex-col gap-4 !p-0" style={{ ["--staff" as string]: staff.colour }}>
            <div className="flex items-center gap-3 border-b border-lc-line px-5 py-3">
              <span className="size-2.5 rounded-full bg-[var(--staff)]" />
              <span className="lc-h3 min-w-0 truncate">
                Memo · {staff.name} <span className="text-lc-slate">· {staff.role}</span>
              </span>
              <span className="ms-auto flex items-center gap-2">
                {memo?.streaming ? (
                  <Badge tone={{ color: "cyan" }} size="sm" dot="live" className="pd-writing">
                    Writing
                  </Badge>
                ) : memo?.text ? (
                  <Badge tone="neutral" size="sm" variant="outline">
                    OpenUI · {memo.source === "ai" ? "live" : memo.source === "game" ? "game" : "saved"}
                  </Badge>
                ) : null}
                <Button size="sm" variant="secondary" onClick={() => write(active, { fresh: true })} disabledReason={memo?.streaming ? "Still writing" : undefined}>
                  New memo
                </Button>
              </span>
            </div>
            <div className={cx("min-h-[420px] flex-1 px-5", memo?.streaming && "pd-scan")}>
              <PaddockContextR.Provider value={env}>
                {memo?.text ? (
                  <Renderer response={memo.text} library={paddockLibrary} isStreaming={memo.streaming} onAction={onAction} />
                ) : (
                  <div className="flex h-full min-h-[360px] flex-col items-center justify-center gap-3 text-lc-slate">
                    <span className="grid size-16 place-items-center rounded-full bg-[var(--staff)] font-[family-name:var(--font-chakra)] text-[22px] font-bold text-lc-void">{staff.initials}</span>
                    <span className="pd-writing">{staff.name} is writing to you…</span>
                  </div>
                )}
              </PaddockContextR.Provider>
            </div>
            {env.decided && <div className="px-5 text-[14px] font-semibold text-lc-gain">✓ {env.decided}</div>}
            <form
              className="flex items-end gap-2 border-t border-lc-line px-5 py-4"
              onSubmit={(e) => {
                e.preventDefault();
                if (!ask.trim()) return;
                write(active, { ask });
                setAsk("");
              }}
            >
              <div className="min-w-0 flex-1">
                <TextField label={`Ask ${active === "stewards" ? "the Stewards" : staff.name.split(" ")[0]}`} hideLabel value={ask} onChange={setAsk} placeholder={active === "stewards" ? "Ask the Stewards about a ruling…" : `Ask ${staff.name.split(" ")[0]} something…`} />
              </div>
              <Button type="submit" variant="primary">
                Ask
              </Button>
            </form>
          </Sheet>

          <div className="flex min-w-0 flex-col gap-3">
            <Card title="On the car" description="Development levels; the Factory's parts are below">
              <div className="grid grid-cols-2 gap-2">
                {(["aero", "mechanical", "power", "reliability"] as const).map((k) => (
                  <Well key={k} className="flex min-w-0 items-center justify-between gap-2 px-3 py-2">
                    <span className="truncate text-[12px] font-semibold capitalize text-lc-fog">{k}</span>
                    <span className="lc-h3 m-0 shrink-0">L{save.dev[k]}</span>
                  </Well>
                ))}
              </div>
              <p className="lc-hint m-0 mt-2">{devEffectLine(save.dev)}</p>
            </Card>
            <Card title="Race weekend" description={save.engineerMode ? "Engineer mode: the AI driver races the car, you run the pit wall" : "You drive the car yourself"}>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant={save.engineerMode ? "secondary" : "primary"} onClick={() => commit({ ...save, engineerMode: false })}>
                  I drive
                </Button>
                <Button size="sm" variant={save.engineerMode ? "primary" : "secondary"} onClick={() => commit({ ...save, engineerMode: true })}>
                  Engineer mode
                </Button>
              </div>
              <p className="lc-hint m-0 mt-2">In engineer mode the driver has the car from the lights: watch from any camera, call the stops from the pit wall, and press the autopilot key to take the wheel.</p>
            </Card>
            <Card title="Race plans">
              {save.plans.length ? (
                save.plans.slice(0, 3).map((p) => <Line key={p.trackId} left={p.circuit} right={p.text} />)
              ) : (
                <p className="lc-hint m-0">None yet: ask Tomás.</p>
              )}
              {save.plays.length > 0 && (
                <Well className="mt-2 flex flex-col gap-1 p-2.5">
                  <span className="pd-label">Plays in use · watched on track</span>
                  {save.plays.map((p) => (
                    <Line key={p.ref} left={p.ref} right={`${p.title} · ${Math.round(p.risk * 100)}% risk`} />
                  ))}
                </Well>
              )}
            </Card>
            <Card title="Stewards' room">
              {save.hearings.length ? (
                save.hearings.slice(0, 5).map((h) => (
                  <div key={h.id} className="flex items-start gap-2 py-1">
                    <Badge size="sm" tone={h.verdict === "upheld" ? "bad" : h.verdict === "warning" ? "warn" : h.verdict ? "good" : "neutral"}>
                      {h.verdict ?? "pending"}
                    </Badge>
                    <span className="text-[13px] leading-snug text-lc-fog">{h.title}</span>
                  </div>
                ))
              ) : (
                <p className="lc-hint m-0">No hearings.</p>
              )}
            </Card>
            <Card title="Ledger">
              {save.ledger.slice(0, 8).map((l, i) => (
                <div key={i} className="flex justify-between gap-3 border-b border-lc-line py-1.5 text-[13px] last:border-0">
                  <span className="text-lc-fog">{l.text}</span>
                  {l.amountK !== undefined && (
                    <span className={cx("lc-mono shrink-0", l.amountK < 0 ? "text-lc-loss-ink" : "text-lc-gain")}>
                      {l.amountK < 0 ? "−" : "+"}
                      {fmtK(Math.abs(l.amountK))}
                    </span>
                  )}
                </div>
              ))}
            </Card>
          </div>
        </div>
  );

  return (
    <div className="lc-menu-screen lc-ui-zoom fixed inset-0 flex flex-col overflow-y-auto [scrollbar-gutter:stable_both-edges] bg-lc-void pt-[max(1.5rem,env(safe-area-inset-top))] pr-[max(1.25rem,env(safe-area-inset-right))] pb-[max(1rem,env(safe-area-inset-bottom))] pl-[max(1.25rem,env(safe-area-inset-left))] text-lc-chalk sm:pr-[max(2.5rem,env(safe-area-inset-right))] sm:pl-[max(2.5rem,env(safe-area-inset-left))]">
      <style>{PADDOCK_CSS}</style>
      <div className="mx-auto flex w-full max-w-[1280px] flex-1 flex-col gap-5">
        <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border-b border-lc-line pb-4">
          <div className="flex min-w-0 items-center gap-3">
            <Button size="sm" variant="ghost" icon={<Icon name="back" />} href="/play">
              Overline
            </Button>
            <h1 className="lc-h1 m-0">The Paddock</h1>
            {ctx.demo && (
              <Badge tone="warn" size="md">
                Demo season
              </Badge>
            )}
          </div>
          <div className="flex min-w-0 flex-col items-end gap-1 text-right">
            <span className="lc-h3">{ctx.team}</span>
            <span className="lc-hint">
              {ctx.series} · Round {Math.min(ctx.season.round, ctx.season.of)} of {ctx.season.of}
            </span>
          </div>
        </header>

        {garageData && (
          <GarageView
            data={garageData}
            onPerson={(id) => {
              setActive(id as StaffId);
              setConsoleOpen(true);
            }}
            practice={practice}
            onPracticeDone={() => setPractising(false)}
            consoleOpen={consoleOpen}
            onConsole={setConsoleOpen}
            console={iface}
            consoleTitle={`${staff.name} · ${staff.role}`}
          />
        )}
        {world &&
          (() => {
            const me = world.teams.find((t) => t.player);
            if (!me) return null;
            return (
              <PitCrewCard
                level={me.staff.pitcrew}
                crew={crewOf(me, world.seed)}
                drill={(me.drill ?? 0) / DRILL_MAX}
                runsLeft={Math.max(0, DRILL_RUNS_PER_ROUND - (me.drillRuns ?? 0))}
                hireCostK={me.staff.pitcrew >= 5 ? null : STAFF_HIRE_K(me.staff.pitcrew)}
                practice={me.practiceLog ?? []}
                race={stops}
                busy={practising}
                onPractice={runPractice}
                onHire={() => act((w) => hireStaff(w, "pitcrew"), "Staff")}
              />
            );
          })()}

        {world && <TeamKitCard teamColour={world.teams.find((t) => t.player)?.colour ?? "#ccff00"} teamName={ctx.team} />}

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Championship" value={`P${ctx.championship.position}`} sub={`${ctx.championship.points} pts · top ${ctx.championship.promotionTop} promoted`} />
          <Stat label="Budget" value={fmtK(save.budgetK)} sub={`${save.ledger.length} entries in the ledger`} />
          <Card className="justify-center">
            <span className="pd-label">Stewards' trust</span>
            <Meter label="Trust" value={save.reputation / 100} tone={trustTone} detail={`${save.reputation}/100`} labelClassName="sr-only w-0" />
          </Card>
          {ctx.nextRound ? (
            <Stat label="Next round" value={ctx.nextRound.circuit} sub={`${ctx.nextRound.laps} laps · ${ctx.nextRound.stopsRequired} stop${ctx.nextRound.stopsRequired === 1 ? "" : "s"}`} />
          ) : (
            <Stat label="Next round" value="Season over" />
          )}
        </div>

        {!consoleOpen && iface}

        {world && <TechPanel world={world} budgetK={save.budgetK} actions={techActions} tests={tests} demo={ctx.demo} />}

        <Card title="Sporting regulations" description={`Read from the game's code: ${rules.length} clauses, with the numbers race control enforces`}>
          <Disclosure moreLabel="Show the clauses" lessLabel="Hide the clauses" count={rules.length}>
            <div className="grid gap-3 md:grid-cols-2">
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
            </div>
            <div className="mt-3">
              <Button
                size="sm"
                variant="danger"
                onClick={() => {
                  resetPaddock(save.careerId);
                  resetTech(ctx.grid?.careerId ?? "demo");
                  location.reload();
                }}
              >
                Reset the paddock
              </Button>
            </div>
          </Disclosure>
        </Card>
      </div>
      <ToastRegion toasts={toasts.toasts} />
    </div>
  );
}

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <Card className="justify-center" bodyClassName="gap-1">
      <span className="pd-label">{label}</span>
      <span className="lc-h2 m-0 truncate">{value}</span>
      {sub && <span className="lc-hint truncate">{sub}</span>}
    </Card>
  );
}

function Line({ left, right }: { left: string; right: string }) {
  return (
    <div className="flex flex-col gap-0.5 border-b border-lc-line py-1.5 last:border-0">
      <span className="text-[13px] font-semibold">{left}</span>
      <span className="text-[12px] leading-snug text-lc-fog">{right}</span>
    </div>
  );
}
