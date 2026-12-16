"use client";

/**
 * The pit stop on the HUD, top centre under the race-control banner (after PR #183 by adamikoo): the call to box on the
 * way in, the limiter and the way to the box in the lane, the crew's countdown in the box, and the green light out. The
 * choices themselves (tyres, repairs, the box call) are on the MFD's Pit page. Outside the lane only a manual limiter
 * shows.
 */
import React, { useMemo } from "react";
import { useTranslations } from "use-intl/react";
import type { CarTelemetry } from "@/types/f1";
import { Badge } from "@/components/ui/Badge";
import { CompoundGlyph } from "@/components/ui/badges/CompoundBadge";
import { COMPOUNDS } from "@/components/ui/badges/compounds";
import { useUnits } from "@/lib/settings/ui-prefs";
import { HEIGHT_LABEL, heightIn, SPEED_LABEL, speedIn } from "@/lib/settings/units";
import { HUD_GLASS } from "./hud-format";
import { CORNERS, serviceStateAt, type ServicePlan } from "@/lib/sim/pit/pit-crew";

/**
 * The crew at work, as the plan has it now: the car from above with each corner's wheel lit by its job (nut off,
 * wheel off, new wheel on, done), the jacks, and a job that has gone wrong called out where it happened
 */
const CrewStrip: React.FC<{ plan: ServicePlan; elapsedS: number }> = ({ plan, elapsedS }) => {
  const st = serviceStateAt(plan, elapsedS);
  const colour = (c: (typeof st.corners)[number]) =>
    c === "done" ? "var(--color-lc-gain)" : c === "waiting" ? "var(--color-lc-titanium)" : c === "wheel-off" ? "var(--color-lc-loss)" : "var(--color-lc-volt, #ccff00)";
  const err = plan.error && elapsedS > (plan.error.corner ? (plan.corners[CORNERS.indexOf(plan.error.corner)]?.gunOffS ?? 0) + 0.4 : plan.jackDownS - 0.2) ? plan.error : null;
  return (
    <div className="flex items-center gap-3">
      <svg viewBox="0 0 60 92" width={30} height={46} aria-hidden>
        <rect x={23} y={8} width={14} height={76} rx={6} fill="var(--color-lc-titanium)" opacity={st.jacked ? 1 : 0.6} />
        {[
          [6, 18],
          [44, 18],
          [6, 62],
          [44, 62],
        ].map(([x, y], i) => (
          <rect key={i} x={x} y={y} width={10} height={14} rx={2.5} fill={colour(st.corners[i] ?? "done")} />
        ))}
        <rect x={20} y={1} width={20} height={4} rx={2} fill={st.jacked ? "var(--color-lc-volt, #ccff00)" : "var(--color-lc-fog)"} />
        <rect x={20} y={87} width={20} height={4} rx={2} fill={st.jacked ? "var(--color-lc-volt, #ccff00)" : "var(--color-lc-fog)"} />
      </svg>
      <div className="grid flex-1 grid-cols-4 gap-1 text-center">
        {CORNERS.map((c, i) => (
          <span key={c} className="lc-data rounded-sm py-0.5 text-[10px] leading-none" style={{ background: colour(st.corners[i] ?? "done"), color: "var(--color-lc-void)" }}>
            {c}
          </span>
        ))}
        {err && (
          <span className="col-span-4 text-left text-[11px] font-semibold text-lc-loss-ink">
            {err.kind === "sticky-nut" ? `Sticky nut ${err.corner ?? ""}` : err.kind === "cross-thread" ? `Cross-threaded ${err.corner ?? ""}` : err.kind === "jack-slip" ? "Jack slipped" : "Unsafe release"}
          </span>
        )}
      </div>
    </div>
  );
};

export const PitStopOverlay: React.FC<{ telemetry: CarTelemetry; limiterKey?: string }> = ({ telemetry, limiterKey }) => {
  const tx = useTranslations("hud.pit");
  const units = useUnits();
  const L = useMemo(
    () => ({
      boxBox: tx("boxBox"),
      limiter: tx("limiter"),
      stop: tx("stop"),
      go: tx("go"),
      crew: tx("crew"),
    }),
    [tx]
  );
  const pit = telemetry.pit;
  if (!pit || telemetry.race?.phase === "finished") return null;
  const speedKmh = Math.round(Math.abs(telemetry.speedKmh || 0));
  const limiterBadge = (
    <Badge tone={pit.overLimit ? "bad" : "info"} variant="solid" size="sm" icon="pitLane">
      {L.limiter} {pit.limitKmh}
    </Badge>
  );
  const pill = (ring: string, children: React.ReactNode, role: "status" | "alert" = "status") => (
    <div
      role={role}
      className={`mt-1 flex min-w-60 items-center gap-3 rounded-lc-row px-2.5 py-1.5 text-lc-chalk inset-ring ${ring} ${HUD_GLASS}`}
    >
      {children}
    </div>
  );

  if (pit.phase === "servicing") {
    const done = pit.serviceTotalS > 0 ? Math.max(0, Math.min(1, 1 - pit.serviceLeftS / pit.serviceTotalS)) : 1;
    const c = pit.strategy.nextCompound;
    return (
      <div
        role="status"
        className={`mt-1 flex min-w-64 flex-col gap-1.5 rounded-lc-row px-2.5 pt-1.5 pb-2 text-lc-chalk inset-ring inset-ring-lc-loss/60 ${HUD_GLASS}`}
      >
        <div className="flex items-center gap-3">
          <Badge tone="bad" variant="solid" size="sm" icon="pitLane">
            {L.crew}
          </Badge>
          <span className="lc-disp flex flex-1 items-center gap-1.5 text-[15px] leading-none whitespace-nowrap">
            <CompoundGlyph compound={c} size={15} decorative />
            {pit.repairS > 0 && pit.strategy.repairDamage ? tx("fittingRepairing", { compound: COMPOUNDS[c].name }) : tx("fitting", { compound: COMPOUNDS[c].name })}
          </span>
          <span className="lc-data text-[12px]">{pit.serviceLeftS.toFixed(1)} s</span>
        </div>
        <span className="relative h-1 w-full overflow-hidden rounded-full bg-lc-titanium">
          <span
            className="absolute inset-0 origin-left rounded-full bg-lc-loss transition-transform duration-100 ease-linear"
            style={{ transform: `scaleX(${done})` }}
          />
        </span>
        {pit.plan && <CrewStrip plan={pit.plan} elapsedS={pit.serviceElapsedS ?? 0} />}
      </div>
    );
  }
  if (pit.phase === "released") {
    return pill(
      "inset-ring-lc-gain/70",
      <>
        <Badge tone="good" variant="solid" size="sm" icon="success">
          {L.go}
        </Badge>
        <span className="lc-disp text-[15px] leading-none whitespace-nowrap">{tx("stopTime", { seconds: pit.serviceTotalS.toFixed(1) })}</span>
      </>
    );
  }
  if (pit.phase === "box") {
    return pill(
      "inset-ring-lc-gain/70",
      <>
        <Badge tone="good" variant="solid" size="sm" icon="pitLane">
          {L.stop}
        </Badge>
        <span className="lc-disp text-[15px] leading-none whitespace-nowrap">{tx("inBox", { box: pit.boxIndex + 1 })}</span>
      </>
    );
  }
  if (pit.phase === "lane") {
    const to = pit.toBoxM;
    // The limiter badge only while the limiter is on: between the pit lines, or switched on by hand before them
    return pill(
      pit.overLimit ? "inset-ring-lc-loss/70" : pit.limiterOn ? "inset-ring-lc-info/60" : "inset-ring-lc-fog/40",
      <>
        {pit.limiterOn ? (
          limiterBadge
        ) : (
          <Badge tone="neutral" size="sm" icon="pitLane">
            {tx("lane")}
          </Badge>
        )}
        <span className="lc-disp flex-1 text-[15px] leading-none whitespace-nowrap">
          {to === null
            ? pit.limiterOn
              ? tx("lane")
              : null
            : to > 0
              ? tx("boxIn", { box: pit.boxIndex + 1, metres: Math.round(to) })
              : tx("boxPassed", { box: pit.boxIndex + 1 })}
        </span>
        <span className={`lc-data text-[12px] ${pit.overLimit ? "text-lc-loss" : ""}`}>{speedKmh}</span>
      </>,
      pit.overLimit ? "alert" : "status"
    );
  }
  if (pit.phase === "approach") {
    // Which side the lane leaves the road and how far ahead (in tens of metres or feet; none once there or past it),
    // the lane's limit beside it
    const side = pit.entrySide;
    const ahead = pit.entryM ? Math.round(heightIn(pit.entryM, units.speed) / 10) * 10 : 0;
    return pill(
      "inset-ring-lc-caution/60",
      <>
        <Badge tone="warn" variant="solid" size="sm" icon="pitLane">
          {L.boxBox}
        </Badge>
        {side ? (
          <>
            <span className="lc-disp flex-1 text-[15px] leading-none whitespace-nowrap">
              {ahead > 0 ? tx("approachIn", { side, distance: `${ahead} ${HEIGHT_LABEL[units.speed]}` }) : tx("approachSide", { side })}
            </span>
            <span className="lc-data text-[11px] whitespace-nowrap text-lc-fog">
              {tx("approachLimit", { limit: Math.round(speedIn(pit.limitKmh, units.speed)), unit: SPEED_LABEL[units.speed] })}
            </span>
          </>
        ) : (
          <span className="lc-disp flex-1 text-[15px] leading-none whitespace-nowrap">{tx("approach", { limit: pit.limitKmh })}</span>
        )}
        {limiterKey ? <span className="lc-data text-[11px] whitespace-nowrap text-lc-fog">{tx("limiterKey", { key: limiterKey })}</span> : null}
      </>
    );
  }
  if (pit.limiterOn) {
    return pill("inset-ring-lc-info/60", <>{limiterBadge}</>);
  }
  if (pit.stopsRequired > pit.stopsMade) {
    const remaining = pit.stopsRequired - pit.stopsMade;
    const totalLaps = telemetry.race?.totalLaps;
    const lap = telemetry.race?.lap;
    const urgent = Boolean(totalLaps && lap && totalLaps - lap <= 1);
    if (urgent) {
      return (
        <div
          role="alert"
          className={`mt-1 inline-flex items-center gap-2 rounded-lc-row px-2.5 py-1.5 text-lc-chalk inset-ring inset-ring-lc-caution/70 ${HUD_GLASS}`}
        >
          <Badge tone="warn" variant="solid" size="sm" icon="pitLane">
            {tx("stopsPill", { made: pit.stopsMade, required: pit.stopsRequired })}
          </Badge>
          <span className="lc-disp text-[13px] leading-none whitespace-nowrap text-lc-caution">
            {tx("stopRequired", { remaining })}
          </span>
        </div>
      );
    }
    return (
      <div
        role="status"
        className={`mt-1 inline-flex items-center gap-1.5 rounded-lc-row px-2 py-1 text-lc-chalk inset-ring inset-ring-white/10 ${HUD_GLASS}`}
      >
        <Badge tone="neutral" variant="soft" size="hud" icon="pitLane">
          {tx("stopsPill", { made: pit.stopsMade, required: pit.stopsRequired })}
        </Badge>
      </div>
    );
  }
  return null;
};
