/**
 * The garage's live screens: every kind of screen draws at the room's size and at the viewer's (a click opens a screen
 * full size), with the Paddock's facts and with none (a new season), at any time, without failing; it draws the same
 * picture at both sizes (the same calls, scaled); and the room's screens are redrawn round the slots a few per frame.
 */
import { drawScreen, LiveScreens, type ScreenKind, type ScreenSpec, type ScreenFacts } from "../../src/lib/render/garage-screens";

let failed = 0;
const check = (ok: boolean, what: string) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failed++;
};

/** A 2D context that records the calls made to it (enough for the drawers) */
function recorder() {
  const calls: string[] = [];
  const grad = { addColorStop: () => {} };
  const ctx = new Proxy(
    {},
    {
      get(_t, k: string) {
        if (k === "createLinearGradient" || k === "createRadialGradient") return () => grad;
        if (k === "calls") return calls;
        return (...a: unknown[]) => {
          for (const v of a) if (typeof v === "number" && !Number.isFinite(v)) calls.push(`NaN:${k}`);
          calls.push(k);
        };
      },
      set() {
        return true;
      },
    }
  );
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
}

const KINDS: ScreenKind[] = ["championship", "timing", "telemetry", "map", "tyres", "strategy", "weather", "ers", "terminal", "aero", "onboard", "sectors", "crew", "parts", "budget", "umbilical", "oil", "cure", "blankets", "driver", "engine", "radio", "fuel"];
const full: ScreenFacts = {
  colour: "#ccff00",
  teamName: "Overline Racing",
  number: "01",
  standings: [
    { name: "Halden Motorsport", points: 120, colour: "#f00", player: false },
    { name: "Overline Racing", points: 90, colour: "#ccff00", player: true },
  ],
  budgetK: 2400,
  parts: ["Low-drag rear wing"],
  nextRound: "Test Pad",
  crew: { level: 2, drill: 0.4, practice: [{ totalS: 2.9, error: null }], race: [{ trackId: "x", lap: 20, stationaryS: 2.6, error: "slow-wheel" }] },
};
const empty: ScreenFacts = { colour: "#ccff00", teamName: "Overline", number: "01", standings: [], budgetK: 0, parts: [] };

for (const kind of KINDS) {
  const spec: ScreenSpec = { id: `${kind}-0`, kind, title: kind, owner: "test" };
  let ok = true;
  let same = true;
  for (const f of [full, empty])
    for (const t of [0, 7.3, 3600]) {
      try {
        const a = recorder(), b = recorder();
        drawScreen(spec, a.ctx, 512, 300, t, f);
        drawScreen(spec, b.ctx, 1280, 750, t, f);
        if (a.calls.some((c) => c.startsWith("NaN")) || a.calls.length < 3) ok = false;
        if (a.calls.join() !== b.calls.join()) same = false;
      } catch {
        ok = false;
      }
    }
  check(ok, `${kind}: draws with the Paddock's facts and with none, at any time`);
  check(same, `${kind}: the viewer's large copy is the same picture`);
}

// the room's slots: redrawn a few per frame, round them all
{
  const drawn: string[] = [];
  const slots = KINDS.slice(0, 10).map((k, i) => ({
    spec: { id: `${k}-${i}`, kind: k, title: k, owner: "t" },
    tex: { image: { width: 512, height: 300, getContext: () => recorder().ctx }, set needsUpdate(_v: boolean) { drawn.push(k); } } as never,
  }));
  const live = new LiveScreens(slots);
  for (let i = 0; i < 60; i++) live.update(1 / 60, i / 60, full, 40);
  check(drawn.length >= 35 && drawn.length <= 41, `about 40 redraws a second (${drawn.length})`);
  check(new Set(drawn).size === 10, "every screen redrawn within the second");
  check(live.byId(slots[3].spec.id)?.spec.kind === KINDS[3], "a screen found by its id (for the viewer)");
}

if (failed) {
  console.log(`${failed} check(s) failed.`);
  process.exit(1);
}
console.log("All garage screen checks passed.");
