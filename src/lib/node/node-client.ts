/**
 * The game's side of Overline Node (overline-node/, protocol in ./protocol.ts): a machine with a GPU, the player's own or
 * a rented one, paired once with a six-digit code. With a node paired:
 *
 * - the booth speaks in the neural voice from the node (fast on any computer), and its library is made ahead there;
 * - the race's lighting bake runs on the node and is kept there, so a circuit's light is ready when it loads;
 * - the team garage is lit by its own reflections, captured at full quality in the node's browser;
 * - a race can be streamed from the node (/stream).
 *
 * Nothing the node does changes a race's result: it changes how the race looks and sounds, and where it is drawn.
 * Without a node, all of it falls back to what this computer does alone.
 */
import { NODE_DEFAULT_PORT, NODE_PROTOCOL, type NodeCapabilities, type NodeJob, type NodeJobKind } from "./protocol";

const KEY = "overline.node";

export interface NodeConnection {
  url: string;
  key: string;
  name: string;
  pairedAt: number;
}

export type NodeState = "off" | "checking" | "ready" | "unreachable" | "unpaired";

type Listener = () => void;
const listeners = new Set<Listener>();
let caps: NodeCapabilities | null = null;
let state: NodeState = "off";
let checkedAt = 0;
let checking: Promise<NodeCapabilities | null> | null = null;

export function onNodeChange(fn: Listener): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function changed(): void {
  for (const l of listeners) l();
}

/** The address a node is usually at, when the player hasn't said */
export const DEFAULT_NODE_URL = `http://localhost:${NODE_DEFAULT_PORT}`;

export function normaliseNodeUrl(raw: string): string {
  let u = raw.trim();
  if (!u) return "";
  if (!/^https?:\/\//i.test(u)) u = `http://${u}`;
  try {
    const p = new URL(u);
    if (!p.port && p.protocol === "http:" && !/\.\w{2,}$/.test(p.hostname)) p.port = String(NODE_DEFAULT_PORT);
    return p.origin;
  } catch {
    return "";
  }
}

export function nodeConnection(): NodeConnection | null {
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(KEY) : null;
    const v = raw ? (JSON.parse(raw) as Partial<NodeConnection>) : null;
    return v && typeof v.url === "string" && typeof v.key === "string" ? { name: "Overline Node", pairedAt: 0, ...v } as NodeConnection : null;
  } catch {
    return null;
  }
}

function keep(c: NodeConnection | null): void {
  try {
    if (c) localStorage.setItem(KEY, JSON.stringify(c));
    else localStorage.removeItem(KEY);
  } catch {
    /* storage refused: paired for this session */
  }
}

/** The node's status as last checked */
export function nodeStatus(): { state: NodeState; capabilities: NodeCapabilities | null; connection: NodeConnection | null } {
  return { state, capabilities: caps, connection: nodeConnection() };
}

/** Does the paired node do `kind` (as last checked)? */
export function nodeDoes(kind: NodeJobKind | "voice" | "stream"): boolean {
  if (state !== "ready" || !caps) return false;
  if (kind === "voice") return !!caps.voice;
  if (kind === "stream") return caps.stream;
  return caps.kinds.includes(kind);
}

async function call<T>(path: string, init: RequestInit & { timeout?: number } = {}, conn = nodeConnection()): Promise<T> {
  if (!conn) throw new Error("no node paired");
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), init.timeout ?? 15000);
  try {
    const res = await fetch(`${conn.url}${path}`, {
      ...init,
      signal: ctl.signal,
      headers: { authorization: `Bearer ${conn.key}`, ...(init.body && typeof init.body === "string" ? { "content-type": "application/json" } : {}), ...(init.headers ?? {}) },
    });
    if (res.status === 401) {
      state = "unpaired";
      changed();
    }
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      throw new Error(body?.error?.message ?? `the node answered ${res.status}`);
    }
    const type = res.headers.get("content-type") ?? "";
    return (type.includes("json") ? await res.json() : await res.arrayBuffer()) as T;
  } finally {
    clearTimeout(t);
  }
}

/** What a node at `url` is, without pairing (null: nothing there that speaks the protocol) */
export async function probeNode(url: string, timeout = 2500): Promise<NodeCapabilities | null> {
  const base = normaliseNodeUrl(url);
  if (!base) return null;
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeout);
  try {
    const res = await fetch(`${base}/v1/node/capabilities`, { signal: ctl.signal });
    if (!res.ok) return null;
    const c = (await res.json()) as NodeCapabilities;
    return c?.protocol === NODE_PROTOCOL ? c : null;
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

/** Checks the paired node (at most every `maxAge` ms unless forced): its capabilities, and whether it still knows us */
export function checkNode(force = false, maxAge = 30000): Promise<NodeCapabilities | null> {
  const conn = nodeConnection();
  if (!conn) {
    if (state !== "off") {
      state = "off";
      caps = null;
      changed();
    }
    return Promise.resolve(null);
  }
  if (!force && checking) return checking;
  if (!force && state === "ready" && Date.now() - checkedAt < maxAge) return Promise.resolve(caps);
  if (state === "off") {
    state = "checking";
    changed();
  }
  checking = (async () => {
    const c = await probeNode(conn.url);
    checkedAt = Date.now();
    if (!c) {
      state = "unreachable";
      caps = null;
    } else {
      caps = c;
      // a cheap authenticated call: does the node still know this game's key?
      try {
        await call("/v1/node/jobs/none", {}, conn);
        state = "ready";
      } catch (e) {
        state = /pair/i.test(String((e as Error).message)) || state === "unpaired" ? "unpaired" : "ready";
      }
    }
    checking = null;
    changed();
    return state === "ready" ? caps : null;
  })();
  return checking;
}

/** Pairs this game with the node at `url` using the code it shows */
export async function pairNode(url: string, code: string): Promise<NodeCapabilities> {
  const base = normaliseNodeUrl(url);
  if (!base) throw new Error("that is not an address");
  const found = await probeNode(base, 4000);
  if (!found) throw new Error(`no Overline Node answers at ${base}`);
  const res = await fetch(`${base}/v1/node/pair`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ code: code.replace(/\D/g, ""), client: `Overline in ${typeof navigator !== "undefined" ? navigator.userAgent.slice(0, 60) : "a browser"}` }),
  });
  const body = (await res.json().catch(() => ({}))) as { key?: string; capabilities?: NodeCapabilities; error?: { message?: string } };
  if (!res.ok || !body.key) throw new Error(body.error?.message ?? `the node answered ${res.status}`);
  keep({ url: base, key: body.key, name: body.capabilities?.name ?? found.name, pairedAt: Date.now() });
  caps = body.capabilities ?? found;
  state = "ready";
  checkedAt = Date.now();
  changed();
  return caps;
}

export function forgetNode(): void {
  keep(null);
  caps = null;
  state = "off";
  changed();
}

/** Starts a job (JSON input, or a packed binary input), answered from the node's cache when it made the same before */
export function submitJob(kind: NodeJobKind, input: unknown, key?: string): Promise<NodeJob> {
  if (input instanceof Uint8Array) {
    const q = new URLSearchParams({ kind, ...(key ? { cachekey: key } : {}) });
    return call<NodeJob>(`/v1/node/jobs?${q}`, { method: "POST", body: input as unknown as BodyInit, headers: { "content-type": "application/octet-stream" }, timeout: 120000 });
  }
  return call<NodeJob>("/v1/node/jobs", { method: "POST", body: JSON.stringify({ kind, key, input }) });
}

/** A job the node made before under `key`, else null */
export async function cachedJob(kind: NodeJobKind, key: string): Promise<NodeJob | null> {
  try {
    return await call<NodeJob>(`/v1/node/cache/${kind}/${encodeURIComponent(key)}`);
  } catch {
    return null;
  }
}

/** Waits for a job, polling (calls `progress` as it goes); throws if it fails */
export async function waitJob(job: NodeJob, progress?: (p: number) => void, timeoutMs = 600000): Promise<NodeJob> {
  const until = Date.now() + timeoutMs;
  let j = job;
  let delay = 250;
  while (j.status === "queued" || j.status === "running") {
    if (Date.now() > until) throw new Error("the node took too long");
    await new Promise((r) => setTimeout(r, delay));
    delay = Math.min(2000, delay * 1.5);
    j = await call<NodeJob>(`/v1/node/jobs/${j.id}`);
    progress?.(j.progress);
  }
  if (j.status === "failed") throw new Error(j.error ?? "the node's job failed");
  return j;
}

export function fetchFile(sha256: string): Promise<ArrayBuffer> {
  return call<ArrayBuffer>(`/v1/node/files/${sha256}`, { timeout: 120000 });
}

/** Runs a job end to end: the cached result when there is one, else made now. Returns the job and its first file */
export async function runJob(kind: NodeJobKind, input: unknown, key?: string, progress?: (p: number) => void, timeoutMs?: number): Promise<{ job: NodeJob; file: ArrayBuffer }> {
  const hit = key ? await cachedJob(kind, key) : null;
  const job = hit ?? (await waitJob(await submitJob(kind, input, key), progress, timeoutMs));
  const f = job.result?.files[0];
  if (!f) throw new Error("the job made no file");
  return { job, file: await fetchFile(f.sha256) };
}

/** The node's speech endpoint, for the booth (null when no node with a voice is ready) */
export function nodeSpeechBase(): { url: string; key: string } | null {
  const c = nodeConnection();
  return c && nodeDoes("voice") ? { url: c.url, key: c.key } : null;
}
