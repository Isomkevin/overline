/**
 * The node's job queue: one job of each kind at a time (a GPU does one bake at a time well), jobs of different kinds side
 * by side. A job with a key that was made before is answered from the store at once. Each kind's work is an engine:
 * `(input, progress) => { files, meta }`.
 */
import { randomBytes } from "node:crypto";
import type { NodeFile, NodeJob, NodeJobKind } from "../../src/lib/node/protocol";
import type { Store } from "./store";

export interface EngineOutput {
  files: { name: string; type: string; bytes: Uint8Array }[];
  meta?: Record<string, unknown>;
}

export type Engine = (input: unknown, progress: (p: number) => void) => Promise<EngineOutput>;

export class Jobs {
  private queues = new Map<NodeJobKind, { job: NodeJob; input: unknown }[]>();
  private busy = new Set<NodeJobKind>();

  constructor(
    private readonly store: Store,
    private readonly engines: Partial<Record<NodeJobKind, Engine>>,
    private readonly log: (s: string) => void = () => {}
  ) {}

  kinds(): NodeJobKind[] {
    return Object.keys(this.engines) as NodeJobKind[];
  }

  queued(): number {
    let n = 0;
    for (const q of this.queues.values()) n += q.length;
    return n + this.busy.size;
  }

  /** A job: answered from the store when its key was made before, else queued */
  submit(kind: NodeJobKind, input: unknown, key?: string): NodeJob {
    if (!this.engines[kind]) throw Object.assign(new Error(`this node does not do ${kind}`), { status: 400, code: "unsupported" });
    if (key) {
      const done = this.store.cached(kind, key);
      if (done) return { ...done, cached: done.status === "done" };
    }
    const job: NodeJob = { id: `job_${randomBytes(9).toString("base64url")}`, kind, key, status: "queued", progress: 0, createdAt: Date.now() };
    this.store.remember(job);
    const q = this.queues.get(kind) ?? [];
    q.push({ job, input });
    this.queues.set(kind, q);
    queueMicrotask(() => this.pump(kind));
    return job;
  }

  /** Waits for a job (the MCP tools and the tests use it) */
  async wait(id: string, timeoutMs = 600_000): Promise<NodeJob> {
    const t0 = Date.now();
    for (;;) {
      const j = this.store.job(id);
      if (!j) throw new Error("no such job");
      if (j.status === "done" || j.status === "failed") return j;
      if (Date.now() - t0 > timeoutMs) throw new Error("timed out");
      await new Promise((r) => setTimeout(r, 100));
    }
  }

  private async pump(kind: NodeJobKind): Promise<void> {
    if (this.busy.has(kind)) return;
    const next = this.queues.get(kind)?.shift();
    if (!next) return;
    this.busy.add(kind);
    const { job, input } = next;
    job.status = "running";
    const t0 = Date.now();
    try {
      const out = await this.engines[kind]!(input, (p) => (job.progress = Math.max(0, Math.min(1, p))));
      const files: NodeFile[] = out.files.map((f) => this.store.putFile(f.name, f.type, f.bytes));
      job.result = { files, meta: out.meta };
      job.status = "done";
      job.progress = 1;
      job.doneAt = Date.now();
      this.log(`${kind} ${job.id} done in ${((Date.now() - t0) / 1000).toFixed(1)} s (${files.length} file${files.length === 1 ? "" : "s"})`);
      this.store.saveJobs();
    } catch (e) {
      job.status = "failed";
      job.error = String((e as Error)?.message ?? e).slice(0, 500);
      this.log(`${kind} ${job.id} failed: ${job.error}`);
    } finally {
      this.busy.delete(kind);
      void this.pump(kind);
    }
  }
}
