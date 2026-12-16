/**
 * The technical world as the staff are told it: a compact set of facts for the memos (the AI's prompt and the game's
 * own memos alike). Every number here is the world's, so a memo can't invent a part, a gain or a rival's trick.
 */
import { PERSONALITY, teamSpec } from "./constructors";
import { partById, PART_CATALOGUE } from "./parts";
import { compliance } from "./scrutineering";
import { raceable, verdictLabel } from "./hearing";
import { bookNow, observed, predictPart, type TechWorld } from "./world";
import { TYPICAL_CIRCUIT } from "./surrogate";
import type { CircuitFeatures } from "./circuit-features";

export interface Candidate {
  partId: string;
  name: string;
  department: string;
  costK: number;
  weeks: number;
  gainS: number;
  sigmaS: number;
  status: "legal" | "grey" | "illegal";
  clauseId?: string;
  trick?: string;
  summary: string;
}

export interface TechSummary {
  season: number;
  round: number;
  roundsPerSeason: number;
  regulations: string;
  staff: Record<string, number>;
  onCar: { name: string; status: string }[];
  shelf: string[];
  projects: { name: string; weeksLeft: number; predicted?: string }[];
  candidates: Candidate[];
  rivals: { id: string; name: string; personality: string; points: number; trapJumpKmh: number; seen: { partId: string; name: string; concept: boolean }[] }[];
  hearingsAgainstYou: { id: string; part: string; accuser: string; clause: string; status: string; verdict?: string }[];
  recentRulings: string[];
  directives: { id: string; title: string; effectiveSeason: number; openedBy: string }[];
  stewardsStrictness: number;
}

export function techSummary(w: TechWorld, features: CircuitFeatures = TYPICAL_CIRCUIT, lapS = 75): TechSummary {
  const me = w.teams.find((t) => t.player)!;
  const book = bookNow(w);
  const name = (id: string) => w.teams.find((t) => t.id === id)?.name ?? id;
  const candidates: Candidate[] = PART_CATALOGUE.filter((p) => !me.fitted.includes(p.id) && !me.shelf.includes(p.id) && !me.projects.some((x) => x.partId === p.id) && raceable(book, p, me.banned).ok)
    .map((p) => {
      const pred = predictPart(w, me.id, p.id, features, lapS)!;
      const c = compliance(book, p);
      return {
        partId: p.id,
        name: p.name,
        department: p.department,
        costK: p.costK,
        weeks: p.weeks,
        gainS: Math.round(-pred.deltaS * 1000) / 1000,
        sigmaS: Math.round(pred.sigmaS * 1000) / 1000,
        status: c.status,
        clauseId: p.concept?.clauseId,
        trick: p.concept?.trick,
        summary: p.summary,
      };
    })
    .sort((a, b) => b.gainS / b.costK - a.gainS / a.costK);
  void teamSpec;
  return {
    season: w.season,
    round: w.round,
    roundsPerSeason: w.roundsPerSeason,
    regulations: book.version,
    staff: { ...me.staff },
    onCar: me.fitted.map((id) => ({ name: partById(id)?.name ?? id, status: compliance(book, partById(id)!).status })),
    shelf: me.shelf.map((id) => partById(id)?.name ?? id),
    projects: me.projects.map((p) => ({
      name: partById(p.partId)?.name ?? p.partId,
      weeksLeft: p.weeksLeft,
      predicted: p.predictedS !== undefined ? `${(-p.predictedS).toFixed(2)} s ± ${(p.predictedSigmaS ?? 0).toFixed(2)}` : undefined,
    })),
    candidates,
    rivals: w.teams
      .filter((t) => !t.player)
      .map((t) => {
        const o = observed(w, t.id);
        return {
          id: t.id,
          name: t.name,
          personality: PERSONALITY[t.personality].label,
          points: t.points,
          trapJumpKmh: Math.round(o.trapJumpKmh * 10) / 10,
          seen: o.parts.map((p) => ({ partId: p.id, name: p.name, concept: !!p.concept })),
        };
      })
      .sort((a, b) => b.points - a.points),
    hearingsAgainstYou: w.hearings
      .filter((h) => h.team === me.id)
      .slice(0, 5)
      .map((h) => ({ id: h.id, part: partById(h.partId)?.name ?? h.partId, accuser: name(h.accuser), clause: h.clauseId, status: h.status, verdict: h.outcome ? verdictLabel(h.outcome.verdict) : undefined })),
    recentRulings: w.hearings
      .filter((h) => h.status === "ruled" && h.outcome)
      .slice(0, 5)
      .map((h) => `${name(h.team)}'s ${partById(h.partId)?.name ?? h.partId} (${h.clauseId}), protested by ${name(h.accuser)}: ${verdictLabel(h.outcome!.verdict)}`),
    directives: w.book.directives.map((d) => ({ id: d.id, title: d.title, effectiveSeason: d.effectiveSeason, openedBy: d.openedBy })),
    stewardsStrictness: Math.round(w.strictness * 100) / 100,
  };
}
