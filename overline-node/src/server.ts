/**
 * Overline Node's HTTP server (protocol `overline-node/1`, src/lib/node/protocol.ts) and its MCP tools. Built as a
 * function so the verify suite can run a node in-process with stand-in engines.
 *
 * Pairing: the node shows a six-digit code (new every ten minutes, and on demand); a game that sends it gets a key, kept
 * by the node as a hash. Every request but the capabilities and the pairing itself needs that key. Requests from a
 * browser are allowed from any origin (CORS), since the key is what admits them.
 */
import { randomInt } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { cpus } from "node:os";
import { NODE_PROTOCOL, type NodeCapabilities, type NodeJobKind } from "../../src/lib/node/protocol";
import { Jobs, type Engine } from "./jobs";
import { Store } from "./store";
import { Streams } from "./stream";

export const NODE_VERSION = "1.0.0";

export interface NodeOptions {
  port?: number;
  host?: string;
  name?: string;
  store?: Store;
  engines: Partial<Record<NodeJobKind, Engine>>;
  /** `/v1/audio/speech` */
  speech?: (body: { input?: string; voice?: string; speed?: number }) => Promise<Uint8Array>;
  voiceInfo?: () => NodeCapabilities["voice"];
  gpu?: () => NodeCapabilities["gpu"];
  browser?: boolean;
  image?: { model: string } | null;
  streams?: boolean;
  metered?: boolean;
  models?: NodeCapabilities["models"];
  log?: (s: string) => void;
  /** A fixed pairing code (tests) */
  code?: string;
}

export interface RunningNode {
  server: Server;
  url: string;
  jobs: Jobs;
  store: Store;
  streams: Streams;
  code(): string;
  capabilities(): NodeCapabilities;
  mcp(msg: unknown): Promise<unknown>;
  close(): Promise<void>;
}

const MAX_BODY = 256 * 1024 * 1024;

class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string
  ) {
    super(message);
  }
}

function readBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let n = 0;
    req.on("data", (c: Buffer) => {
      n += c.length;
      if (n > MAX_BODY) {
        reject(new HttpError(413, "too_large", "body too large"));
        req.destroy();
      } else chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

export async function startNode(o: NodeOptions): Promise<RunningNode> {
  const log = o.log ?? ((s: string) => process.stderr.write(`[overline-node] ${s}\n`));
  const store = o.store ?? new Store();
  const jobs = new Jobs(store, o.engines, log);
  let code = o.code ?? String(randomInt(0, 1_000_000)).padStart(6, "0");
  let codeAt = Date.now();
  const freshCode = () => {
    if (!o.code && Date.now() - codeAt > 10 * 60_000) {
      code = String(randomInt(0, 1_000_000)).padStart(6, "0");
      codeAt = Date.now();
      log(`pairing code: ${code}`);
    }
    return code;
  };
  let url = "";
  const streams = new Streams(() => url, log);

  const capabilities = (): NodeCapabilities => ({
    protocol: NODE_PROTOCOL,
    name: o.name ?? "Overline Node",
    version: NODE_VERSION,
    gpu: o.gpu?.() ?? null,
    cpus: cpus().length,
    kinds: jobs.kinds(),
    voice: o.voiceInfo?.() ?? null,
    browser: !!o.browser,
    image: o.image ?? null,
    stream: !!o.streams,
    metered: !!o.metered,
    queue: jobs.queued(),
    models: o.models ?? [],
  });

  const send = (res: ServerResponse, status: number, body: unknown, type = "application/json") => {
    const buf = typeof body === "string" || body instanceof Uint8Array ? Buffer.from(body as Uint8Array) : Buffer.from(JSON.stringify(body));
    res.writeHead(status, { "content-type": type, "content-length": buf.length, "cache-control": "no-store" });
    res.end(buf);
  };

  const keyOf = (req: IncomingMessage, u: URL) => {
    const h = req.headers.authorization;
    return h?.startsWith("Bearer ") ? h.slice(7) : u.searchParams.get("key") ?? undefined;
  };

  const handle = async (req: IncomingMessage, res: ServerResponse) => {
    res.setHeader("access-control-allow-origin", req.headers.origin ?? "*");
    res.setHeader("access-control-allow-headers", "authorization, content-type");
    res.setHeader("access-control-allow-methods", "GET, POST, DELETE, OPTIONS");
    res.setHeader("access-control-max-age", "600");
    // a page on a public origin may reach a node on this machine or network (Chrome's private network access)
    res.setHeader("access-control-allow-private-network", "true");
    if (req.method === "OPTIONS") return send(res, 204, "");
    const u = new URL(req.url ?? "/", "http://node");
    const p = u.pathname;
    const authed = () => {
      if (!store.knows(keyOf(req, u))) throw new HttpError(401, "not_paired", "pair this game with the node first");
    };
    const json = async <T>() => {
      const b = await readBody(req);
      try {
        return (b.length ? JSON.parse(b.toString("utf8")) : {}) as T;
      } catch {
        throw new HttpError(400, "bad_json", "the body is not JSON");
      }
    };

    if (req.method === "GET" && p === "/v1/node/capabilities") return send(res, 200, capabilities());
    if (req.method === "GET" && (p === "/" || p === "/v1/node")) return send(res, 200, `Overline Node ${NODE_VERSION} (${NODE_PROTOCOL}). Pair the game with the code this node shows.\n`, "text/plain");
    if (req.method === "POST" && p === "/v1/node/pair") {
      const b = await json<{ code?: string; client?: string }>();
      if (String(b.code ?? "").trim() !== freshCode()) throw new HttpError(403, "wrong_code", "that is not the code this node shows");
      const key = store.addKey(String(b.client ?? "a game"));
      log(`paired: ${String(b.client ?? "a game").slice(0, 60)}`);
      return send(res, 201, { key, capabilities: capabilities() });
    }
    if (p === "/mcp" && req.method === "POST") {
      authed();
      const reply = await mcp(await json());
      return reply === null ? send(res, 202, "") : send(res, 200, reply);
    }

    // the stream host (the node's own browser) signs with its session's key, not a pairing key
    const hostM = /^\/v1\/node\/stream\/([\w-]+)\/(offer|answer)$/.exec(p);
    if (hostM && u.searchParams.has("hostkey")) {
      const s = streams.hostAllowed(hostM[1], u.searchParams.get("hostkey"));
      if (!s) throw new HttpError(403, "not_host", "not this stream's host");
      if (req.method === "POST" && hostM[2] === "offer") {
        streams.setOffer(s, String((await json<{ sdp?: string }>()).sdp ?? ""));
        return send(res, 200, { ok: true });
      }
      if (req.method === "GET" && hostM[2] === "answer") return send(res, 200, { answer: s.answer ?? null, status: s.status, iceServers: s.iceServers });
    }

    authed();
    if (req.method === "POST" && p === "/v1/audio/speech") {
      if (!o.speech) throw new HttpError(404, "no_voice", "this node has no voice");
      return send(res, 200, await o.speech(await json()), "audio/wav");
    }
    if (req.method === "POST" && p === "/v1/node/jobs") {
      const kind = (u.searchParams.get("kind") ?? "") as NodeJobKind;
      if (kind) {
        // a packed binary input
        const body = await readBody(req);
        return send(res, 202, jobs.submit(kind, new Uint8Array(body), u.searchParams.get("cachekey") ?? undefined));
      }
      const b = await json<{ kind?: NodeJobKind; key?: string; input?: unknown }>();
      if (!b.kind) throw new HttpError(400, "no_kind", "a job needs a kind");
      return send(res, 202, jobs.submit(b.kind, b.input, b.key));
    }
    const jm = /^\/v1\/node\/jobs\/([\w-]+)$/.exec(p);
    if (req.method === "GET" && jm) {
      const j = store.job(jm[1]);
      if (!j) throw new HttpError(404, "no_job", "no such job");
      return send(res, 200, j);
    }
    const cm = /^\/v1\/node\/cache\/([\w.]+)\/([\w.:-]+)$/.exec(p);
    if (req.method === "GET" && cm) {
      const j = store.cached(cm[1], cm[2]);
      if (!j) throw new HttpError(404, "not_cached", "not made yet");
      return send(res, 200, { ...j, cached: true });
    }
    const fm = /^\/v1\/node\/files\/([0-9a-f]{64})$/.exec(p);
    if (req.method === "GET" && fm) {
      const f = store.readFile(fm[1]);
      if (!f) throw new HttpError(404, "no_file", "no such file");
      return send(res, 200, new Uint8Array(f), "application/octet-stream");
    }
    if (req.method === "POST" && p === "/v1/node/stream") {
      if (!o.streams) throw new HttpError(404, "no_stream", "this node does not stream");
      const b = await json<{ url?: string; storage?: Record<string, string>; width?: number; height?: number }>();
      const storage: Record<string, string> = {};
      let bytes = 0;
      for (const [k, v] of Object.entries(b.storage ?? {})) {
        if (typeof v !== "string" || !/^(bugesera|overline|lc|librecorsa)[.\w:-]*$/i.test(k) || /token|account|sync|auth|session/i.test(k)) continue;
        bytes += v.length;
        if (bytes > 4_000_000) break;
        storage[k] = v;
      }
      return send(res, 201, await streams.open(String(b.url ?? ""), storage, b.width, b.height));
    }
    const sm = /^\/v1\/node\/stream\/([\w-]+)(?:\/(answer))?$/.exec(p);
    if (sm) {
      const s = streams.get(sm[1]);
      if (!s) throw new HttpError(404, "no_stream", "no such stream");
      if (req.method === "GET" && !sm[2]) return send(res, 200, streams.view(s));
      if (req.method === "POST" && sm[2] === "answer") {
        streams.setAnswer(s, String((await json<{ sdp?: string }>()).sdp ?? ""));
        return send(res, 200, streams.view(s));
      }
      if (req.method === "DELETE" && !sm[2]) {
        await streams.end(s.id);
        return send(res, 200, { ended: true });
      }
    }
    throw new HttpError(404, "not_found", "no such endpoint");
  };

  // ── MCP (JSON-RPC 2.0): tools for AI agents ──
  const TOOLS = [
    { name: "node_status", description: "What this Overline Node is and can do: GPU, job kinds, voice, browser, queue.", inputSchema: { type: "object", properties: {} } },
    { name: "list_jobs", description: "The node's recent jobs (kind, status, progress, files).", inputSchema: { type: "object", properties: { limit: { type: "number" } } } },
    { name: "get_job", description: "One job by id.", inputSchema: { type: "object", properties: { id: { type: "string" } }, required: ["id"] } },
    {
      name: "voice_lines",
      description: "Make spoken lines in Kokoro's voices (the game's commentary voices: bf_emma, bm_george and others). Returns a job; its file holds every line's audio.",
      inputSchema: { type: "object", properties: { lines: { type: "array", items: { type: "string" } }, voice: { type: "string" }, speed: { type: "number" } }, required: ["lines"] },
    },
    {
      name: "bake_garage",
      description: "Capture the team garage's reflections and light at full quality in the node's browser, for the game at `origin` (e.g. http://localhost:3000). Returns a job whose file is an HDR environment map.",
      inputSchema: { type: "object", properties: { origin: { type: "string" }, colour: { type: "string" }, number: { type: "string" }, size: { type: "number" } }, required: ["origin"] },
    },
    {
      name: "forge_image",
      description: "Make an image with the node's image model (invented brands only): a partner board, a poster or a texture.",
      inputSchema: { type: "object", properties: { prompt: { type: "string" }, purpose: { type: "string", enum: ["partner-board", "poster", "texture"] }, width: { type: "number" }, height: { type: "number" } }, required: ["prompt"] },
    },
    { name: "pairing_code", description: "The code a game types to pair with this node.", inputSchema: { type: "object", properties: {} } },
  ];

  const text = (v: unknown) => ({ content: [{ type: "text", text: typeof v === "string" ? v : JSON.stringify(v, null, 2) }] });
  const callTool = async (name: string, a: Record<string, unknown>) => {
    switch (name) {
      case "node_status":
        return text(capabilities());
      case "list_jobs":
        return text(store.allJobs().slice(0, Math.max(1, Math.min(100, Number(a.limit ?? 20)))));
      case "get_job": {
        const j = store.job(String(a.id ?? ""));
        return j ? text(j) : { ...text("no such job"), isError: true };
      }
      case "voice_lines": {
        const lines = (Array.isArray(a.lines) ? a.lines : []).map(String).filter(Boolean);
        const job = jobs.submit("voice.batch", { items: lines.map((t) => ({ text: t, voice: String(a.voice ?? "bf_emma"), speed: Number(a.speed ?? 1) })) });
        return text(job);
      }
      case "bake_garage":
        return text(jobs.submit("bake.environment", { origin: String(a.origin ?? ""), scene: "garage", kit: { colour: String(a.colour ?? "#ccff00"), number: String(a.number ?? "01") }, size: Number(a.size ?? 2048) }));
      case "forge_image":
        return text(jobs.submit("forge.image", { prompt: String(a.prompt ?? ""), purpose: (a.purpose as string) ?? "texture", width: Number(a.width ?? 1024), height: Number(a.height ?? 1024) }));
      case "pairing_code":
        return text(`Pairing code: ${freshCode()}`);
    }
    return { ...text(`unknown tool ${name}`), isError: true };
  };

  async function mcp(msg: unknown): Promise<unknown> {
    const m = msg as { jsonrpc?: string; id?: number | string | null; method?: string; params?: Record<string, unknown> };
    const reply = (result: unknown) => ({ jsonrpc: "2.0", id: m.id ?? null, result });
    const fail = (code: number, message: string) => ({ jsonrpc: "2.0", id: m.id ?? null, error: { code, message } });
    if (m.id === undefined) return null; // a notification
    try {
      switch (m.method) {
        case "initialize":
          return reply({ protocolVersion: String(m.params?.protocolVersion ?? "2025-06-18"), capabilities: { tools: {} }, serverInfo: { name: "overline-node", version: NODE_VERSION } });
        case "ping":
          return reply({});
        case "tools/list":
          return reply({ tools: TOOLS });
        case "tools/call":
          return reply(await callTool(String(m.params?.name ?? ""), (m.params?.arguments as Record<string, unknown>) ?? {}));
      }
      return fail(-32601, `no method ${m.method}`);
    } catch (e) {
      return reply({ ...text(String((e as Error)?.message ?? e)), isError: true });
    }
  }

  const server = createServer((req, res) => {
    handle(req, res).catch((e: unknown) => {
      const err = e as { status?: number; code?: string; message?: string };
      const status = err instanceof HttpError ? err.status : typeof err.status === "number" ? err.status : 500;
      if (status >= 500) log(`error: ${err.message}`);
      if (!res.headersSent) send(res, status, { error: { code: err.code ?? "error", message: String(err.message ?? e).slice(0, 300) } });
      else res.end();
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(o.port ?? 7717, o.host ?? "0.0.0.0", () => resolve());
  });
  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : (o.port ?? 7717);
  url = `http://127.0.0.1:${port}`;

  return {
    server,
    url,
    jobs,
    store,
    streams,
    code: freshCode,
    capabilities,
    mcp,
    async close() {
      await streams.endAll();
      await new Promise<void>((r) => server.close(() => r()));
    },
  };
}
