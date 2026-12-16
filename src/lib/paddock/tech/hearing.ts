/**
 * A technical hearing, decided by rules, never by a language model: the published tests, the clause's intent and how
 * clearly it is worded, the evidence, the precedents, the stewards' strictness and the defence. The verdict and every
 * factor behind it are data; the AI only writes the reasoning in words (paddock-brain.ts), and the game writes it
 * itself without one (`reasonsText`).
 *
 * Whatever the verdict on a grey area, the Federation drafts a technical directive that closes it from the next
 * season: the rulebook changes because of what a team did.
 */
import { compliance, intentBreached, runTest, type TestResult } from "./scrutineering";
import { draftDirective, type Rulebook, type TechClause, type TechDirective } from "./regulations";
import type { PartTemplate } from "./parts";

export interface Evidence {
  /** speed-trap: public timing; photo: what a camera in the pit lane sees; onboard: the car's own onboard footage */
  kind: "speed-trap" | "sector-times" | "photo" | "onboard";
  /** 0-1: how much it shows */
  strength: number;
  summary: string;
}

export interface Precedent {
  hearingId: string;
  clauseId: string;
  season: number;
  verdict: TechVerdict;
  team: string;
  partId: string;
}

export type TechVerdict =
  /** The design fails a published test: excluded from the round, the part banned */
  | "illegal-test"
  /** Passes the tests, breaks the intent, and the stewards rule on intent: excluded from the round */
  | "illegal-disqualified"
  /** Passes the tests, breaks the intent: banned from the next round, results stand */
  | "banned-prospective"
  /** Legal as written; a directive closes it next season */
  | "legal-until-directive"
  /** Nothing the clause forbids */
  | "legal";

export interface HearingInput {
  id: string;
  season: number;
  round: number;
  clause: TechClause;
  part: PartTemplate;
  /** Who runs the part, who protested */
  team: string;
  accuser: string;
  evidence: Evidence[];
  precedents: readonly Precedent[];
  /** 0-1: how readily the stewards rule on intent over wording */
  strictness: number;
  /** 0-1: the defending team's regulatory case (its specialist's level, the argument it chose) */
  defence: number;
}

export interface HearingFactor {
  name: string;
  /** Its weight in the decision, signed: + toward a ban, - toward the design */
  weight: number;
  detail: string;
}

export interface HearingOutcome {
  verdict: TechVerdict;
  /** 0-1 toward a ban: the sum of the factors (shown, so the ruling can be understood) */
  score: number;
  factors: HearingFactor[];
  tests: TestResult[];
  intentBreached: boolean;
  /** Points taken from the round, the fine, whether the part may race again, the stewards' trust in the team */
  disqualified: boolean;
  fineK: number;
  partBanned: boolean;
  repDelta: number;
  /** The accuser's deposit: kept by the Federation when the protest fails */
  depositLostK: number;
  directive: TechDirective | null;
}

/** Thresholds of the score */
export const BAN_SCORE = 0.58;
export const DQ_SCORE = 0.8;

export function decideHearing(input: HearingInput, book: Rulebook): HearingOutcome {
  const { clause, part } = input;
  const tests = clause.tests.map((t) => runTest(clause, t, part.design));
  const failed = tests.find((t) => !t.passed);
  const breached = intentBreached(clause, part.design);
  const factors: HearingFactor[] = [];
  const none = (verdict: TechVerdict, extra: Partial<HearingOutcome>): HearingOutcome => ({
    verdict,
    score: 0,
    factors,
    tests,
    intentBreached: breached,
    disqualified: false,
    fineK: 0,
    partBanned: false,
    repDelta: 0,
    depositLostK: 0,
    directive: null,
    ...extra,
  });

  if (failed) {
    factors.push({ name: "Published test failed", weight: 1, detail: failed.line });
    return none("illegal-test", { score: 1, disqualified: true, fineK: 150, partBanned: true, repDelta: -10 });
  }
  if (!breached) {
    factors.push({ name: "Tests passed, intent respected", weight: -1, detail: `The ${part.name} passes ${clause.id} and does nothing the clause exists to prevent.` });
    return none("legal", { depositLostK: 25, repDelta: 2 });
  }

  // A grey area: the tests are passed and the intent is not
  const evidence = Math.min(1, input.evidence.reduce((m, e) => Math.max(m, e.strength), 0) + 0.1 * Math.max(0, input.evidence.length - 1));
  const sameClause = input.precedents.filter((p) => p.clauseId === clause.id);
  const against = sameClause.filter((p) => p.verdict === "illegal-disqualified" || p.verdict === "banned-prospective").length;
  const forIt = sameClause.filter((p) => p.verdict === "legal-until-directive" || p.verdict === "legal").length;
  factors.push({ name: "Stewards' strictness", weight: 0.4 * input.strictness, detail: `They rule on intent over wording ${Math.round(input.strictness * 100)}% of the way.` });
  factors.push({ name: "Clarity of the clause", weight: 0.4 * clause.clarity, detail: `${clause.id} says what it means ${Math.round(clause.clarity * 100)}% clearly: "${clause.intent}"` });
  factors.push({ name: "Evidence", weight: 0.35 * evidence, detail: input.evidence.map((e) => e.summary).join(" ") || "No evidence beyond the protest itself." });
  factors.push({ name: "Defence", weight: -0.2 * input.defence, detail: `The team's case on the letter of ${clause.id}: ${Math.round(input.defence * 100)}%.` });
  if (against) factors.push({ name: "Precedent against", weight: 0.2, detail: `${against} earlier ruling${against > 1 ? "s" : ""} on ${clause.id} went against such a design.` });
  if (forIt) factors.push({ name: "Precedent for", weight: -0.15, detail: `${forIt} earlier ruling${forIt > 1 ? "s" : ""} on ${clause.id} let such a design race: the stewards keep to it.` });
  const score = Math.max(0, Math.min(1, factors.reduce((a, f) => a + f.weight, 0)));

  const directive = book.directives.some((d) => d.clauseId === clause.id && d.effectiveSeason > input.season)
    ? null
    : draftDirective(clause, { hearingId: input.id, season: input.season, openedBy: input.team, designLabel: part.name.toLowerCase() });

  if (score >= DQ_SCORE && against > 0)
    return { ...none("illegal-disqualified", {}), score, disqualified: true, fineK: 100, partBanned: true, repDelta: -8, directive };
  if (score >= BAN_SCORE) return { ...none("banned-prospective", {}), score, fineK: 50, partBanned: true, repDelta: -4, directive };
  return { ...none("legal-until-directive", {}), score, depositLostK: 25, repDelta: 1, directive };
}

/** The verdict as the stewards' room announces it */
export function verdictLabel(v: TechVerdict): string {
  switch (v) {
    case "illegal-test":
      return "Excluded: fails the published test";
    case "illegal-disqualified":
      return "Excluded: against the intent of the rule";
    case "banned-prospective":
      return "Banned from the next round on; results stand";
    case "legal-until-directive":
      return "Legal as written; a directive closes it next season";
    case "legal":
      return "Protest dismissed";
  }
}

/** The ruling's reasons in plain words, from the factors (what the game shows with no AI set up) */
export function reasonsText(input: Pick<HearingInput, "clause" | "part" | "team" | "accuser">, o: HearingOutcome): string {
  const lines: string[] = [];
  lines.push(`The Stewards, having heard ${input.accuser}'s protest against ${input.team}'s ${input.part.name} under ${input.clause.id} (${input.clause.title}):`);
  for (const t of o.tests) lines.push(`- Test: ${t.line}.`);
  if (o.verdict !== "illegal-test" && o.verdict !== "legal") {
    lines.push(`- The design ${o.intentBreached ? "does what the clause's intent forbids" : "respects the clause's intent"}: "${input.clause.intent}"`);
    for (const f of o.factors) lines.push(`- ${f.name} (${f.weight >= 0 ? "+" : ""}${f.weight.toFixed(2)}): ${f.detail}`);
    lines.push(`- Total ${o.score.toFixed(2)} against ${BAN_SCORE} for a ban${o.verdict === "illegal-disqualified" ? ` and ${DQ_SCORE} with a precedent for exclusion` : ""}.`);
  } else {
    for (const f of o.factors) lines.push(`- ${f.detail}`);
  }
  lines.push(`Decision: ${verdictLabel(o.verdict)}.${o.fineK ? ` Fine €${o.fineK}k.` : ""}${o.directive ? ` Technical directive ${o.directive.id} drafted: ${o.directive.title}, effective season ${o.directive.effectiveSeason}.` : ""}`);
  return lines.join("\n");
}

/** Whether a part may be raced under a rulebook at all (an illegal one is refused at scrutineering before the race) */
export function raceable(book: Rulebook, part: PartTemplate, banned: readonly string[]): { ok: boolean; reason?: string } {
  if (banned.includes(part.id)) return { ok: false, reason: `${part.name} is banned by the stewards` };
  const c = compliance(book, part);
  if (c.status === "illegal") return { ok: false, reason: `${part.name} fails scrutineering under ${c.clauseId}: ${c.results.find((r) => !r.passed)?.line}` };
  return { ok: true };
}
