"use client";
/**
 * The Paddock's 3D garage (render/garage-scene.ts) at the top of the page: the stations along its foot, a walk toggle,
 * each of the Paddock's people named over their head. A click on a person (or their name) opens their memo below; the
 * screens show the season as the Paddock has it. The scene is made in the browser only, and draws only while on screen.
 */
import { useEffect, useRef, useState } from "react";
import { cx } from "@/components/ui";
import type { GarageData, GarageLabel, GarageScene } from "@/lib/render/garage-scene";
import type { ServicePlan } from "@/lib/sim/pit/pit-crew";

const STATIONS: { id: string; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "car", label: "The car" },
  { id: "engineering", label: "Engineering" },
  { id: "strategy", label: "Strategy" },
  { id: "regulations", label: "Regulations" },
  { id: "tyres", label: "Tyre bay" },
  { id: "crew", label: "Pit crew" },
  { id: "guests", label: "Guests" },
  { id: "back", label: "Back rooms" },
];

/**
 * `practice`: a practice stop to run in the garage (a new `n` starts it); `onPracticeDone` when the crew has cleared away
 */
export function GarageView({
  data,
  onPerson,
  practice,
  onPracticeDone,
}: {
  data: GarageData;
  onPerson: (staffId: string) => void;
  practice?: { plan: ServicePlan; n: number } | null;
  onPracticeDone?: () => void;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<GarageScene | null>(null);
  const dataRef = useRef(data);
  dataRef.current = data;
  const personRef = useRef(onPerson);
  personRef.current = onPerson;
  const [station, setStation] = useState("overview");
  const [walking, setWalking] = useState(false);
  const [labels, setLabels] = useState<GarageLabel[]>([]);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    let s: GarageScene | null = null;
    let io: IntersectionObserver | null = null;
    let ro: ResizeObserver | null = null;
    let tick = 0;
    let vis: (() => void) | null = null;
    import("@/lib/render/garage-scene")
      .then(({ GarageScene }) => {
        if (!alive || !canvas.current || !wrap.current) return;
        s = new GarageScene(canvas.current, dataRef.current, {
          onPerson: (id) => personRef.current(id),
          onStation: (id) => setStation(id),
        });
        scene.current = s;
        const size = () => {
          const r = wrap.current!.getBoundingClientRect();
          s!.resize(Math.max(1, r.width), Math.max(1, r.height));
        };
        size();
        ro = new ResizeObserver(size);
        ro.observe(wrap.current);
        const visible = { on: true, shown: true };
        const run = () => (visible.on && visible.shown ? s!.start() : s!.stop());
        io = new IntersectionObserver(([e]) => {
          visible.on = e.isIntersecting;
          run();
        });
        io.observe(wrap.current);
        vis = () => {
          visible.shown = document.visibilityState === "visible";
          run();
        };
        document.addEventListener("visibilitychange", vis);
        run();
        // the names over the people's heads, a few times a second
        tick = window.setInterval(() => {
          if (!s) return;
          setLabels(s.labels());
          setWalking(s.isWalking);
        }, 120);
      })
      .catch(() => setFailed(true));
    return () => {
      alive = false;
      clearInterval(tick);
      if (vis) document.removeEventListener("visibilitychange", vis);
      io?.disconnect();
      ro?.disconnect();
      s?.dispose();
      scene.current = null;
    };
  }, []);

  useEffect(() => {
    scene.current?.setData(data);
  }, [data]);

  const doneRef = useRef(onPracticeDone);
  doneRef.current = onPracticeDone;
  const [running, setRunning] = useState<ServicePlan | null>(null);
  useEffect(() => {
    if (!practice || !scene.current) return;
    setStation("crew");
    setRunning(practice.plan);
    void scene.current.practice(practice.plan).then(() => {
      setRunning(null);
      doneRef.current?.();
    });
  }, [practice?.n]); // eslint-disable-line react-hooks/exhaustive-deps

  if (failed) return null;
  return (
    <div ref={wrap} className="relative h-[min(62vh,640px)] min-h-[360px] w-full overflow-hidden rounded-lc-card border border-lc-line bg-[#15171b]">
      <canvas ref={canvas} className="block h-full w-full touch-none" aria-label="The team's garage in 3D" />
      {labels
        .filter((l) => l.visible)
        .map((l) => (
          <button
            key={l.id}
            onClick={() => {
              onPerson(l.id);
              const st = { td: "engineering", strategist: "strategy", loophole: "regulations" }[l.id];
              if (st) scene.current?.goTo(st);
            }}
            className="absolute -translate-x-1/2 -translate-y-full rounded-md border border-white/15 bg-black/65 px-2 py-1 text-left backdrop-blur-sm transition-colors hover:border-[var(--lc-player,#ccff00)]"
            style={{ left: l.x, top: l.y }}
          >
            <span className="block text-[12px] font-bold leading-tight text-white">{l.text}</span>
            <span className="block text-[10px] leading-tight text-white/70">{l.sub}</span>
          </button>
        ))}
      {running && (
        <div role="status" className="absolute top-3 left-3 rounded-md border border-white/15 bg-black/70 px-3 py-2 text-white backdrop-blur-sm">
          <span className="block text-[11px] font-semibold tracking-wide text-white/70 uppercase">Practice stop</span>
          <span className="lc-data block text-[22px] leading-tight font-bold">{running.releaseS.toFixed(2)} s</span>
          {running.error && <span className="block text-[11px] text-[#ff8a80]">{running.error.kind.replace("-", " ")}</span>}
        </div>
      )}
      <div className="absolute inset-x-0 bottom-0 flex flex-wrap items-center gap-1.5 bg-gradient-to-t from-black/75 to-transparent p-3 pt-8">
        {STATIONS.map((st) => (
          <button
            key={st.id}
            onClick={() => {
              scene.current?.goTo(st.id);
              setStation(st.id);
            }}
            className={cx(
              "rounded-md border px-2.5 py-1 text-[12px] font-semibold transition-colors",
              !walking && station === st.id ? "border-lc-player bg-lc-player text-lc-void" : "border-white/20 bg-black/40 text-white hover:border-white/50"
            )}
          >
            {st.label}
          </button>
        ))}
        <button
          onClick={() => {
            scene.current?.setWalk(!walking);
            setWalking(!walking);
          }}
          className={cx(
            "ms-auto rounded-md border px-2.5 py-1 text-[12px] font-semibold transition-colors",
            walking ? "border-lc-player bg-lc-player text-lc-void" : "border-white/20 bg-black/40 text-white hover:border-white/50"
          )}
        >
          {walking ? "Walking · WASD, drag to look" : "Walk"}
        </button>
      </div>
    </div>
  );
}
