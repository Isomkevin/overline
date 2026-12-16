"use client";
/**
 * The pit crew under the garage: the crew the race will use (its attributes from its level and its drill, the same
 * numbers `crewOf` gives the race), practice stops that run in the 3D garage and drill it, a better crew to hire, and the
 * stops it made in the career's races, as the race logged them.
 */
import { Button, Card, Meter } from "@/components/ui";
import { Badge } from "@/components/ui/Badge";
import type { CrewAttributes } from "@/lib/sim/pit/pit-crew";
import type { LoggedStop } from "@/lib/paddock/pit-log";

export interface PitCrewCardProps {
  level: number;
  crew: CrewAttributes;
  /** 0-1 of the most drill a crew can carry */
  drill: number;
  runsLeft: number;
  hireCostK: number | null;
  practice: { totalS: number; error: string | null }[];
  race: LoggedStop[];
  busy: boolean;
  onPractice: () => void;
  onHire: () => void;
}

const ATTRS: { k: keyof CrewAttributes; label: string }[] = [
  { k: "wheels", label: "Wheel changes" },
  { k: "jacks", label: "Jacks" },
  { k: "consistency", label: "Consistency" },
  { k: "release", label: "Release" },
  { k: "drilled", label: "Drilled" },
];

export function PitCrewCard(p: PitCrewCardProps) {
  const best = p.race.length ? Math.min(...p.race.map((r) => r.stationaryS)) : null;
  return (
    <Card title={`Pit crew · level ${p.level}`} bodyClassName="gap-4">
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <div className="flex flex-col gap-2">
          {ATTRS.map((a) => (
            <Meter key={a.k} labelClassName="w-32" label={a.label} value={p.crew[a.k]} detail={`${Math.round(p.crew[a.k] * 100)}`} tone={p.crew[a.k] >= 0.7 ? "good" : p.crew[a.k] >= 0.45 ? "warn" : "bad"} />
          ))}
          <p className="lc-hint m-0">The race uses these numbers for every stop: how long each job takes, how often one goes wrong.</p>
        </div>
        <div className="flex flex-col gap-3">
          <Meter labelClassName="w-32" label="Drill" value={p.drill} detail={`${Math.round(p.drill * 100)}%`} tone="info" />
          <p className="lc-hint m-0">
            A practice stop runs on the car in the garage. Each one ({p.runsLeft} left before the next round) adds to the crew&apos;s drill; a round without practice lets it fade.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={p.onPractice} disabledReason={p.busy ? "The crew is at work" : undefined}>
              Practice stop
            </Button>
            <Button size="sm" variant="secondary" onClick={p.onHire} disabledReason={p.hireCostK === null ? "Already the best crew in the paddock" : undefined}>
              {p.hireCostK === null ? "Best crew" : `Hire a better crew · €${p.hireCostK}k`}
            </Button>
          </div>
          {p.practice.length > 0 && (
            <ul className="m-0 flex list-none flex-col gap-1 p-0 text-[13px]">
              {p.practice.slice(0, 4).map((r, i) => (
                <li key={i} className="flex justify-between gap-3">
                  <span className="text-lc-slate">Practice</span>
                  <span className={r.error ? "font-semibold text-lc-loss-ink" : "lc-data"}>{r.totalS.toFixed(2)} s</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="flex flex-col gap-2">
          <span className="flex items-center gap-2 text-[13px] font-semibold">
            In the races {best !== null && <Badge tone="good" size="sm">best {best.toFixed(2)} s</Badge>}
          </span>
          {p.race.length === 0 ? (
            <p className="lc-hint m-0">No race stops yet. Each stop your crew makes in a career round shows here and on the garage&apos;s screen.</p>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-1 p-0 text-[13px]">
              {p.race.slice(0, 6).map((r, i) => (
                <li key={i} className="flex justify-between gap-3">
                  <span className="truncate text-lc-slate">
                    {r.trackId} · lap {r.lap}
                    {r.error ? ` · ${r.error.split(":")[0]}` : ""}
                  </span>
                  <span className={r.error ? "font-semibold text-lc-loss-ink" : "lc-data"}>{r.stationaryS.toFixed(2)} s</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Card>
  );
}
