/**
 * The Paddock's simulator: a part tried on the full physics before the money is spent. One AI driver, alone on the
 * circuit, laps the team's car as it is and again with the part fitted, at the same seed; the answer is the lap-time
 * and speed-trap difference. It runs in its own worker because it switches the active circuit (track-data.ts), as the
 * Overlord's test track does.
 *
 * The simulation department's model predicts the same number in a millisecond with an error bar; this is the slow,
 * true answer for this circuit and this car. When the two disagree, that's correlation.
 */
import { getActiveTrackData, setActiveTrack, type RawTrackJson } from "@/lib/track-data";
import { createVehicleSim, isVehicleModelId } from "@/lib/cars/vehicle-models";
import { AI_DRIVERS, AiOpponentField } from "@/lib/sim/ai-opponents";
import { TrackEnvironment } from "@/lib/sim/track-environment";
import { DEFAULT_SESSION_CONDITIONS } from "@/lib/sim/weather";
import type { CarPerformanceSpec } from "@/lib/sim/performance-spec";
import { circuitFeatures, type CircuitFeatures } from "./circuit-features";

export interface SimTestRequest {
  id: string;
  trackId: string;
  trackUrl: string;
  /** A generated circuit every copy ships, raced when `trackUrl` can't be loaded */
  fallback?: { trackId: string; trackUrl: string };
  vehicle: string;
  before: Partial<CarPerformanceSpec>;
  after: Partial<CarPerformanceSpec>;
  laps?: number;
}

export type SimTestReply =
  | { id: string; type: "done"; trackId: string; beforeMs: number; afterMs: number; trapBefore: number; trapAfter: number; features: CircuitFeatures }
  | { id: string; type: "error"; message: string };

const DT = 1 / 120;
let loaded: { id: string; raw: RawTrackJson } | null = null;

function lap(trackId: string, vehicle: string, spec: Partial<CarPerformanceSpec>, laps: number) {
  const track = getActiveTrackData(1200);
  if (!isVehicleModelId(vehicle)) throw new Error(`no physics for ${vehicle}`);
  const env = new TrackEnvironment(track, { ...DEFAULT_SESSION_CONDITIONS, weather: "clear" });
  const d = AI_DRIVERS[0];
  const field = new AiOpponentField(track, createVehicleSim(vehicle, track, null), [d], env, { skill: 90, seed: 11, learning: false, spectate: true, trackId, damage: "off", specs: { [d.code]: spec } });
  field.raceLaps = laps;
  field.startRace(true);
  let t = 0;
  while (field.phase !== "finished" && t < 60 + laps * 300) {
    env.update(DT, field.sims());
    field.update(DT);
    t += DT;
  }
  const c = field.report().cars[0];
  const flying = c.stats.lapTimesMs.slice(1).filter((x) => x > 0);
  if (!flying.length) throw new Error("the car never completed a flying lap");
  return { ms: flying.reduce((a, b) => a + b, 0) / flying.length, trap: c.stats.speedTrapKmh, track };
}

self.onmessage = async (e: MessageEvent<SimTestRequest>) => {
  const req = e.data;
  const post = (m: SimTestReply) => (self as unknown as Worker).postMessage(m);
  try {
    const load = async (trackId: string, url: string): Promise<boolean> => {
      if (loaded?.id === trackId) return true;
      try {
        const res = await fetch(url);
        if (!res.ok) return false;
        loaded = { id: trackId, raw: (await res.json()) as RawTrackJson };
        return true;
      } catch {
        return false;
      }
    };
    let trackId = req.trackId;
    if (!(await load(req.trackId, req.trackUrl))) {
      if (!req.fallback || !(await load(req.fallback.trackId, req.fallback.trackUrl))) throw new Error("no circuit data to test on");
      trackId = req.fallback.trackId;
    }
    setActiveTrack(trackId, loaded!.raw);
    const laps = Math.max(2, req.laps ?? 3);
    const a = lap(trackId, req.vehicle, req.before, laps);
    const b = lap(trackId, req.vehicle, req.after, laps);
    post({ id: req.id, type: "done", trackId, beforeMs: a.ms, afterMs: b.ms, trapBefore: a.trap, trapAfter: b.trap, features: circuitFeatures(a.track) });
  } catch (err) {
    post({ id: req.id, type: "error", message: err instanceof Error ? err.message : String(err) });
  }
};
