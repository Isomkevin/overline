"use client";
/**
 * The Paddock's 3D garage (render/garage-scene.ts) at the top of the page: the stations along its foot, a walk toggle,
 * each of the Paddock's people named over their head. A click on a person (or their name) opens their memo below; the
 * screens show the season as the Paddock has it. The scene is made in the browser only, and draws only while on screen.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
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
  { id: "composites", label: "Composites" },
  { id: "lab", label: "Oil lab" },
];

/**
 * `practice`: a practice stop to run in the garage (a new `n` starts it); `onPracticeDone` when the crew has cleared away
 */
export function GarageView({
  data,
  onPerson,
  practice,
  onPracticeDone,
  console: consoleNode,
  consoleOpen = false,
  onConsole,
  consoleTitle,
}: {
  data: GarageData;
  onPerson: (staffId: string) => void;
  practice?: { plan: ServicePlan; n: number } | null;
  onPracticeDone?: () => void;
  /** The Paddock's interface, shown over the live garage when `consoleOpen` (the garage keeps working behind it) */
  console?: ReactNode;
  consoleOpen?: boolean;
  onConsole?: (open: boolean) => void;
  consoleTitle?: string;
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
  /** The screen being watched full size (view only) */
  const [watching, setWatching] = useState<string | null>(null);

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
          onScreen: (id) => setWatching(id),
        });
        scene.current = s;
        // with an Overline Node paired, the room is lit by its own captured light (render/garage-scene useEnvironment)
        const lit = s;
        void import("@/lib/node/garage-light").then(({ garageLightFromNode }) => garageLightFromNode(dataRef.current, (hdr) => (alive ? lit.useEnvironment(hdr) : Promise.resolve())));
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
  useEffect(() => {
    if (scene.current) scene.current.input = !consoleOpen;
    if (consoleOpen) {
      scene.current?.setWalk(false);
      setWalking(false);
      setWatching(null);
    }
    const key = (e: KeyboardEvent) => consoleOpen && e.key === "Escape" && !watching && onConsole?.(false);
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [consoleOpen, watching, onConsole]);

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
    <div
      ref={wrap}
      className={cx(
        "overflow-hidden bg-[#15171b]",
        consoleOpen ? "fixed inset-0 z-[60] h-[100dvh] w-screen" : "relative h-[min(62vh,640px)] min-h-[360px] w-full rounded-lc-card border border-lc-line"
      )}
    >
      <canvas ref={canvas} className="block h-full w-full touch-none" aria-label="The team's garage in 3D" />
      {consoleOpen && (
        // the Paddock's interface over the garage: a dark veil, very slightly see-through, the garage at work behind it
        <div className="absolute inset-0 z-10 flex flex-col overflow-y-auto bg-[rgba(9,10,13,0.9)] backdrop-blur-[3px]">
          <div className="sticky top-0 z-10 flex items-center gap-3 border-b border-white/10 bg-[rgba(9,10,13,0.82)] px-5 py-3 backdrop-blur-sm">
            <button
              onClick={() => onConsole?.(false)}
              className="rounded-md border border-white/20 bg-black/40 px-3 py-1.5 text-[13px] font-semibold text-white transition-colors hover:border-lc-player"
            >
              ← Back to the garage
            </button>
            <span className="lc-h3 m-0 truncate text-white">The Paddock{consoleTitle ? ` · ${consoleTitle}` : ""}</span>
            <span className="ms-auto text-[12px] text-white/55">The garage works on behind</span>
          </div>
          <div className="flex min-h-0 flex-1 flex-col gap-5 p-5">{consoleNode}</div>
        </div>
      )}
      {watching && <ScreenViewer id={watching} scene={scene.current} onClose={() => setWatching(null)} />}
      {!consoleOpen && labels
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
      {!consoleOpen && (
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
        {onConsole && (
          <button
            onClick={() => onConsole(true)}
            className="rounded-md border border-lc-player bg-black/50 px-2.5 py-1 text-[12px] font-semibold text-lc-player transition-colors hover:bg-lc-player hover:text-lc-void"
          >
            Open the Paddock
          </button>
        )}
      </div>
      )}
      {!consoleOpen && !watching && <span className="pointer-events-none absolute top-3 right-3 rounded-md bg-black/50 px-2 py-1 text-[11px] text-white/70">Click a screen to see what it runs</span>}
    </div>
  );
}

/**
 * One of the garage's screens, full size: what it runs, live and sharp (drawn again at this size by the screen's own
 * drawer), whose screen it is. View only: nothing here decides
 */
function ScreenViewer({ id, scene, onClose }: { id: string; scene: GarageScene | null; onClose: () => void }) {
  const cv = useRef<HTMLCanvasElement>(null);
  const info = scene?.screen(id) ?? null;
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      e.preventDefault();
      onClose();
    };
    window.addEventListener("keydown", key, true);
    let raf = 0;
    let last = 0;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (now - last < 1000 / 20) return;
      last = now;
      const c = cv.current;
      const g = c?.getContext("2d");
      const live = scene?.screen(id);
      if (c && g && live) live.draw(g, c.width, c.height);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", key, true);
    };
  }, [id, scene, onClose]);
  if (!info) return null;
  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/70 p-4 backdrop-blur-[2px]" onClick={onClose} role="dialog" aria-label={info.spec.title}>
      <div className="flex max-h-full w-[min(1100px,100%)] flex-col overflow-hidden rounded-lc-card border border-white/15 bg-[#0a0d13] shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3 border-b border-white/10 px-4 py-2.5">
          <span className="size-2 animate-pulse rounded-full bg-[#5cff7a]" />
          <span className="truncate text-[14px] font-bold text-white">{info.spec.title}</span>
          <span className="truncate text-[12px] text-white/60">· {info.spec.owner}&apos;s screen</span>
          <span className="ms-auto rounded border border-white/20 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-white/60 uppercase">View only</span>
          <button onClick={onClose} className="rounded-md border border-white/20 px-2 py-0.5 text-[12px] font-semibold text-white hover:border-lc-player" aria-label="Close">
            Close
          </button>
        </div>
        <canvas ref={cv} width={1280} height={info.spec.kind === "driver" ? 750 : 720} className="mx-auto block h-auto max-h-[72vh] w-auto max-w-full" />
      </div>
    </div>
  );
}
