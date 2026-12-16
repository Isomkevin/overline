/**
 * The Paddock's staff: who they are, what they are told, and the memo each writes. Written by the engineer AI
 * (Settings → Audio → Race engineer AI: Ollama, an OpenAI-compatible server or Overline Cloud) in OpenUI Lang, or
 * by the game itself from the same facts when no AI is set up.
 */
import { errorText, localAiOn, type EngineerAiConfig } from "@/lib/ai/engineer-radio";
import { anySignal, clean, streamAi, type PanelStream } from "@/lib/ai/pit-wall/pit-wall";
import { paddockLibrary } from "./paddock-library";
import { rulebook } from "./rulebook";
import { STAFF, fmtK, type Hearing, type PaddockContext, type PaddockSave, type StaffId } from "./paddock-state";
import type { TechSummary } from "./tech/summary";

const PERSONA: Record<StaffId, string> = {
  td: `You are Ines Varga, Technical Director of the team. Dry, exact, engineer's humour. You turn the driver's weaknesses into development packages and you never promise more than the data supports ("≈", "should", "if the correlation holds").`,
  strategist: `You are Tomás Reyes, Race Strategist. Quick, confident, thinks in laps and stints. You plan the next round from its laps, its mandatory stops and the rivals around you in the championship.`,
  loophole: `You are Odile Marchetti, the team's regulations specialist. Silky, precise, a lawyer's delight in the letter of the rule. You only propose what the rulebook, as written, does not punish, and you always say how likely a protest is. You cite clauses by their ref.`,
  stewards: `You are the Stewards' panel. Formal, neutral, brief: "The Stewards, having heard…". You explain a decision already taken; you never change it.`,
};

const RULES = [
  "Every answer is one Memo from the staff member named in STAFF. 3 to 6 children. Short paragraphs; this is a memo, not an essay.",
  "Use ONLY facts from PADDOCK and RULEBOOK. Never invent results, standings, rivals, laps, budget or rule numbers.",
  "Offer decisions as buttons: development as Package with @Approve(title, area, costK) (costs between 150 and 700, never more than the budget), race plans as Plan with @AdoptPlan(title), grey-area plays as Play with @AdoptPlay(ref, title), protests with @Protest(rivalCode, ref).",
  "Cite a rule with Clause(ref) only; never paraphrase its numbers yourself. Use only refs listed in RULEBOOK.",
  "Offer 2 or 3 options in Choices. Add one follow-up button @ToAssistant(\"a question the team principal might ask you\").",
  "When TECH is given: the Technical Director proposes Factory parts as Part(partId, gain, why, PCall(\"Commission\", @Commission(partId))), only ids from TECH.candidates, with the gain from their gainS ± sigmaS. The regulations specialist may propose a candidate whose status is \"grey\" (cite its clauseId and say it passes the test but not the intent), and may protest a rival's seen part with @ProtestPart(rivalId, partId) only for parts in TECH.rivals[].seen. The Stewards explain TECH rulings; they never change a verdict.",
];

const EXAMPLE = `Example, the Technical Director:
root = Memo("td", "The slow corners are where the lap goes", [p, f, ch, cs])
p = Para("The model has you nine percent under the car in the slow corners. Two of the next three circuits are full of them. Here is what I would build.")
f = Figures([Fig("Budget", "€2.40M"), Fig("Mechanical", "Level 1"), Fig("Championship", "P4")])
ch = Choices([a, b])
a = Package("Low-speed grip package", "mechanical", 380, "≈0.12 s a lap in slow corners", "New front uprights and a softer rear anti-roll bar", PCall("Approve", @Approve("Low-speed grip package", "mechanical", 380)))
b = Package("Power unit calibration", "power", 450, "≈0.08 s a lap on the straights", "Torque map rework out of slow corners", PCall("Approve", @Approve("Power unit calibration", "power", 450)))
cs = Calls([PCall("Something cheaper?", @ToAssistant("What could we do for under 200k?"), "info")])`;

let promptCache: string | null = null;
const systemPrompt = () =>
  (promptCache ??= paddockLibrary.prompt({
    preamble: "You write memos to the team principal of a racing team in a racing game, in openui-lang. The persona and the facts follow in the user message.",
    examples: [EXAMPLE],
    additionalRules: RULES,
  }));

function brief(ctx: PaddockContext, save: PaddockSave, staff: StaffId, hearing?: Hearing | null, tech?: TechSummary): string {
  const pit = ctx.nextRound?.pitLane ?? true;
  const rules = rulebook()
    // A circuit with no pit lane: its pit clauses don't apply, and the model isn't offered them
    .filter((c) => pit || !/^(PIT|TYRE)-/.test(c.ref))
    .map((c) => ({ ref: c.ref, title: c.title, play: c.loophole?.play, edge: c.loophole?.edge, protestRisk: c.loophole?.protestRisk }));
  const team = {
    budget: fmtK(save.budgetK),
    budgetK: save.budgetK,
    stewardsTrust: save.reputation,
    development: save.dev,
    playsAdopted: save.plays.map((p) => p.ref),
    plans: save.plans.slice(0, 3).map((p) => `${p.circuit}: ${p.text}`),
    recentDecisions: save.ledger.slice(0, 5).map((l) => l.text),
  };
  const facts = hearing
    ? `\n\nTHE HEARING (decided; explain it, don't change it): ${JSON.stringify({ title: hearing.title, broughtBy: hearing.by, against: hearing.against, clause: hearing.ref, verdict: hearing.verdict, fine: hearing.fineK ? fmtK(hearing.fineK) : "none", trustChange: hearing.repDelta })}`
    : "";
  const techFacts = tech ? `\n\nTECH (the Factory, the grid and the technical regulations; candidates are sorted by gain per euro): ${JSON.stringify({ ...tech, candidates: tech.candidates.slice(0, 8) })}` : "";
  const { grid: _g, rivalNames: _n, ...plain } = ctx;
  void _g;
  void _n;
  return `${PERSONA[staff]}\nYou are writing as STAFF "${staff}".\n\nPADDOCK: ${JSON.stringify({ ...plain, team })}\n\nRULEBOOK: ${JSON.stringify(rules)}${facts}${techFacts}\n\nWrite your memo now.`;
}

export async function drawMemo(staff: StaffId, ctx: PaddockContext, save: PaddockSave, cfg: EngineerAiConfig, out: PanelStream, signal: AbortSignal, hearing?: Hearing | null, ask?: string, tech?: TechSummary): Promise<void> {
  let aiError: string | undefined;
  if (localAiOn(cfg)) {
    const timeout = new AbortController();
    const timer = setTimeout(() => timeout.abort(), 40_000);
    try {
      let text = "";
      const user = brief(ctx, save, staff, hearing, tech) + (ask ? `\n\nThe team principal asks you: "${ask}". Answer with a new memo.` : "");
      const full = await streamAi(
        [
          { role: "system", content: systemPrompt() },
          { role: "user", content: user },
        ],
        cfg,
        anySignal([signal, timeout.signal]),
        (d) => {
          text += d;
          out.onText(clean(text));
        },
        1200
      );
      const program = clean(full || text);
      if (/^\s*root\s*=\s*Memo/m.test(program)) return out.onDone(program, "ai");
      aiError = "the model didn't answer in OpenUI Lang";
    } catch (e) {
      if (signal.aborted) return;
      aiError = errorText(e);
    } finally {
      clearTimeout(timer);
    }
  }
  if (signal.aborted) return;
  out.onDone(gameMemo(staff, ctx, save, hearing, tech), "game", aiError);
}

// ── The game's own memos ──

const q = (s: string) => JSON.stringify(s);

function memo(from: StaffId, subject: string, lines: string[], extra: string[] = []): string {
  const body = lines.filter(Boolean);
  return [`root = Memo(${q(from)}, ${q(subject)}, [${body.map((l) => l.split("=")[0].trim()).join(", ")}])`, ...body, ...extra].join("\n");
}

export function gameMemo(staff: StaffId, ctx: PaddockContext, save: PaddockSave, hearing?: Hearing | null, tech?: TechSummary): string {
  if (staff === "td") return tech ? factoryMemo(ctx, save, tech) : tdMemo(ctx, save);
  if (staff === "strategist") return strategistMemo(ctx);
  if (staff === "loophole") return tech ? technicalLoopholeMemo(ctx, tech) : loopholeMemo(ctx);
  return stewardsMemo(ctx, save, hearing);
}

function tdMemo(ctx: PaddockContext, save: PaddockSave): string {
  const band = ctx.driver.weakBand;
  const pkgs: { title: string; area: string; cost: number; gain: string; detail: string }[] = [];
  if (band === "slow") pkgs.push({ title: "Low-speed grip package", area: "mechanical", cost: 380, gain: "≈0.12 s a lap in slow corners", detail: "Softer rear anti-roll bar, new front uprights for more steering lock" });
  if (band === "medium") pkgs.push({ title: "Front wing re-profile", area: "aero", cost: 340, gain: "≈0.10 s a lap in medium corners", detail: "More front load mid-corner, to kill the understeer at the apex" });
  if (band === "fast") pkgs.push({ title: "High-downforce floor", area: "aero", cost: 520, gain: "≈0.15 s a lap in fast corners", detail: "A new floor edge and diffuser for confidence at speed" });
  if (!band) pkgs.push({ title: "Predictable-balance setup programme", area: "mechanical", cost: 260, gain: "Steadier laps: ≈0.1 s off the average", detail: "Simulator days on a car that does the same thing every lap" });
  if (ctx.lastRound?.dnf) pkgs.push({ title: "Reliability package", area: "reliability", cost: 300, gain: "Fewer retirements", detail: "Gearbox and cooling rework after the last DNF" });
  pkgs.push({ title: "Power unit calibration", area: "power", cost: 450, gain: "≈0.08 s a lap on the straights", detail: "Torque map rework out of the slow corners" });
  if (pkgs.length < 3) pkgs.push({ title: "Brake cooling upgrade", area: "reliability", cost: 180, gain: "Brakes that last the race", detail: "Larger ducts: consistent pedal in the last stint" });
  const list = pkgs.slice(0, 3);
  const lines = [
    `p = Para(${q(
      band
        ? `The Overlord's model of your driving has you weakest in the ${ctx.driver.weakness}. That is where the lap goes, so that is where the money should go.${ctx.lastRound ? ` P${ctx.lastRound.position} at ${ctx.lastRound.circuit} from P${ctx.lastRound.grid}.` : ""}`
        : `No single kind of corner stands out yet: ${ctx.driver.weakness.toLowerCase()}. I would buy consistency before speed.`
    )})`,
    `f = Figures([Fig("Budget", ${q(fmtK(save.budgetK))}), Fig("Championship", ${q(`P${ctx.championship.position}`)}), Fig("Aero", ${q(`Level ${save.dev.aero}`)}), Fig("Mechanical", ${q(`Level ${save.dev.mechanical}`)})])`,
    `ch = Choices([${list.map((_, i) => `k${i}`).join(", ")}])`,
    `cs = Calls([PCall("Something cheaper?", @ToAssistant("What could we do for under 200k?"), "info")])`,
  ];
  const extra = list.map((k, i) => `k${i} = Package(${q(k.title)}, ${q(k.area)}, ${k.cost}, ${q(k.gain)}, ${q(k.detail)}, PCall("Approve", @Approve(${q(k.title)}, ${q(k.area)}, ${k.cost})))`);
  return memo("td", band ? `The ${band} corners are where the lap goes` : "Buy consistency first", lines, extra);
}

/** The Technical Director with the Factory open: the best parts per euro, by the simulation department's numbers */
function factoryMemo(ctx: PaddockContext, save: PaddockSave, tech: TechSummary): string {
  const legal = tech.candidates.filter((c) => c.status === "legal" && c.gainS > 0).slice(0, 3);
  const grey = tech.candidates.find((c) => c.status === "grey" && c.gainS > 0);
  const list = [...legal.slice(0, grey ? 2 : 3), ...(grey ? [grey] : [])];
  const where = ctx.nextRound ? `at ${ctx.nextRound.circuit}` : "on a typical circuit";
  const lines = [
    `p = Para(${q(
      list.length
        ? `The simulation department has run the catalogue against the car as it is. Here is what buys the most lap time per euro ${where}. The numbers are the model's, not the track's: if the correlation holds, this is what we get.${tech.projects.length ? ` In the factory already: ${tech.projects.map((x) => `${x.name} (${x.weeksLeft} weekend${x.weeksLeft === 1 ? "" : "s"})`).join(", ")}.` : ""}`
        : "Everything worth building is built, on the shelf or in the factory. Fit what is on the shelf, or put the money into people."
    )})`,
    `f = Figures([Fig("Budget", ${q(fmtK(save.budgetK))}), Fig("Regulations", ${q(tech.regulations)}), Fig("On the car", ${q(String(tech.onCar.length))}), Fig("Simulation dept", ${q(`Level ${tech.staff.simulation}`)})])`,
    list.length ? `ch = Choices([${list.map((_, i) => `k${i}`).join(", ")}])` : "",
    `cs = Calls([PCall("Is the model right?", @ToAssistant("How much should I trust the simulation department?"), "info")])`,
  ];
  const extra = list.map(
    (c, i) =>
      `k${i} = Part(${q(c.partId)}, ${q(`≈${c.gainS.toFixed(2)} s ± ${c.sigmaS.toFixed(2)} a lap ${where}`)}, ${q(c.status === "grey" ? `${c.summary}. Odile says it passes ${c.clauseId}'s test.` : c.summary)}, PCall("Commission", @Commission(${q(c.partId)}), ${q(c.status === "grey" ? "warn" : "good")}))`
  );
  return memo("td", list.length ? `Where the money buys lap time ${where}` : "The factory is full", lines, extra);
}

/** The regulations specialist with the technical rulebook: a concept in a grey area, and what the rivals are hiding */
function technicalLoopholeMemo(ctx: PaddockContext, tech: TechSummary): string {
  const grey = tech.candidates.filter((c) => c.status === "grey").slice(0, 2);
  const suspect = tech.rivals.find((r) => r.seen.some((s) => s.concept)) ?? tech.rivals.find((r) => r.trapJumpKmh > 1.5);
  const seenConcept = suspect?.seen.find((s) => s.concept);
  const lines = [
    `p = Para(${q(
      grey.length
        ? `Regulations ${tech.regulations}. Every clause has a test, and every test measures less than the clause means. ${grey.length === 1 ? "One design" : "Two designs"} pass the published test and break the intent. Legal until the Stewards say otherwise; if a rival protests, the hearing weighs the clause's wording, the evidence and the panel's strictness (${Math.round(tech.stewardsStrictness * 100)}% today).`
        : `Regulations ${tech.regulations}. The Federation has closed the gaps I knew: ${tech.directives.map((d) => d.title).join("; ") || "none yet, but the catalogue has nothing left that passes"}.`
    )})`,
    grey.length ? `ch = Choices([${grey.map((_, i) => `g${i}`).join(", ")}])` : "",
    suspect
      ? `pr = Para(${q(`${suspect.name} (${suspect.personality}): ${seenConcept ? `the pit-lane cameras show ${/^[aeiou]/i.test(seenConcept.name) ? "an" : "a"} ${seenConcept.name.toLowerCase()}.` : `their speed trap is up ${suspect.trapJumpKmh} km/h on their own average.`} ${seenConcept ? "We can make them explain it to the Stewards: a 25k deposit, lost if they find nothing." : "Nothing a camera can see yet. I would wait for more evidence."}`)})`
      : "",
    suspect && seenConcept ? `cs = Calls([PCall(${q(`Protest ${suspect.name}`)}, @ProtestPart(${q(suspect.id)}, ${q(seenConcept.partId)}), "warn"), PCall("Is this ethical?", @ToAssistant("Is any of this against the spirit of the rules?"), "info")])` : `cs = Calls([PCall("Is this ethical?", @ToAssistant("Is any of this against the spirit of the rules?"), "info")])`,
  ];
  const extra = grey.map((c, i) => `g${i} = Part(${q(c.partId)}, ${q(`≈${c.gainS.toFixed(2)} s ± ${c.sigmaS.toFixed(2)} a lap`)}, ${q(c.trick ?? c.summary)}, PCall("Commission", @Commission(${q(c.partId)}), "warn"))`);
  void ctx;
  return memo("loophole", grey.length ? "What the tests can't see" : "The gaps are closing", lines, extra);
}

function strategistMemo(ctx: PaddockContext): string {
  const n = ctx.nextRound;
  if (!n) return memo("strategist", "No round to plan", [`p = Para("The season's calendar is done. Start the next one and I'll have a plan for round one.")`]);
  const leader = ctx.rivals[0];
  const plans: { title: string; stints: string[]; detail: string }[] = [];
  if (n.stopsRequired >= 1) {
    const a = Math.max(2, Math.round(n.laps * 0.45));
    const b = Math.max(2, Math.round(n.laps * 0.6));
    plans.push({ title: `One stop, soft → medium, box lap ${a}`, stints: [`Soft · laps 1-${a}`, `Medium · laps ${a + 1}-${n.laps}`], detail: "Attack early on the soft, then bring it home. Covers an undercut." });
    plans.push({ title: `One stop, medium → soft, box lap ${b}`, stints: [`Medium · laps 1-${b}`, `Soft · laps ${b + 1}-${n.laps}`], detail: "Long first stint, then a sprint on fresh softs when the field is on old tyres." });
    if (n.stopsRequired >= 2) plans.push({ title: "Two stops, softs throughout", stints: [`Soft · 1-${Math.round(n.laps / 3)}`, `Soft · ${Math.round(n.laps / 3) + 1}-${Math.round((2 * n.laps) / 3)}`, `Soft · ${Math.round((2 * n.laps) / 3) + 1}-${n.laps}`], detail: "Flat out every stint. Only if the pit lane is short." });
  } else {
    plans.push({ title: "No stop, mediums to the flag", stints: [`Medium · laps 1-${n.laps}`], detail: "No stop is required: one set, managed. The safe choice." });
    plans.push({ title: "No stop, softs to the flag", stints: [`Soft · laps 1-${n.laps}`], detail: `The quicker tyre for ${n.laps} laps if you look after the rears in the last third.` });
  }
  const lines = [
    `p = Para(${q(`${n.circuit}: ${n.laps} laps, ${n.stopsRequired ? `${n.stopsRequired} mandatory stop${n.stopsRequired > 1 ? "s" : ""}` : "no mandatory stop"}.${leader ? ` ${leader.name} leads on ${leader.points} points to your ${ctx.championship.points}; ${leader.aggression > 0.3 ? "they lunge late, so leave room on the brakes" : "they wait for a clean gap, so make the move stick"}.` : ""}`)})`,
    `f = Figures([Fig("Laps", ${q(String(n.laps))}), Fig("Stops", ${q(String(n.stopsRequired))}), Fig("Length", ${q(`${n.lengthKm} km`)}), Fig("Gap to lead", ${q(`${ctx.championship.leaderPoints - ctx.championship.points} pts`)}, ${q(ctx.championship.position === 1 ? "good" : "warn")})])`,
    `ch = Choices([${plans.map((_, i) => `s${i}`).join(", ")}])`,
    `cs = Calls([PCall("What if it rains?", @ToAssistant("What's the plan if it rains?"), "info")])`,
  ];
  const extra = plans.map((p, i) => `s${i} = Plan(${q(p.title)}, [${p.stints.map(q).join(", ")}], ${q(p.detail)}, PCall("Adopt plan", @AdoptPlan(${q(p.title)})))`);
  return memo("strategist", `The plan for ${n.circuit}`, lines, extra);
}

function loopholeMemo(ctx: PaddockContext): string {
  const rules = rulebook();
  const open = ctx.nextRound?.openWheel ?? false;
  const stops = ctx.nextRound?.stopsRequired ?? 0;
  // No pit lane at the next round (a generated circuit): no play that needs one
  const pit = ctx.nextRound?.pitLane ?? true;
  const refs = [open ? "TL-1" : "TL-2", open && stops >= 1 ? "TYRE-1" : "START-1", stops >= 1 ? "PIT-1" : open ? "START-1" : "PIT-1"]
    .filter((r) => pit || (r !== "PIT-1" && r !== "PIT-2" && r !== "TYRE-1"))
    .filter((r, i, a) => a.indexOf(r) === i)
    .slice(0, 3);
  const plays = refs.map((r) => rules.find((c) => c.ref === r)!).filter((c) => c?.loophole);
  const lead = plays[0];
  const leader = ctx.rivals[0];
  const lines = [
    `p = Para(${q(`I have read the rulebook, the one race control actually runs: the code. ${plays.length} things in it are legal as written and worth time.`)})`,
    lead ? `c0 = Clause(${q(lead.ref)})` : "",
    `ch = Choices([${plays.map((_, i) => `y${i}`).join(", ")}])`,
    leader ? `pr = Para(${q(`And if ${leader.name} is doing the same, we can make them explain it to the Stewards. It costs a 25k deposit; we lose it if they find nothing.`)})` : "",
    leader ? `cs = Calls([PCall(${q(`Protest ${leader.code}`)}, @Protest(${q(leader.code)}, ${q(lead?.ref ?? "TL-2")}), "warn"), PCall("Is this ethical?", @ToAssistant("Is any of this against the spirit of the rules?"), "info")])` : "",
  ];
  const extra = plays.map((c, i) => `y${i} = Play(${q(c.ref)}, ${q(c.loophole!.play)}, ${q(c.loophole!.edge)}, PCall("Adopt play", @AdoptPlay(${q(c.ref)}, ${q(c.title)}), "warn"))`);
  return memo("loophole", "Three things the rulebook allows", lines, extra);
}

function stewardsMemo(ctx: PaddockContext, save: PaddockSave, h?: Hearing | null): string {
  if (!h)
    return memo("stewards", "No cases before the panel", [
      `p = Para(${q(`The Stewards have no protest or review pending for ${ctx.team}.`)})`,
      `f = Figures([Fig("Stewards' trust", ${q(`${save.reputation}/100`)}, ${q(save.reputation >= 60 ? "good" : save.reputation >= 40 ? "warn" : "bad")}), Fig("Hearings", ${q(String(save.hearings.length))}), Fig("Plays in use", ${q(String(save.plays.length))})])`,
    ]);
  const pen = h.verdict === "upheld" ? (h.fineK ? `Fine of ${fmtK(h.fineK)}. Trust ${h.repDelta! >= 0 ? "+" : ""}${h.repDelta}.` : "Protest upheld.") : h.verdict === "warning" ? `Warning${h.fineK ? `, fine of ${fmtK(h.fineK)}` : ""}. Trust ${h.repDelta}.` : `No further action.${h.fineK ? ` Deposit of ${fmtK(h.fineK)} forfeited.` : ""} Trust ${h.repDelta! >= 0 ? "+" : ""}${h.repDelta}.`;
  const finding =
    h.by === "you"
      ? h.verdict === "upheld"
        ? `The Stewards, having reviewed the data of car ${h.against}, find its use of ${h.ref} exceeded what the regulation permits.`
        : `The Stewards, having reviewed the data of car ${h.against}, find its conduct within the letter of ${h.ref}. The protest is dismissed.`
      : h.by === "Race control"
        ? `The Stewards reviewed race control's decision. ${h.verdict === "warning" ? "Given the team's record, a warning is recorded." : "The penalty stands, and a fine is added for repeated infringement."}`
        : `The Stewards heard ${h.by}'s protest under ${h.ref ?? "the regulations"}. ${h.verdict === "upheld" ? "The team's conduct, while ingenious, is contrary to the regulation's intent." : h.verdict === "warning" ? "The conduct is within the letter of the rule; the team is warned as to its spirit." : "The conduct is within the regulation as written. The protest is dismissed."}`;
  return memo("stewards", h.title, [
    `hr = Hearing(${q(h.title)}, ${q(finding)}, ${q(h.verdict ?? "dismissed")}, ${q(pen)})`,
    h.ref ? `c = Clause(${q(h.ref)})` : "",
    `f = Figures([Fig("Stewards' trust", ${q(`${save.reputation}/100`)}, ${q(save.reputation >= 60 ? "good" : "warn")}), Fig("Budget", ${q(fmtK(save.budgetK))})])`,
  ]);
}

export const staffList: StaffId[] = ["td", "strategist", "loophole", "stewards"];
export { STAFF };
