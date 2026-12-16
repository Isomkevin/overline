"use client";
/**
 * The Paddock's technical side: the Factory (departments, projects, the shelf, the car, the catalogue with the
 * simulation department's predictions), the grid (the nine AI constructors, their personalities and what public
 * timing and the pit-lane cameras show), the Stewards' room for technical protests (defences, rulings with every
 * factor shown, directives) and the technical regulations (intent, test, tolerance).
 *
 * Every number is the world's (src/lib/paddock/tech); the decisions go through its rules. The memos beside it are the
 * staff's words about the same facts.
 */
import { useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button, Card, Meter, Tabs, Well, cx } from "@/components/ui";
import { PERSONALITY, buildWeeks, teamSpec } from "@/lib/paddock/tech/constructors";
import { partById, PART_CATALOGUE } from "@/lib/paddock/tech/parts";
import { compliance } from "@/lib/paddock/tech/scrutineering";
import { raceable, verdictLabel, BAN_SCORE } from "@/lib/paddock/tech/hearing";
import { bookNow, observed, predictPart, STAFF_HIRE_K, table, type TechWorld } from "@/lib/paddock/tech/world";
import { fmtK } from "@/lib/paddock/paddock-state";
import type { SimTest } from "@/lib/paddock/tech/sim-test-host";

type Tab = "factory" | "grid" | "stewards" | "rules" | "wire";

export interface TechActions {
  commission(partId: string): void;
  fit(partId: string): void;
  unfit(partId: string): void;
  hire(dept: keyof TechWorld["teams"][number]["staff"]): void;
  protest(teamId: string, partId: string): void;
  defend(hearingId: string, choice: "letter" | "withdraw"): void;
  /** Runs the part on the full physics against the car without it (the simulator test); null when no worker */
  simTest: ((partId: string) => void) | null;
  /** The demo only: race the next round in the background */
  backgroundRound?: () => void;
}

const statusTone = (s: string) => (s === "legal" ? "good" : s === "grey" ? "warn" : "bad");
const statusLabel = (s: string, clause?: string) => (s === "legal" ? "Legal" : s === "grey" ? `Grey area · ${clause}` : `Illegal · ${clause}`);
const pct = (m: number) => `${m >= 1 ? "+" : "−"}${(Math.abs(m - 1) * 100).toFixed(1)}%`;

export function TechPanel({ world, budgetK, actions, tests, demo }: { world: TechWorld; budgetK: number; actions: TechActions; tests: Record<string, SimTest>; demo: boolean }) {
  const [tab, setTab] = useState<Tab>("factory");
  const me = world.teams.find((t) => t.player)!;
  const book = bookNow(world);
  const pendingVsMe = world.hearings.filter((h) => h.team === me.id && h.status === "pending").length;
  const tabs = [
    { id: "factory" as const, label: "Factory" },
    { id: "grid" as const, label: "The grid" },
    { id: "stewards" as const, label: "Stewards' room", badge: pendingVsMe ? <Badge tone="bad" size="sm">{pendingVsMe}</Badge> : undefined },
    { id: "rules" as const, label: "Technical regulations" },
    { id: "wire" as const, label: "Paddock wire" },
  ];
  const spec = teamSpec(me);
  return (
    <Card
      title={`The Federation · season ${world.season}, round ${Math.min(world.round + 1, world.roundsPerSeason)} of ${world.roundsPerSeason}`}
      description={`Regulations ${book.version} · ten constructors · stewards' strictness ${Math.round(world.strictness * 100)}%${demo ? " · demo world, run in the background" : ""}`}
    >
      <div className="flex flex-wrap items-center gap-3">
        <Tabs tabs={tabs} value={tab} onChange={setTab} aria-label="The Paddock's technical side" size="sm" wrap />
        {actions.backgroundRound && (
          <Button size="sm" variant="secondary" onClick={actions.backgroundRound}>
            Race the next round (demo)
          </Button>
        )}
      </div>
      <div className="mt-4">
        {tab === "factory" && (
          <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
            <div className="flex min-w-0 flex-col gap-4">
              <section>
                <span className="pd-label">The catalogue · predicted by the simulation department (level {me.staff.simulation}) on a typical circuit</span>
                <div className="mt-2 grid gap-2 md:grid-cols-2">
                  {PART_CATALOGUE.map((p) => {
                    const owned = me.fitted.includes(p.id) || me.shelf.includes(p.id) || me.projects.some((x) => x.partId === p.id);
                    const pred = predictPart(world, me.id, p.id);
                    const c = compliance(book, p);
                    const ok = raceable(book, p, me.banned);
                    const test = tests[p.id];
                    return (
                      <Well key={p.id} className={cx("flex min-w-0 flex-col gap-1.5 p-3", c.status === "grey" && "border border-[var(--color-lc-caution)]")}>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[14px] font-semibold">{p.name}</span>
                          <Badge size="sm" tone={statusTone(c.status)}>
                            {me.banned.includes(p.id) ? "Banned for you" : statusLabel(c.status, c.clauseId)}
                          </Badge>
                        </div>
                        <span className="text-[12px] leading-snug text-lc-fog">{p.summary}</span>
                        {p.concept && <span className="text-[12px] leading-snug text-lc-caution">{p.concept.trick}</span>}
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-lc-slate">
                          <span className="lc-mono">{fmtK(p.costK)}</span>
                          <span>{buildWeeks(me, p.weeks, p.department)} weekend(s) · {p.department}</span>
                          {pred && (
                            <span className={cx("lc-mono", pred.deltaS < 0 ? "text-lc-gain" : "text-lc-loss-ink")}>
                              {pred.deltaS <= 0 ? "−" : "+"}
                              {Math.abs(pred.deltaS).toFixed(2)} s ± {pred.sigmaS.toFixed(2)}
                            </span>
                          )}
                          {test?.state === "done" && test.deltaS !== null && (
                            <span className="lc-mono text-lc-info" title="The full physics, the AI driver on both cars">
                              simulator {test.deltaS <= 0 ? "−" : "+"}
                              {Math.abs(test.deltaS).toFixed(3)} s{test.trapKmh ? ` · trap ${test.trapKmh >= 0 ? "+" : ""}${test.trapKmh.toFixed(1)} km/h` : ""}
                              {test.trackId ? ` · ${test.trackId}` : ""}
                            </span>
                          )}
                          {test?.state === "running" && <span className="pd-writing text-lc-info">on the simulator…</span>}
                          {test?.state === "error" && <span className="text-lc-loss-ink">simulator: {test.error}</span>}
                        </div>
                        <div className="flex flex-wrap gap-2 pt-1">
                          <Button
                            size="sm"
                            variant={c.status === "grey" ? "secondary" : "primary"}
                            onClick={() => actions.commission(p.id)}
                            disabledReason={owned ? "Built or under way" : !ok.ok ? ok.reason : p.costK > budgetK ? "Over budget" : me.projects.length >= 2 ? "Two projects already" : undefined}
                          >
                            Commission
                          </Button>
                          {actions.simTest && (
                            <Button size="sm" variant="ghost" onClick={() => actions.simTest!(p.id)} disabledReason={test?.state === "running" ? "Running" : undefined}>
                              Simulator test
                            </Button>
                          )}
                        </div>
                      </Well>
                    );
                  })}
                </div>
              </section>
            </div>
            <div className="flex min-w-0 flex-col gap-3">
              <Well className="flex flex-col gap-1.5 p-3">
                <span className="pd-label">The race car</span>
                {me.fitted.length ? (
                  me.fitted.map((id) => {
                    const p = partById(id)!;
                    const s = compliance(book, p).status;
                    return (
                      <div key={id} className="flex items-center justify-between gap-2 text-[13px]">
                        <span>
                          {p.name} {s === "grey" && <Badge size="sm" tone="warn">grey</Badge>}
                        </span>
                        <Button size="sm" variant="ghost" onClick={() => actions.unfit(id)}>
                          Take off
                        </Button>
                      </div>
                    );
                  })
                ) : (
                  <span className="lc-hint">As the series built it.</span>
                )}
                <span className="lc-hint mt-1">
                  In the physics: power {pct(spec.powerMult)} · drag {pct(spec.dragMult)} · downforce {pct(spec.frontDownforceMult)} / {pct(spec.rearDownforceMult)} · grip {pct(spec.gripMult)}
                  {spec.rearWingFlex ? ` · rear wing flexes ${spec.rearWingFlex.aoaDeltaDeg}° above ${spec.rearWingFlex.onsetKmh} km/h` : ""}
                </span>
              </Well>
              <Well className="flex flex-col gap-1.5 p-3">
                <span className="pd-label">On the shelf</span>
                {me.shelf.length ? (
                  me.shelf.map((id) => {
                    const p = partById(id)!;
                    const ok = raceable(book, p, me.banned);
                    return (
                      <div key={id} className="flex items-center justify-between gap-2 text-[13px]">
                        <span>{p.name}</span>
                        <Button size="sm" variant="primary" onClick={() => actions.fit(id)} disabledReason={ok.ok ? undefined : ok.reason}>
                          Fit
                        </Button>
                      </div>
                    );
                  })
                ) : (
                  <span className="lc-hint">Nothing built and waiting.</span>
                )}
              </Well>
              <Well className="flex flex-col gap-1.5 p-3">
                <span className="pd-label">In the factory</span>
                {me.projects.length ? (
                  me.projects.map((x) => (
                    <div key={x.partId} className="flex flex-col text-[13px]">
                      <span>{partById(x.partId)?.name}</span>
                      <span className="lc-hint">
                        {x.weeksLeft} weekend{x.weeksLeft === 1 ? "" : "s"} left{x.predictedS !== undefined ? ` · predicted ${(-x.predictedS).toFixed(2)} s ± ${(x.predictedSigmaS ?? 0).toFixed(2)}` : ""}
                      </span>
                    </div>
                  ))
                ) : (
                  <span className="lc-hint">Idle. Commission a part.</span>
                )}
              </Well>
              <Well className="flex flex-col gap-2 p-3">
                <span className="pd-label">Departments</span>
                {(Object.keys(me.staff) as (keyof typeof me.staff)[]).map((d) => (
                  <div key={d} className="flex items-center gap-2">
                    <span className="w-24 shrink-0 text-[12px] font-semibold capitalize text-lc-fog">{d === "pitcrew" ? "pit crew" : d}</span>
                    <Meter label={d === "pitcrew" ? "pit crew" : d} value={me.staff[d] / 5} detail={`L${me.staff[d]}`} labelClassName="sr-only w-0" className="min-w-0 flex-1" />
                    <Button size="sm" variant="ghost" onClick={() => actions.hire(d)} disabledReason={me.staff[d] >= 5 ? "The best" : STAFF_HIRE_K(me.staff[d]) > budgetK ? "Over budget" : undefined}>
                      Hire {fmtK(STAFF_HIRE_K(me.staff[d]))}
                    </Button>
                  </div>
                ))}
                <span className="lc-hint">Aero, chassis and powertrain build faster; simulation narrows the predictions' error; regulatory is your case at a hearing.</span>
              </Well>
            </div>
          </div>
        )}

        {tab === "grid" && (
          <div className="flex flex-col gap-2">
            <span className="pd-label">Constructors' table · what public timing and the pit-lane cameras show</span>
            {table(world).map((t, i) => {
              const o = observed(world, t.id);
              const lastTrap = t.trapHistory.filter((x) => x.season === world.season).slice(-1)[0];
              return (
                <Well key={t.id} className={cx("flex flex-col gap-1.5 p-3", t.player && "border border-lc-volt")}>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="lc-mono w-6 text-lc-slate">{i + 1}</span>
                    <span className="size-3 rounded-full" style={{ background: t.colour }} />
                    <span className="text-[14px] font-semibold">{t.name}</span>
                    {!t.player && (
                      <Badge size="sm" tone="neutral" variant="outline">
                        {PERSONALITY[t.personality].label}
                      </Badge>
                    )}
                    <span className="lc-mono ms-auto">{t.points} pts</span>
                  </div>
                  {!t.player && <span className="lc-hint">{PERSONALITY[t.personality].blurb}</span>}
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-lc-fog">
                    <span>Speed trap {lastTrap ? `${lastTrap.deltaKmh >= 0 ? "+" : ""}${lastTrap.deltaKmh} km/h on the field` : "–"}</span>
                    {o.trapJumpKmh > 1 && <span className="text-lc-caution">up {o.trapJumpKmh.toFixed(1)} km/h on its own average</span>}
                    <span>Seen: {o.parts.length ? o.parts.map((p) => p.name).join(", ") : "nothing new"}</span>
                  </div>
                  {!t.player && (
                    <div className="flex flex-wrap gap-2">
                      {o.parts
                        .filter((p) => p.concept)
                        .map((p) => (
                          <Button key={p.id} size="sm" variant="danger" onClick={() => actions.protest(t.id, p.id)} disabledReason={budgetK < 25 ? "A 25k deposit" : undefined}>
                            Protest the {p.name.toLowerCase()}
                          </Button>
                        ))}
                      {o.trapJumpKmh > 1 &&
                        PART_CATALOGUE.filter((p) => p.concept && p.visibility < 0.3 && ((p.effect.dragMult ?? 1) < 1 || p.effect.rearWingFlex)).map((p) => (
                          <Button key={p.id} size="sm" variant="ghost" onClick={() => actions.protest(t.id, p.id)} disabledReason={budgetK < 25 ? "A 25k deposit" : undefined}>
                            Suspect {/^[aeiou]/i.test(p.name) ? "an" : "a"} {p.name.toLowerCase()}?
                          </Button>
                        ))}
                    </div>
                  )}
                </Well>
              );
            })}
          </div>
        )}

        {tab === "stewards" && (
          <div className="flex flex-col gap-3">
            {world.hearings.length === 0 && <span className="lc-hint">No technical protests yet.</span>}
            {world.hearings.slice(0, 12).map((h) => {
              const team = world.teams.find((t) => t.id === h.team);
              const acc = world.teams.find((t) => t.id === h.accuser);
              const part = partById(h.partId);
              const mine = h.team === me.id;
              return (
                <Well key={h.id} className={cx("flex flex-col gap-2 p-3", mine && h.status === "pending" && "border border-lc-loss")}>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge size="sm" tone={h.status === "pending" ? "neutral" : h.outcome && /illegal|banned/.test(h.outcome.verdict) ? "bad" : "good"}>
                      {h.status === "pending" ? "pending" : verdictLabel(h.outcome!.verdict)}
                    </Badge>
                    <span className="text-[14px] font-semibold">
                      {acc?.name} v {team?.name}: {part?.name} ({h.clauseId})
                    </span>
                    <span className="lc-hint ms-auto">
                      S{h.season} R{h.round}
                    </span>
                  </div>
                  {h.evidence.map((e, i) => (
                    <span key={i} className="text-[12px] text-lc-fog">
                      Evidence · {e.kind}: {e.summary}
                    </span>
                  ))}
                  {mine && h.status === "pending" && (
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" variant="primary" onClick={() => actions.defend(h.id, "letter")}>
                        Defend on the letter of {h.clauseId}
                      </Button>
                      <Button size="sm" variant="secondary" onClick={() => actions.defend(h.id, "withdraw")}>
                        Withdraw the part
                      </Button>
                      <span className="lc-hint">Undefended by the next round, your regulatory lead argues the letter for you.</span>
                    </div>
                  )}
                  {h.outcome && h.outcome.factors.length > 0 && (
                    <div className="flex flex-col gap-1">
                      {h.outcome.factors.map((f, i) => (
                        <div key={i} className="flex gap-2 text-[12px]">
                          <span className={cx("lc-mono w-12 shrink-0 text-right", f.weight > 0 ? "text-lc-loss-ink" : "text-lc-gain")}>
                            {f.weight >= 0 ? "+" : ""}
                            {f.weight.toFixed(2)}
                          </span>
                          <span className="text-lc-fog">
                            <b>{f.name}.</b> {f.detail}
                          </span>
                        </div>
                      ))}
                      {h.outcome.verdict !== "legal" && h.outcome.verdict !== "illegal-test" && (
                        <span className="lc-hint">
                          Total {h.outcome.score.toFixed(2)} · a ban takes {BAN_SCORE}
                        </span>
                      )}
                    </div>
                  )}
                </Well>
              );
            })}
            {world.book.directives.length > 0 && (
              <Well className="flex flex-col gap-1.5 p-3">
                <span className="pd-label">Technical directives</span>
                {world.book.directives.map((d) => (
                  <div key={d.id} className="flex flex-col text-[13px]">
                    <span className="font-semibold">
                      {d.id} · {d.title}
                    </span>
                    <span className="lc-hint">
                      {d.text} In force from season {d.effectiveSeason}. Opened by {d.openedBy}.
                    </span>
                  </div>
                ))}
              </Well>
            )}
          </div>
        )}

        {tab === "rules" && (
          <div className="grid gap-3 md:grid-cols-2">
            {book.clauses.map((c) => (
              <div key={c.id} className="pd-clause">
                <div className="pd-clause-head">
                  <span className="pd-ref">{c.id}</span> {c.title}
                </div>
                <p>{c.text}</p>
                <p className="pd-grey">Intent: {c.intent}</p>
                {c.tests.map((t, i) => (
                  <code key={i}>
                    Test {i + 1} · {t.kind}: {Object.entries(t.params).map(([k, v]) => `${k} ${v}`).join(", ")} · tolerance {t.tolerance} {t.unit}
                  </code>
                ))}
                <div className="mt-2">
                  <Meter label="Clarity" value={c.clarity} detail={`${Math.round(c.clarity * 100)}% clear`} tone={c.clarity > 0.7 ? "good" : "warn"} />
                </div>
                {c.amendedBy.length > 0 && <p className="lc-hint">Amended by {c.amendedBy.join(", ")}</p>}
              </div>
            ))}
          </div>
        )}

        {tab === "wire" && (
          <div className="flex flex-col gap-1">
            {world.news.slice(0, 40).map((n, i) => (
              <div key={i} className="flex gap-3 border-b border-lc-line py-1.5 text-[13px] last:border-0">
                <span className="lc-mono w-14 shrink-0 text-lc-slate">
                  S{n.season} R{n.round}
                </span>
                <Badge size="sm" tone={n.kind === "ruling" || n.kind === "protest" ? "warn" : n.kind === "directive" ? "info" : "neutral"} variant="outline">
                  {n.kind}
                </Badge>
                <span className="text-lc-fog">{n.text}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </Card>
  );
}
