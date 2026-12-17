/**
 * Overline Node protocol, version 1 (`overline-node/1`): how the game talks to a render and AI node, a machine with a
 * GPU (the player's own, one on their network, or a rented one) that runs `overline-node/` and lends the game its power.
 * Shared by the game (src/lib/node/node-client.ts) and the node program (overline-node/src), so both sides agree.
 *
 * A node changes only how a race looks and sounds, never the race: no job writes to the simulation, results or timing.
 * Every result is checked by the game before it is used, and every use has a fallback (the game's own way).
 *
 * Endpoints (JSON unless said; `Authorization: Bearer <key>` from pairing on all but capabilities and pair):
 *   GET  /v1/node/capabilities             → NodeCapabilities
 *   POST /v1/node/pair {code, client}      → {key}
 *   POST /v1/node/jobs {kind, key?, input} → NodeJob (a job's `key` makes it cached: the same key answers the same job)
 *   POST /v1/node/jobs?kind=…&key=…        → NodeJob (body: a packed binary input, pack.ts)
 *   GET  /v1/node/jobs/{id}                → NodeJob
 *   GET  /v1/node/cache/{kind}/{key}       → NodeJob (404 when never made)
 *   GET  /v1/node/files/{sha256}           → the file
 *   POST /v1/audio/speech                  → audio/wav (OpenAI-compatible: the game's speech engines speak it)
 *   POST /v1/node/stream {url, storage, width, height} → NodeStream; then …/offer and …/answer to connect (stream.ts)
 *   POST /mcp                              → MCP (JSON-RPC 2.0) for AI agents; the node also speaks MCP over stdio
 */

export const NODE_PROTOCOL = "overline-node/1";
export const NODE_DEFAULT_PORT = 7717;

/** What a node can be asked to do */
export type NodeJobKind = "voice.batch" | "bake.probes" | "bake.environment" | "forge.image";

export interface NodeCapabilities {
  protocol: string;
  name: string;
  version: string;
  /** The GPU the node found, if any (name and memory), and how many CPU cores it has */
  gpu: { name: string; memoryMB?: number } | null;
  cpus: number;
  kinds: NodeJobKind[];
  /** Neural speech: Kokoro's voices, on which device */
  voice: { engine: "kokoro"; device: string; voices: string[] } | null;
  /** A browser to render the game's own scenes in (environment bakes, streams) */
  browser: boolean;
  /** An image model behind an OpenAI-compatible images endpoint, if one is set up */
  image: { model: string } | null;
  stream: boolean;
  /** Paid (a cloud pool) or free (the player's own machine) */
  metered: boolean;
  queue: number;
  /** Models the node carries and their licences, so a commercial build can refuse one it may not use */
  models: { id: string; use: string; licence: string; commercial: boolean }[];
}

export type NodeJobStatus = "queued" | "running" | "done" | "failed";

export interface NodeFile {
  name: string;
  sha256: string;
  bytes: number;
  type: string;
  /** Relative to the node: GET it with the key */
  url: string;
}

export interface NodeJob {
  id: string;
  kind: NodeJobKind;
  key?: string;
  status: NodeJobStatus;
  /** 0..1 */
  progress: number;
  createdAt: number;
  doneAt?: number;
  /** The result's files, and what to know about them */
  result?: { files: NodeFile[]; meta?: Record<string, unknown> };
  error?: string;
  /** Answered from the node's cache (made before) */
  cached?: boolean;
}

/** The booth's lines made ahead: each line with its voice and speed (the game's speech cache keys) */
export interface VoiceBatchInput {
  items: { text: string; voice: string; speed: number }[];
}

/** A reflection and lighting capture of one of the game's scenes, made in the node's browser at full quality */
export interface EnvironmentBakeInput {
  /** The game's address, as the player's browser sees it (the node opens its page) */
  origin: string;
  scene: "garage";
  /** What the scene needs to look as the player's does: the team's kit, number and colour */
  kit: { colour: string; number: string; kit?: unknown };
  /** The equirectangular map's width (its height is half) */
  size?: number;
}

export interface ImageForgeInput {
  prompt: string;
  width: number;
  height: number;
  /** What the image is for (a partner board, a poster): the node may shape the prompt by it */
  purpose: "partner-board" | "poster" | "texture";
}

export interface NodeStream {
  id: string;
  status: "starting" | "offer" | "connected" | "ended" | "failed";
  /** The host's offer (SDP), once its browser has made it */
  offer?: string;
  error?: string;
  /** ICE servers the client should use (STUN, TURN) */
  iceServers: { urls: string | string[]; username?: string; credential?: string }[];
}

/** An input sent from the stream's player to the node's browser (the data channel) */
export type StreamInput =
  | { t: "key"; type: "keydown" | "keyup"; key: string; code: string }
  /** A pointer on the picture, in 0..1 of its width and height */
  | { t: "pointer"; type: "down" | "up" | "move" | "wheel"; x: number; y: number; button: number; dy?: number }
  | { t: "pad"; axes: number[]; buttons: number[]; id: string }
  | { t: "ping"; at: number };
