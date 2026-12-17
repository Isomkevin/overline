/**
 * Overline Node: lends the game a machine's GPU and AI. Run it on the computer with the graphics card:
 *
 *   npm run node                 the node on port 7717 (OVERLINE_NODE_PORT); it prints the pairing code
 *   npm run node -- --mcp        also MCP over stdio, for an AI agent that starts it (Claude Desktop and the like)
 *
 * Then in the game: Settings > Display > Render node: its address (http://<this machine>:7717) and the code.
 * See overline-node/README.md for what it does and every setting.
 */
import { createInterface } from "node:readline";
import { closeBrowser, gpuName, hasBrowser } from "./browser";
import { environmentEngine } from "./engines/environment";
import { imageBackend, imageEngine } from "./engines/image";
import { probesEngine } from "./engines/probes";
import { Voice } from "./engines/voice";
import type { Engine } from "./jobs";
import { NODE_VERSION, startNode } from "./server";
import type { NodeJobKind } from "../../src/lib/node/protocol";

const mcpStdio = process.argv.includes("--mcp");
// stdout carries MCP when --mcp; everything else goes to stderr
const log = (s: string) => process.stderr.write(`[overline-node] ${s}\n`);

async function main() {
  const voice = new Voice(log);
  const browser = hasBrowser();
  const backend = imageBackend();
  const engines: Partial<Record<NodeJobKind, Engine>> = {
    "voice.batch": voice.engine(),
    "bake.probes": probesEngine(),
  };
  if (browser) engines["bake.environment"] = environmentEngine(log);
  const img = imageEngine(backend);
  if (img) engines["forge.image"] = img;
  let gpu: string | null = null;
  const node = await startNode({
    port: Number(process.env.OVERLINE_NODE_PORT ?? 7717),
    host: process.env.OVERLINE_NODE_HOST ?? "0.0.0.0",
    name: process.env.OVERLINE_NODE_NAME ?? "Overline Node",
    engines,
    speech: (b) => voice.speech(b),
    voiceInfo: () => ({ engine: "kokoro", device: voice.device, voices: voice.voices }),
    gpu: () => (gpu ? { name: gpu } : null),
    browser,
    image: backend ? { model: backend.model } : null,
    streams: browser,
    metered: process.env.OVERLINE_NODE_METERED === "1",
    models: [
      { id: "Kokoro-82M", use: "speech", licence: "Apache-2.0", commercial: true },
      ...(backend ? [{ id: backend.model, use: "images", licence: process.env.OVERLINE_NODE_IMAGE_LICENCE ?? "unknown", commercial: process.env.OVERLINE_NODE_IMAGE_COMMERCIAL === "1" }] : []),
    ],
    log,
  });
  log(`Overline Node ${NODE_VERSION} on ${node.url} (and this machine's network addresses), port ${new URL(node.url).port}`);
  log(`pairing code: ${node.code()}  (type it in the game: Settings > Display > Render node)`);
  log(`does: ${node.jobs.kinds().join(", ")}${browser ? ", streams" : ""}; speech at /v1/audio/speech`);
  if (!browser) log("no Chrome found: environment bakes and streams are off (set OVERLINE_NODE_CHROME)");
  if (!backend) log("no image model set up: forge.image is off (set OVERLINE_NODE_IMAGE_URL)");
  // what the node runs on, once (the browser's view of the GPU), and the voice model loaded ahead
  if (browser)
    gpuName().then((n) => {
      if (!n) return;
      // a software renderer is not a GPU: say so, and do not offer it as one
      if (/llvmpipe|swiftshader|software|basic render/i.test(n)) log(`no GPU: the browser renders in software (${n.slice(0, 60)})`);
      else log(`GPU: ${(gpu = n)}`);
    });
  if (process.env.OVERLINE_NODE_PRELOAD_VOICE !== "0") voice.load().catch((e) => log(`voice not ready: ${String(e?.message ?? e).slice(0, 120)}`));

  if (mcpStdio) {
    const rl = createInterface({ input: process.stdin });
    rl.on("line", async (line) => {
      if (!line.trim()) return;
      let msg: unknown;
      try {
        msg = JSON.parse(line);
      } catch {
        process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "parse error" } })}\n`);
        return;
      }
      const reply = await node.mcp(msg);
      if (reply) process.stdout.write(`${JSON.stringify(reply)}\n`);
    });
    rl.on("close", () => void shutdown());
  }

  const shutdown = async () => {
    await node.close().catch(() => {});
    await closeBrowser();
    process.exit(0);
  };
  process.on("SIGINT", () => void shutdown());
  process.on("SIGTERM", () => void shutdown());
}

main().catch((e) => {
  log(`could not start: ${String(e?.message ?? e)}`);
  process.exit(1);
});
