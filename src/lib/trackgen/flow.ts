/**
 * Racing flow: whether a generated layout is a good place to race, not only a valid one. The geometric checks
 * (validate.ts) say the road closes, keeps its width and its run-off; this says whether it has places to overtake,
 * variety in its corners, a rhythm that is not one corner type over and over, straights worth the name, a real spread of
 * speeds, and the elevation it was asked for. Each part scores, the total is out of 100, and the generator draws again
 * below `MIN_FLOW_SCORE`.
 *
 * Read off the generator's own speed profile (its reference lap: braking where the speed falls, full throttle where it
 * rises) and its corner sequence. Pure, no three.js.
 */
export interface FlowInput {
  /** The reference lap's speed per 5 m sample (km/h) */
  vKmh: readonly number[];
  /** The corners in lap order, by kind */
  corners: readonly ("hairpin" | "medium" | "fast" | "chicane")[];
  lengthM: number;
  longestStraightM: number;
  elevationM: number;
  elevationAskedM: number;
  sampleM: number;
}

export interface FlowReport {
  score: number;
  /** Braking zones where the speed falls by 90 km/h or more after 250 m or more of acceleration: overtaking places */
  overtakingZones: number;
  /** Every braking zone of 40 km/h or more */
  brakingZones: number;
  kinds: number;
  /** The most corners of one kind in a row */
  longestRun: number;
  /** Slowest corner over top speed */
  speedSpread: number;
  parts: Record<"overtaking" | "variety" | "rhythm" | "straights" | "speeds" | "elevation", number>;
  problems: string[];
}

export const MIN_FLOW_SCORE = 75;

export function assessFlow(f: FlowInput): FlowReport {
  const v = f.vKmh;
  const n = v.length;
  const problems: string[] = [];
  // braking zones: from a local peak to the next local low, the drop and how long it was flat out before
  let brakingZones = 0;
  let overtakingZones = 0;
  const vmax = Math.max(...v);
  const vmin = Math.min(...v);
  // start the walk at the slowest point so a zone never straddles the lap's seam
  const start = v.indexOf(vmin);
  let i = 0;
  while (i < n) {
    // climb to a peak
    while (i < n && v[(start + i + 1) % n] >= v[(start + i) % n]) i++;
    const peakI = i;
    const peak = v[(start + i) % n];
    // how long the car was accelerating (or flat out) before it: the straight that leads into the zone
    let flat = 0;
    for (let k = peakI; k > 0 && v[(start + k - 1) % n] <= v[(start + k) % n] + 0.5; k--) flat += f.sampleM;
    // fall to a low
    while (i < n && v[(start + i + 1) % n] <= v[(start + i) % n]) i++;
    const low = v[(start + i) % n];
    const drop = peak - low;
    if (drop >= 40) brakingZones++;
    if (drop >= 90 && flat >= 250) overtakingZones++;
    if (i === peakI) i++;
  }
  const kinds = new Set(f.corners).size;
  let longestRun = 0;
  let run = 0;
  for (let k = 0; k < f.corners.length; k++) {
    run = k > 0 && f.corners[k] === f.corners[k - 1] ? run + 1 : 1;
    longestRun = Math.max(longestRun, run);
  }
  const speedSpread = vmin / Math.max(1, vmax);
  const parts = {
    overtaking: Math.min(25, overtakingZones * 9 + Math.min(4, brakingZones)),
    variety: (Math.min(4, kinds) / 4) * 20,
    rhythm: longestRun <= 2 ? 15 : longestRun === 3 ? 9 : longestRun === 4 ? 4 : 0,
    straights: Math.min(15, (f.longestStraightM / Math.max(1, f.lengthM * 0.16)) * 15),
    speeds: speedSpread <= 0.35 ? 15 : speedSpread <= 0.5 ? 10 : speedSpread <= 0.6 ? 5 : 0,
    elevation: f.elevationAskedM <= 0 ? 10 : Math.min(10, (f.elevationM / f.elevationAskedM) * 10),
  };
  if (overtakingZones === 0) problems.push("no braking zone after a straight to pass in");
  if (kinds < 3) problems.push(`only ${kinds} kind(s) of corner`);
  if (longestRun >= 4) problems.push(`${longestRun} corners of one kind in a row`);
  if (f.longestStraightM < f.lengthM * 0.1) problems.push("no straight worth the name");
  if (speedSpread > 0.6) problems.push("too little difference between the slowest corner and the top speed");
  const score = Math.round(Object.values(parts).reduce((a, b) => a + b, 0));
  return { score, overtakingZones, brakingZones, kinds, longestRun, speedSpread: Math.round(speedSpread * 100) / 100, parts, problems };
}
