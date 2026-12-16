/**
 * The pit crew: who they are (`CrewAttributes`, per team) and what they do at a stop (`planService`), for the player's
 * car and the AI field's alike.
 *
 * A stop is planned the moment the car stops in its box, as a timeline from that moment: the front and rear jacks lift
 * the car, at each corner a gunner takes the wheel nut off, one carrier pulls the old wheel and another puts the new one
 * on, the gunner does the nut up; repairs (a new nose) go on at the same time; the jacks drop once every job is done, and
 * the lollipop (or the release light) lets the car go. Each step's time comes from the crew's skill, with a spread from
 * its consistency, and now and then a job goes wrong: a sticky nut, a cross-threaded one, a jack that slips, or a
 * release into another car's path. A clean stop by an average crew is 2.2–3.0 s stationary, as `tyreChangeS` was.
 *
 * The plan is the stop: the car is held for `totalS` and the crew's figures (render/pit-crew-visual.ts) act out
 * `serviceStateAt` along it, so what is drawn is what is timed. Pure, no three.js.
 */

export interface CrewAttributes {
  /** Wheel gunners and carriers: how fast the wheels come off and go on (0..1) */
  wheels: number;
  /** Jack men: how fast the car goes up and comes down (0..1) */
  jacks: number;
  /** How alike one stop is to the next: the spread of every step (0..1) */
  consistency: number;
  /** The release: how quick, and how rarely into another car's path (0..1) */
  release: number;
  /** Practice: fewer jobs go wrong (0..1) */
  drilled: number;
}

export const AVERAGE_CREW: Readonly<CrewAttributes> = { wheels: 0.55, jacks: 0.55, consistency: 0.55, release: 0.55, drilled: 0.55 };

export type CrewError = "sticky-nut" | "cross-thread" | "jack-slip" | "unsafe-release";

/** The four corners, in this order everywhere: front left, front right, rear left, rear right */
export const CORNERS = ["FL", "FR", "RL", "RR"] as const;
export type Corner = (typeof CORNERS)[number];

export interface CornerPlan {
  /** Nut off, old wheel clear, new wheel on, nut done (s from the stop) */
  gunOffS: number;
  wheelOffS: number;
  wheelOnS: number;
  doneS: number;
}

export interface ServicePlan {
  /** The car is up on its jacks from, and down at (s) */
  jackUpS: number;
  jackDownS: number;
  /** Per corner, `CORNERS`' order; none when no tyres are changed (a repair alone) */
  corners: CornerPlan[];
  /** Repairs from the stop to (s; 0: none) */
  repairEndS: number;
  /** A front wing change: the old wing off at, the new one on and locked at (s) */
  wing?: { offS: number; onS: number };
  /** The lollipop goes up: the car may go (s) */
  releaseS: number;
  /** How long the car stands (s): the release */
  totalS: number;
  /** A job that went wrong, the corner it was at, and the time it cost (s) */
  error: { kind: CrewError; corner?: Corner; lostS: number } | null;
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const round2 = (v: number) => Math.round(v * 100) / 100;

/** A crew with every attribute in 0..1 (a saved or sent one may be anything) */
export function sanitizeCrew(c: Partial<CrewAttributes> | null | undefined): CrewAttributes {
  const pick = (k: keyof CrewAttributes) => {
    const v = c?.[k];
    return typeof v === "number" && Number.isFinite(v) ? clamp01(v) : AVERAGE_CREW[k];
  };
  return { wheels: pick("wheels"), jacks: pick("jacks"), consistency: pick("consistency"), release: pick("release"), drilled: pick("drilled") };
}

/** One number for a crew, 0..1, as the Paddock shows it */
export function crewRating(c: CrewAttributes): number {
  return clamp01(c.wheels * 0.38 + c.jacks * 0.16 + c.consistency * 0.18 + c.release * 0.14 + c.drilled * 0.14);
}

/**
 * A crew of a given quality (0..1), spread around it by `rng`: a team's own, from its seed. A top crew (0.9) stops in
 * about 2.1 s, a poor one (0.2) in about 3.1 s.
 */
export function crewOfQuality(quality: number, rng: () => number): CrewAttributes {
  const q = clamp01(quality);
  const one = () => clamp01(q + (rng() - 0.5) * 0.24);
  return { wheels: one(), jacks: one(), consistency: one(), release: one(), drilled: one() };
}

export interface ServiceOrder {
  /** New tyres on (else a repair alone) */
  tyres: boolean;
  /** Repair time (s; 0: none) */
  repairS: number;
  /** A new front wing (the nose crew takes the old one off and fits the new one with the car up) */
  wing?: boolean;
}

/**
 * The stop's timeline, from the moment the car stops in its box. `rng` draws the spread and any job that goes wrong; the
 * same draws give the same stop.
 */
export function planService(crewIn: Partial<CrewAttributes> | null | undefined, order: ServiceOrder, rng: () => number): ServicePlan {
  const crew = sanitizeCrew(crewIn);
  // Each step's time: its base, slower for a weaker crew, spread by how inconsistent it is (never under 70 %)
  const spread = 0.04 + (1 - crew.consistency) * 0.22;
  const step = (base: number, skill: number) => {
    const t = base * (1.38 - 0.62 * skill);
    return Math.max(base * 0.7, t * (1 + (rng() * 2 - 1) * spread));
  };
  const jackUpS = step(0.42, crew.jacks);
  // What goes wrong: at most one job a stop, more often for a crew that drills less
  let error: ServicePlan["error"] = null;
  const wrong = rng();
  const pNut = 0.035 + (1 - crew.drilled) * 0.1;
  const pThread = 0.004 + (1 - crew.drilled) * 0.012;
  const pJack = 0.004 + (1 - crew.jacks) * 0.012;
  const pRelease = 0.002 + (1 - crew.release) * 0.016;
  const errCorner = CORNERS[Math.floor(rng() * 4) % 4];
  const lostDraw = rng();
  if (order.tyres && wrong < pThread) error = { kind: "cross-thread", corner: errCorner, lostS: round2(4 + lostDraw * 5) };
  else if (order.tyres && wrong < pThread + pNut) error = { kind: "sticky-nut", corner: errCorner, lostS: round2(0.8 + lostDraw * 2.6) };
  else if (wrong < pThread + pNut + pJack) error = { kind: "jack-slip", lostS: round2(0.6 + lostDraw * 1.4) };
  else if (wrong < pThread + pNut + pJack + pRelease) error = { kind: "unsafe-release", lostS: 0 };
  const corners: CornerPlan[] = [];
  let wheelsDoneS = jackUpS;
  if (order.tyres) {
    for (const c of CORNERS) {
      // The gun goes on as the car comes up (the gunners are at the wheels before it stops)
      const gunOffS = jackUpS * 0.55 + step(0.32, crew.wheels);
      let wheelOffS = gunOffS + step(0.36, crew.wheels);
      if (error && error.corner === c && (error.kind === "sticky-nut" || error.kind === "cross-thread")) wheelOffS += error.lostS;
      const wheelOnS = wheelOffS + step(0.42, crew.wheels);
      const doneS = wheelOnS + step(0.34, crew.wheels);
      corners.push({ gunOffS: round2(gunOffS), wheelOffS: round2(wheelOffS), wheelOnS: round2(wheelOnS), doneS: round2(doneS) });
      wheelsDoneS = Math.max(wheelsDoneS, doneS);
    }
  }
  let repairEndS = order.repairS > 0 ? jackUpS + order.repairS : 0;
  // A new nose: two on the wing release it and carry it off, the new one goes on and is locked (drawn last, so a stop
  // without one draws the same numbers as before)
  let wing: ServicePlan["wing"];
  if (order.wing) {
    const offS = jackUpS + step(1.5, crew.wheels);
    const onS = offS + step(4.6, crew.wheels);
    wing = { offS: round2(offS), onS: round2(onS) };
    repairEndS = Math.max(repairEndS, onS);
  }
  let jackDownS = Math.max(wheelsDoneS, repairEndS) + step(0.16, crew.jacks);
  if (error?.kind === "jack-slip") jackDownS += error.lostS;
  const releaseS = jackDownS + step(0.22, crew.release);
  return {
    jackUpS: round2(jackUpS),
    jackDownS: round2(jackDownS),
    corners,
    repairEndS: round2(repairEndS),
    ...(wing ? { wing } : {}),
    releaseS: round2(releaseS),
    totalS: round2(releaseS),
    error,
  };
}

export type CornerState = "waiting" | "gun-off" | "wheel-off" | "wheel-on" | "done";

export interface ServiceState {
  /** The car is up on its jacks */
  jacked: boolean;
  corners: CornerState[];
  repairing: boolean;
  /** The lollipop is up */
  released: boolean;
  /** 0..1 of the stop */
  progress: number;
}

/** Where every job of `plan` stands `t` seconds after the car stopped: what the crew's figures act out */
export function serviceStateAt(plan: ServicePlan, t: number): ServiceState {
  const corners = plan.corners.map((c): CornerState =>
    t < c.gunOffS ? "waiting" : t < c.wheelOffS ? "gun-off" : t < c.wheelOnS ? "wheel-off" : t < c.doneS ? "wheel-on" : "done"
  );
  return {
    jacked: t >= plan.jackUpS && t < plan.jackDownS,
    corners,
    repairing: plan.repairEndS > 0 && t >= plan.jackUpS && t < plan.repairEndS,
    released: t >= plan.releaseS,
    progress: plan.totalS > 0 ? clamp01(t / plan.totalS) : 1,
  };
}

/** What went wrong, in race control's words */
export function crewErrorText(e: NonNullable<ServicePlan["error"]>): string {
  switch (e.kind) {
    case "sticky-nut":
      return `Slow stop: sticky wheel nut at the ${cornerName(e.corner)}, ${e.lostS.toFixed(1)} s lost`;
    case "cross-thread":
      return `Slow stop: cross-threaded wheel nut at the ${cornerName(e.corner)}, ${e.lostS.toFixed(1)} s lost`;
    case "jack-slip":
      return `Slow stop: the jack slipped, ${e.lostS.toFixed(1)} s lost`;
    case "unsafe-release":
      return "Unsafe release into the path of another car";
  }
}

function cornerName(c: Corner | undefined): string {
  return c === "FL" ? "front left" : c === "FR" ? "front right" : c === "RL" ? "rear left" : c === "RR" ? "rear right" : "car";
}
