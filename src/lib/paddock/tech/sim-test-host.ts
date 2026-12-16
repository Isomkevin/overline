/**
 * The page's side of the Paddock's simulator (sim-test.worker.ts): one test at a time, queued, each answered once,
 * never thrown. A browser without module workers simply has no simulator button.
 */
import type { CarPerformanceSpec } from "@/lib/sim/performance-spec";
import type { SimTestReply, SimTestRequest } from "./sim-test.worker";

export interface SimTest {
  state: "running" | "done" | "error";
  deltaS: number | null;
  trapKmh: number | null;
  error?: string;
  /** The circuit it ran on */
  trackId?: string;
}

const TIMEOUT_MS = 4 * 60_000;

export class SimTestHost {
  private worker: Worker | null = null;
  private queue: { req: SimTestRequest; done: (r: SimTest) => void }[] = [];
  private running = false;

  static available(): boolean {
    return typeof Worker !== "undefined";
  }

  private ensure(): Worker | null {
    if (this.worker) return this.worker;
    try {
      // The bundler finds the worker's code by this exact `new Worker(new URL(...))` form
      this.worker = new Worker(new URL("./sim-test.worker.ts", import.meta.url), { type: "module", name: "overline-paddock-sim" });
    } catch {
      return null;
    }
    return this.worker;
  }

  run(req: Omit<SimTestRequest, "id">, done: (r: SimTest) => void): void {
    this.queue.push({ req: { ...req, id: Math.random().toString(36).slice(2) }, done });
    this.next();
  }

  private next(): void {
    if (this.running) return;
    const job = this.queue.shift();
    if (!job) return;
    const w = this.ensure();
    if (!w) return job.done({ state: "error", deltaS: null, trapKmh: null, error: "no worker in this browser" });
    this.running = true;
    const finish = (r: SimTest) => {
      clearTimeout(timer);
      w.onmessage = null;
      w.onerror = null;
      this.running = false;
      job.done(r);
      this.next();
    };
    const timer = setTimeout(() => {
      this.stop();
      finish({ state: "error", deltaS: null, trapKmh: null, error: "too slow" });
    }, TIMEOUT_MS);
    w.onmessage = (e: MessageEvent<SimTestReply>) => {
      const m = e.data;
      if (m.id !== job.req.id) return;
      if (m.type === "error") finish({ state: "error", deltaS: null, trapKmh: null, error: m.message });
      else finish({ state: "done", deltaS: (m.afterMs - m.beforeMs) / 1000, trapKmh: m.trapAfter - m.trapBefore, trackId: m.trackId });
    };
    w.onerror = (e) => {
      this.stop();
      finish({ state: "error", deltaS: null, trapKmh: null, error: e.message || "the worker failed" });
    };
    w.postMessage(job.req);
  }

  stop(): void {
    this.worker?.terminate();
    this.worker = null;
  }
}

export type { CarPerformanceSpec };
