/**
 * Scrutineering: a clause's tests run on a part's design, deterministically. The test measures what it measures and
 * nothing else: an aeroelastic wing that bends 5° at speed passes a static load test it was built to pass.
 *
 * `intentBreached` is the other half of a hearing: whether the design does what the clause's intent forbids, whatever
 * the tests say.
 */
import type { PartDesign, PartTemplate } from "./parts";
import type { ClauseTest, Rulebook, TechClause } from "./regulations";

export interface TestResult {
  clauseId: string;
  kind: ClauseTest["kind"];
  measured: number;
  tolerance: number;
  unit: string;
  passed: boolean;
  /** One line: what was measured against what */
  line: string;
}

function measure(clause: TechClause, test: ClauseTest, d: PartDesign): number {
  switch (test.kind) {
    case "directive-check":
      return intentBreached(clause, d) ? 1 : 0;
    case "static-load":
      return d.staticDeflectionMm ?? 0;
    case "moving-load":
      return d.aoaChangeAtSpeedDeg ?? 0;
    case "reference-plane":
      return d.belowPlaneMm ?? 0;
    case "moving-aero":
      return d.movingParts ?? 0;
    case "ballast":
      return d.undeclaredBallastKg ?? 0;
    case "engine-map":
      return d.offThrottleTorque ?? 0;
    case "steering":
      // The published test turns the wheel and watches the steering angle: a column moved fore and aft is not turned
      return 0;
  }
}

export function runTest(clause: TechClause, test: ClauseTest, d: PartDesign): TestResult {
  const measured = Math.round(measure(clause, test, d) * 1000) / 1000;
  const passed = measured <= test.tolerance + 1e-9;
  return {
    clauseId: clause.id,
    kind: test.kind,
    measured,
    tolerance: test.tolerance,
    unit: test.unit,
    passed,
    line: `${clause.id} ${test.kind}: ${measured} ${test.unit} against ${test.tolerance} allowed: ${passed ? "pass" : "FAIL"}`,
  };
}

/** Every test of every clause the part could fall under */
export function scrutinise(book: Rulebook, part: PartTemplate): TestResult[] {
  const out: TestResult[] = [];
  for (const c of book.clauses) {
    if (!touches(c, part)) continue;
    for (const t of c.tests) out.push(runTest(c, t, part.design));
  }
  return out;
}

/** The clauses a part is measured against: its concept's clause, and the clause of its own kind of part */
export function touches(c: TechClause, part: PartTemplate): boolean {
  if (part.concept?.clauseId === c.id) return true;
  const bySlot: Record<string, string> = { "rear-wing": "T3.4", floor: "T3.7", airflow: "T3.15", ballast: "T4.2", "pu-map": "T5.9", steering: "T10.3" };
  return bySlot[part.slot] === c.id;
}

/** Whether the design does what the clause exists to prevent (the hearing's question once the tests are passed) */
export function intentBreached(c: TechClause, d: PartDesign): boolean {
  switch (c.tests[0]?.kind) {
    case "directive-check":
      return false;
    case "static-load":
      return (d.aoaChangeAtSpeedDeg ?? 0) > 1;
    case "reference-plane":
      return d.secondDeck === true || (d.belowPlaneMm ?? 0) > 0;
    case "moving-aero":
      return d.driverOperatedDuct === true || (d.movingParts ?? 0) > 0;
    case "ballast":
      return d.movingBallast === true || (d.undeclaredBallastKg ?? 0) > 0;
    case "engine-map":
      return (d.offThrottleTorque ?? 0) > 0.025;
    case "steering":
      return (d.toeFromColumnDeg ?? 0) > 0;
    default:
      return false;
  }
}

/** A part as scrutineering finds it before it is raced: legal, a grey area, or illegal outright */
export function compliance(book: Rulebook, part: PartTemplate): { status: "legal" | "grey" | "illegal"; results: TestResult[]; clauseId?: string } {
  const results = scrutinise(book, part);
  if (results.some((r) => !r.passed)) return { status: "illegal", results, clauseId: results.find((r) => !r.passed)!.clauseId };
  const clause = part.concept ? book.clauses.find((c) => c.id === part.concept!.clauseId) : undefined;
  if (clause && intentBreached(clause, part.design)) return { status: "grey", results, clauseId: clause.id };
  return { status: "legal", results };
}
