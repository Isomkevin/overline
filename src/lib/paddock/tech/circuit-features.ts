/**
 * A circuit as the simulation department sees it: a few numbers that say how much a lap rewards top speed, downforce
 * or traction. Computed from the circuit's own centreline curvature, so every circuit (generated ones included) has
 * them, and the surrogate (surrogate.ts) predicts a spec's lap-time change from them.
 */
import type { BuiltTrackData } from "@/lib/track-data";

export interface CircuitFeatures {
  lengthKm: number;
  /** Share of the lap that is straight (|curvature| under 1/600 m) */
  straightShare: number;
  /** The longest straight (m) */
  longestStraightM: number;
  /** Share of the lap in slow corners (radius under 60 m), medium (60-150 m) and fast (150-600 m) */
  slowShare: number;
  mediumShare: number;
  fastShare: number;
}

type CurvatureTrack = Pick<BuiltTrackData, "totalLengthM" | "getSampleAtDistance" | "sampleCurvatureAtDistance">;

export function circuitFeatures(track: CurvatureTrack, stepM = 5): CircuitFeatures {
  const L = track.totalLengthM;
  const n = Math.max(1, Math.floor(L / stepM));
  let straight = 0;
  let slow = 0;
  let medium = 0;
  let fast = 0;
  let run = 0;
  let longest = 0;
  const kAt = (s: number) => Math.abs(track.sampleCurvatureAtDistance ? track.sampleCurvatureAtDistance(s) : (track.getSampleAtDistance(s) as { curvature?: number }).curvature ?? 0);
  for (let i = 0; i < n; i++) {
    const k = kAt(i * stepM);
    const r = k > 1e-9 ? 1 / k : Infinity;
    if (r > 600) {
      straight++;
      run += stepM;
      longest = Math.max(longest, run);
    } else {
      run = 0;
      if (r < 60) slow++;
      else if (r < 150) medium++;
      else fast++;
    }
  }
  const r3 = (x: number) => Math.round(x * 1000) / 1000;
  return {
    lengthKm: r3(L / 1000),
    straightShare: r3(straight / n),
    longestStraightM: Math.round(longest),
    slowShare: r3(slow / n),
    mediumShare: r3(medium / n),
    fastShare: r3(fast / n),
  };
}
