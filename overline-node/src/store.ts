/**
 * The node's disk: content-addressed files (by SHA-256), the jobs it has made (so a job asked again with the same key is
 * answered at once), and the keys of the games paired with it (hashes only). Everything under one folder,
 * OVERLINE_NODE_HOME or ~/.overline-node.
 */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { NodeFile, NodeJob } from "../../src/lib/node/protocol";

export class Store {
  readonly dir: string;
  private jobs = new Map<string, NodeJob>();
  private byKey = new Map<string, string>();
  private keys: { hash: string; client: string; at: number }[] = [];

  constructor(dir = process.env.OVERLINE_NODE_HOME || join(homedir(), ".overline-node")) {
    this.dir = dir;
    mkdirSync(join(dir, "files"), { recursive: true });
    try {
      const saved = JSON.parse(readFileSync(join(dir, "jobs.json"), "utf8")) as NodeJob[];
      for (const j of saved) if (j.status === "done") this.remember(j);
    } catch {
      /* a new node */
    }
    try {
      this.keys = JSON.parse(readFileSync(join(dir, "keys.json"), "utf8"));
    } catch {
      this.keys = [];
    }
  }

  // ── Files ──

  putFile(name: string, type: string, bytes: Uint8Array): NodeFile {
    const sha256 = createHash("sha256").update(bytes).digest("hex");
    const path = join(this.dir, "files", sha256);
    if (!existsSync(path)) {
      writeFileSync(`${path}.tmp`, bytes);
      renameSync(`${path}.tmp`, path);
    }
    return { name, sha256, bytes: bytes.byteLength, type, url: `/v1/node/files/${sha256}` };
  }

  readFile(sha256: string): Buffer | null {
    if (!/^[0-9a-f]{64}$/.test(sha256)) return null;
    const path = join(this.dir, "files", sha256);
    return existsSync(path) ? readFileSync(path) : null;
  }

  // ── Jobs ──

  remember(job: NodeJob): void {
    this.jobs.set(job.id, job);
    if (job.key) this.byKey.set(`${job.kind}|${job.key}`, job.id);
  }

  job(id: string): NodeJob | undefined {
    return this.jobs.get(id);
  }

  cached(kind: string, key: string): NodeJob | undefined {
    const id = this.byKey.get(`${kind}|${key}`);
    const j = id ? this.jobs.get(id) : undefined;
    return j && j.status !== "failed" ? j : undefined;
  }

  allJobs(): NodeJob[] {
    return [...this.jobs.values()].sort((a, b) => b.createdAt - a.createdAt);
  }

  saveJobs(): void {
    const done = this.allJobs().filter((j) => j.status === "done").slice(0, 2000);
    writeFileSync(join(this.dir, "jobs.json"), JSON.stringify(done));
  }

  // ── Pairing ──

  /** A new key for a paired game: shown once, kept as a hash */
  addKey(client: string): string {
    const key = `ovn_${randomBytes(24).toString("base64url")}`;
    this.keys.push({ hash: hash(key), client: client.slice(0, 80), at: Date.now() });
    writeFileSync(join(this.dir, "keys.json"), JSON.stringify(this.keys));
    return key;
  }

  knows(key: string | undefined): boolean {
    if (!key) return false;
    const h = Buffer.from(hash(key));
    return this.keys.some((k) => {
      const b = Buffer.from(k.hash);
      return b.length === h.length && timingSafeEqual(b, h);
    });
  }

  clients(): { client: string; at: number }[] {
    return this.keys.map(({ client, at }) => ({ client, at }));
  }
}

const hash = (s: string) => createHash("sha256").update(s).digest("hex");
