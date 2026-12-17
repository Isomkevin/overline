/**
 * Overline Node (overline-node/) and the game's side of it (src/lib/node/): a node started in this process with a stand-in
 * voice (so no model is downloaded) and the real probe bake, then the game's own client against it over HTTP:
 *
 * - pairing: the code admits, a wrong code doesn't, a request without the key is refused, the browser's CORS preflight
 *   is answered (a page on any origin, Chrome's private-network access included);
 * - speech: `/v1/audio/speech` returns a WAV the booth's decoder reads; the booth's Automatic voice speaks through the
 *   node while it is paired and falls back to this computer's engine when it isn't;
 * - jobs: queued, run, kept by key (a second ask answers from the cache), files served by hash, a failing engine reports
 *   its error, an unknown kind is refused;
 * - the booth's library made ahead: every fixed line in both voices arrives in the speech cache;
 * - the race's lighting bake on the node equals the same bake on this thread (the same numbers, to the bit);
 * - the packed container and the WAV and HDR writers round-trip; three's own HDR loader reads the capture's format;
 * - MCP: initialize, the tool list, a tool call that starts a job.
 */
import * as THREE from "three";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

let failed = 0;
const check = (ok: boolean, what: string) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failed++;
};

// the game's client keeps its pairing in localStorage: a plain one for Node
const mem = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
  key: (i: number) => [...mem.keys()][i] ?? null,
  get length() {
    return mem.size;
  },
} as Storage;

async function main() {
  const home = mkdtempSync(join(tmpdir(), "ovn-"));
  process.env.OVERLINE_NODE_HOME = home;
  const { startNode } = await import("../../overline-node/src/server");
  const { Store } = await import("../../overline-node/src/store");
  const { probesEngine } = await import("../../overline-node/src/engines/probes");
  const { encodeWav, pack, unpack, packProbeJob, unpackProbeJob, probeJobKey } = await import("../../src/lib/node/pack");
  const client = await import("../../src/lib/node/node-client");
  const { decodeWav, AutoEngine, HttpSpeechEngine } = await import("../../src/lib/commentary/voices/natural");
  const { prevoiceBooth, prevoiceItems } = await import("../../src/lib/node/booth-prevoice");
  const { boothCache } = await import("../../src/lib/commentary/voices/speech-cache");
  const { encodeHdr, decodeHdr } = await import("../../src/lib/render/environment-capture");
  const { ProbeGrid } = await import("../../src/lib/render/probe-grid-host");
  const { runProbeBake } = await import("../../src/lib/render/probe-grid");
  const { HDRLoader } = await import("three/examples/jsm/loaders/HDRLoader.js");

  // ── the containers ──
  const a = new Float32Array([1, -2.5, 3e9]), b = new Uint16Array([7, 8, 9]);
  const back = unpack(pack({ hello: "node" }, { a, b }));
  check((back.meta as { hello: string }).hello === "node" && back.arrays.a[2] === a[2] && back.arrays.b[1] === 8 && back.arrays.b instanceof Uint16Array, "packed container round-trips its header and arrays");
  const tone = new Float32Array(2400).map((_, i) => Math.sin(i / 10) * 0.5);
  const wav = decodeWav(encodeWav(tone, 24000).buffer as ArrayBuffer);
  check(wav.rate === 24000 && wav.pcm.length === 2400 && Math.abs(wav.pcm[100] - tone[100]) < 1e-4, "WAV writer → booth's decoder: same samples");
  const W = 64, H = 32;
  const rgb = new Float32Array(W * H * 3).map((_, i) => ((i % 7) + 1) * 0.37 * (i % 3 === 0 ? 40 : 1));
  const hdr = encodeHdr(rgb, W, H);
  const dec = decodeHdr(hdr);
  let worstRel = 0;
  // RGBE shares one exponent per pixel: each channel is exact to 1/256 of the pixel's brightest
  for (let p = 0; p < W * H; p++) {
    const m = Math.max(rgb[p * 3], rgb[p * 3 + 1], rgb[p * 3 + 2]);
    for (let c = 0; c < 3; c++) worstRel = Math.max(worstRel, Math.abs(dec.rgb[p * 3 + c] - rgb[p * 3 + c]) / m);
  }
  check(dec.width === W && dec.height === H && worstRel < 1 / 128, `HDR writer round-trips (worst ${(worstRel * 100).toFixed(2)} % of the pixel's brightest, RGBE's own precision)`);
  const loaded = new HDRLoader().setDataType(THREE.FloatType).parse(hdr.buffer as ArrayBuffer) as unknown as { width: number; height: number; data: Float32Array };
  check(loaded.width === W && loaded.height === H && Math.abs(loaded.data[0] - rgb[0]) / rgb[0] < 0.02, "three's HDR loader reads the capture's format (flat scanlines)");

  // ── a node: a stand-in voice, the real probe bake, an engine that fails ──
  const said: string[] = [];
  const voice = async (text: string) => {
    said.push(text);
    const n = Math.max(2400, text.length * 600);
    return new Float32Array(n).map((_, i) => Math.sin(i / 8) * 0.3);
  };
  const node = await startNode({
    port: 0,
    host: "127.0.0.1",
    code: "424242",
    store: new Store(home),
    engines: {
      "voice.batch": async (input, progress) => {
        const items = (input as { items: { text: string; voice: string; speed: number }[] }).items;
        const arrays: Record<string, Float32Array> = {};
        const meta = [];
        for (let k = 0; k < items.length; k++) {
          arrays[`l${k}`] = await voice(items[k].text);
          meta.push({ ...items[k], rate: 24000 });
          progress((k + 1) / items.length);
        }
        return { files: [{ name: "lines.ovlp", type: "application/octet-stream", bytes: pack(meta, arrays) }] };
      },
      "bake.probes": probesEngine(),
      "forge.image": async () => {
        throw new Error("no image model here");
      },
    },
    speech: async (body) => encodeWav(await voice(String(body.input)), 24000),
    voiceInfo: () => ({ engine: "kokoro", device: "stand-in", voices: ["bf_emma", "bm_george"] }),
    log: () => {},
  });
  const url = node.url;

  // ── pairing and the door ──
  const caps = await client.probeNode(url);
  check(caps?.protocol === "overline-node/1" && caps.kinds.includes("bake.probes") && !!caps.voice, "capabilities answer without a key, and say what the node does");
  const pre = await fetch(`${url}/v1/node/jobs`, { method: "OPTIONS", headers: { origin: "https://overline.example", "access-control-request-private-network": "true" } });
  check(pre.status === 204 && pre.headers.get("access-control-allow-origin") === "https://overline.example" && pre.headers.get("access-control-allow-private-network") === "true", "CORS preflight answered for a page on another origin");
  check((await fetch(`${url}/v1/audio/speech`, { method: "POST", body: "{}" })).status === 401, "a request with no key is refused (401)");
  let wrong = "";
  try {
    await client.pairNode(url, "000000");
  } catch (e) {
    wrong = String((e as Error).message);
  }
  check(/not the code/.test(wrong) && !client.nodeConnection(), "a wrong code doesn't pair");
  await client.pairNode(url.replace("http://", ""), "424242");
  const conn = client.nodeConnection();
  check(!!conn && conn.key.startsWith("ovn_") && client.nodeStatus().state === "ready", "the right code pairs (the address without its scheme is understood)");
  check((await client.checkNode(true)) !== null && client.nodeDoes("voice") && client.nodeDoes("bake.probes") && !client.nodeDoes("bake.environment"), "a check finds it ready, with the kinds it has");

  // ── speech, and the booth's Automatic voice through the node ──
  const sp = await fetch(`${url}/v1/audio/speech`, { method: "POST", headers: { authorization: `Bearer ${conn!.key}`, "content-type": "application/json" }, body: JSON.stringify({ input: "Lights out and away we go!", voice: "bf_emma" }) });
  const spPcm = decodeWav(await sp.arrayBuffer());
  check(sp.status === 200 && sp.headers.get("content-type") === "audio/wav" && spPcm.pcm.length > 2400, "/v1/audio/speech returns a WAV the booth reads");
  const local = { id: "kokoro" as const, status: "ready" as const, progress: 1, warm() {}, whenReady: () => Promise.resolve(), synth: async () => ({ pcm: new Float32Array(10), rate: 24000 }), dispose() {} };
  const nodeEngine = new HttpSpeechEngine("node", () => client.nodeSpeechBase());
  let nodeOn = true;
  const auto = new AutoEngine(local as never, () => null, 0.8, () => (nodeOn ? nodeEngine : null));
  const via = await auto.synth("Box, box, box.", "bm_george", 1);
  check(via.pcm.length > 10 && auto.using.id === "node", "Automatic speaks through the paired node");
  nodeOn = false;
  const here = await auto.synth("Box, box.", "bm_george", 1);
  check(here.pcm.length === 10 && auto.using.id === "kokoro", "with no node, this computer's engine speaks");
  nodeOn = true;
  const away = new AutoEngine(local as never, () => null, 0.8, () => new HttpSpeechEngine("node", () => ({ url: "http://127.0.0.1:9", key: "x" })));
  const fell = await away.synth("Yellow flag.", "bf_emma", 1);
  check(fell.pcm.length === 10, "a node that doesn't answer: this computer's engine speaks the line");

  // ── jobs ──
  const failedJob = await client.waitJob(await client.submitJob("forge.image", { prompt: "x", width: 512, height: 512, purpose: "poster" })).then(
    () => "",
    (e) => String(e.message)
  );
  check(failedJob === "no image model here", "a failing engine reports its error");
  const unknown = await fetch(`${url}/v1/node/jobs`, { method: "POST", headers: { authorization: `Bearer ${conn!.key}`, "content-type": "application/json" }, body: JSON.stringify({ kind: "bake.environment", input: {} }) });
  check(unknown.status >= 400, `a kind the node doesn't have is refused (${unknown.status})`);

  // ── the booth's library made ahead ──
  const voices = { lead: "bf_emma", analyst: "bm_george" };
  const items = prevoiceItems(voices);
  check(items.length > 20 && items.every((i) => !i.text.includes("{")) && items.some((i) => i.voice === "bm_george"), `the library's fixed lines, both voices (${items.length} pieces)`);
  said.length = 0;
  const r1 = await prevoiceBooth(voices);
  check(r1.added === items.length && said.length === items.length, `made on the node and kept: ${r1.added} pieces`);
  const sample = items[items.length - 1];
  const kept = await boothCache.get(sample.voice, sample.speed, sample.text);
  check(!!kept && kept.pcm.length >= 2400 && kept.rate === 24000, "a made line is in the booth's speech cache, at the voice and speed the booth asks for");
  said.length = 0;
  const again = await client.runJob("voice.batch", { items }, undefined);
  check(again.job.status === "done", "a batch with no key runs again");
  const keyed1 = await client.runJob("voice.batch", { items: items.slice(0, 3) }, "k-test");
  said.length = 0;
  const keyed2 = await client.runJob("voice.batch", { items: items.slice(0, 3) }, "k-test");
  check(keyed2.job.id === keyed1.job.id && said.length === 0 && keyed2.file.byteLength === keyed1.file.byteLength, "a job asked again under its key is answered from the node's cache (nothing made)");

  // ── the race's lighting bake on the node = on this thread ──
  const root = new THREE.Group();
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(80, 200).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial());
  const roof = new THREE.Mesh(new THREE.BoxGeometry(14, 0.5, 30), new THREE.MeshStandardMaterial());
  roof.position.set(0, 5, 20);
  const wall = new THREE.Mesh(new THREE.BoxGeometry(0.5, 6, 30), new THREE.MeshStandardMaterial());
  wall.position.set(7, 3, 20);
  root.add(ground, roof, wall);
  root.updateMatrixWorld(true);
  const lines = [{ xyz: [0, 0, -60, 0, 0, 60], halfWidth: 6, marginM: 8 }];
  const sun = new THREE.Vector3(0.4, 0.8, 0.3).normalize();
  const jobOf = (g: InstanceType<typeof ProbeGrid>) => {
    const it = g.prepareSteps([root], () => 0);
    let r = it.next();
    while (!r.done) r = it.next();
    return r.value;
  };
  const here2 = new ProbeGrid(lines);
  const hj = jobOf(here2);
  hj.sun = [sun.x, sun.y, sun.z];
  const rt = runProbeBake(hj);
  let rr = rt.next();
  while (!rr.done) rr = rt.next();
  const want = rr.value;
  const there = new ProbeGrid(lines);
  const tj = jobOf(there);
  const rtrip = unpackProbeJob(packProbeJob(tj));
  check(rtrip.tris.length === tj.tris.length && rtrip.shapes.length === tj.shapes.length && rtrip.groundY.length === tj.groundY.length && rtrip.groundY.every((v, i) => Object.is(v, tj.groundY[i])) && rtrip.tris.every((v, i) => v === tj.tris[i]), "a probe job packs and unpacks whole");
  const stats = await there.bakeOnNode(tj, sun, "test-build");
  let worst = 0;
  for (let i = 0; i < want.a.length; i++) worst = Math.max(worst, Math.abs(there.data.a[i] - want.a[i]));
  for (let i = 0; i < want.b.length; i++) worst = Math.max(worst, Math.abs(there.data.b[i] - want.b[i]));
  check(stats.probed === want.stats.probed && worst === 0 && there.timing.node === "baked", `the node's bake = this thread's (${stats.probed} probes, worst difference ${worst})`);
  const again2 = new ProbeGrid(lines);
  await again2.bakeOnNode(jobOf(again2), sun, "test-build");
  check(again2.timing.node === "cached", "the same circuit again: the node answers from what it kept");
  const k1 = probeJobKey(tj, "b1"), k2 = probeJobKey(tj, "b2");
  const moved = jobOf(new ProbeGrid(lines));
  moved.tris[5] += 0.5;
  check(k1 !== k2 && probeJobKey(moved, "b1") !== k1 && probeJobKey({ ...tj, sun: [0, 1, 0] }, "b1") !== k1, "the bake's key changes with the build, the circuit and the sun");

  // ── MCP ──
  const init = (await node.mcp({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18" } })) as { result: { serverInfo: { name: string } } };
  const list = (await node.mcp({ jsonrpc: "2.0", id: 2, method: "tools/list" })) as { result: { tools: { name: string }[] } };
  const call = (await node.mcp({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "voice_lines", arguments: { lines: ["Green flag."], voice: "bf_emma" } } })) as { result: { content: { text: string }[] } };
  const started = JSON.parse(call.result.content[0].text) as { id: string; kind: string };
  check(init.result.serverInfo.name === "overline-node" && list.result.tools.some((t) => t.name === "bake_garage") && started.kind === "voice.batch", "MCP: initialize, tools, and a tool that starts a job");
  const httpMcp = await fetch(`${url}/mcp`, { method: "POST", headers: { authorization: `Bearer ${conn!.key}`, "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 9, method: "tools/call", params: { name: "node_status", arguments: {} } }) });
  check(httpMcp.status === 200 && /overline-node\/1/.test(JSON.stringify(await httpMcp.json())), "MCP over HTTP (POST /mcp) with the key");
  check(await node.mcp({ jsonrpc: "2.0", method: "notifications/initialized" }) === null, "an MCP notification gets no reply");

  client.forgetNode();
  check(!client.nodeConnection() && client.nodeStatus().state === "off" && client.nodeSpeechBase() === null, "forgetting the node: nothing goes to it");
  await node.close();
  rmSync(home, { recursive: true, force: true });
}

main()
  .catch((e) => {
    console.error(e);
    failed++;
  })
  .finally(() => {
    if (failed) {
      console.error(`\n${failed} check(s) failed`);
      process.exit(1);
    }
    console.log("\nOverline Node: all checks passed");
    process.exit(0);
  });
