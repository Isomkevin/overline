# Overline Node

Overline Node lends the game a stronger machine. Run it on a computer with a graphics card (your own, or a rented one), pair it with the game once, and the game hands it the heavy work:

| What | Without a node | With a node |
| --- | --- | --- |
| Commentary voices | Kokoro in the browser when the computer is fast enough, else the browser's basic voice | Kokoro on the node, for every line, on any computer. The booth's fixed lines can be made ahead and kept on the computer |
| The race's lighting bake | Each circuit baked in a worker on every load | Baked on the node's cores and kept there: a circuit's light is ready when it loads |
| The team garage's light | A generic studio environment | The garage captured from above the car at full quality, so the car's paint, the floor and the screens reflect the real room |
| Images | The game's own art | An image model on the node can make partner boards, posters and textures (invented brands only) |
| Playing | On this computer | Streamed: the game runs in the node's browser, on its GPU, and its picture and sound come to this screen. Keys, mouse and gamepad go back |
| AI agents | | An MCP server: an agent can voice lines, bake the garage, make images and read jobs |

A node only changes how a race looks and sounds, and where it is drawn. It never changes a race's result, and the game works the same without one.

## Run it

From the game's folder, on the machine with the GPU:

```sh
npm install
npm run node
```

It prints its address and a six-digit pairing code:

```
[overline-node] Overline Node 1.0.0 on http://127.0.0.1:7717 (and this machine's network addresses), port 7717
[overline-node] pairing code: 381904  (type it in the game: Settings > Display > Render node)
```

In the game, open **Settings > Display > Graphics > Render node**. Enter the node's address (`http://<that machine>:7717`, or `localhost:7717` when it's the same computer) and the code. The card then shows what the node does, a button to make the booth's lines ahead, and a link to stream a race.

To give the node to an AI agent (Claude Desktop, or any MCP client), start it with `--mcp`: it speaks MCP over stdio as well as HTTP.

```json
{ "mcpServers": { "overline-node": { "command": "npx", "args": ["tsx", "overline-node/src/main.ts", "--mcp"], "cwd": "/path/to/overline" } } }
```

## Settings

All are environment variables.

| Variable | Default | What it does |
| --- | --- | --- |
| `OVERLINE_NODE_PORT` | `7717` | The port |
| `OVERLINE_NODE_HOST` | `0.0.0.0` | The address to listen on. `127.0.0.1` keeps it to this computer |
| `OVERLINE_NODE_NAME` | `Overline Node` | The name the game shows |
| `OVERLINE_NODE_HOME` | `~/.overline-node` | Where it keeps made files, jobs and paired keys |
| `OVERLINE_NODE_DEVICE` | `cuda` if an NVIDIA GPU is found (Linux), `dml` (Windows), else `cpu` | Where Kokoro runs. Set `cpu` if the GPU runtime isn't installed |
| `OVERLINE_NODE_DTYPE` | `fp32` on a GPU, `q8` on a CPU | Kokoro's precision |
| `OVERLINE_NODE_PRELOAD_VOICE` | `1` | `0` loads the voice model on its first line instead of at start |
| `OVERLINE_NODE_CHROME` | The installed Chrome, else Chromium | The browser for garage bakes and streams |
| `OVERLINE_NODE_ANGLE` | `default` (the GPU) | The browser's graphics backend. `swiftshader` for a machine with no GPU (slow) |
| `OVERLINE_NODE_IMAGE_URL` | none | An OpenAI-compatible images endpoint (LocalAI, a ComfyUI bridge, a provider). Without it there is no `forge.image` |
| `OVERLINE_NODE_IMAGE_MODEL`, `OVERLINE_NODE_IMAGE_KEY` | | The model name and key for that endpoint |
| `OVERLINE_NODE_IMAGE_LICENCE`, `OVERLINE_NODE_IMAGE_COMMERCIAL` | | The image model's licence, reported so a commercial build can refuse one it may not use |
| `OVERLINE_NODE_STUN` | Google's public STUN | STUN for streams |
| `OVERLINE_NODE_TURN` | none | `url\|user\|credential` for players behind strict NATs |
| `OVERLINE_NODE_METERED` | `0` | `1` marks the node as a paid cloud node (Overline Cloud's pool) |

## The protocol (`overline-node/1`)

`src/lib/node/protocol.ts` has the types. Every request but the first two needs `Authorization: Bearer <key>`. Every response allows any origin (CORS, private network access included), because the key is what admits a request.

| Method and path | What |
| --- | --- |
| `GET /v1/node/capabilities` | What the node is and does (no key) |
| `POST /v1/node/pair` `{code, client}` | The six-digit code for a key (`ovn_…`). The node keeps only its hash |
| `POST /v1/audio/speech` `{input, voice, speed}` | OpenAI-compatible speech: a 16-bit mono WAV at 24 kHz |
| `POST /v1/node/jobs` `{kind, key?, input}` | Starts a job. With a `key` it was made under before, it answers with that job (`cached: true`) |
| `POST /v1/node/jobs?kind=…&cachekey=…` | The same with a packed binary input (`src/lib/node/pack.ts`), for the probe bake |
| `GET /v1/node/jobs/{id}` | A job: status, progress, its files |
| `GET /v1/node/cache/{kind}/{key}` | A job made before under `key`, or 404 |
| `GET /v1/node/files/{sha256}` | A made file |
| `POST /v1/node/stream` `{url, storage, width, height}` | Opens the game's page in the node's browser as a stream's host |
| `GET /v1/node/stream/{id}`, `POST …/answer`, `DELETE …` | The stream's offer, the player's answer, its end |
| `POST /mcp` | MCP (JSON-RPC 2.0) over HTTP |

Job kinds:

- `voice.batch` `{items: [{text, voice, speed}]}`: one packed file, each line's samples with its text, voice and speed in the header.
- `bake.probes`: a probe bake job, packed. The game's own `runProbeBake` (`src/lib/render/probe-grid.ts`), so the result is the same, to the bit, as the browser's.
- `bake.environment` `{origin, scene: "garage", kit, size}`: opens `<origin>/bake/garage` in the node's browser, which builds the garage in that kit, lets it settle, and captures it (`src/lib/render/environment-capture.ts`). The result is a Radiance `.hdr` that the game applies through PMREM.
- `forge.image` `{prompt, width, height, purpose}`: one PNG or JPEG.

Streams use WebRTC with plain-HTTP signalling through the node. ICE is gathered fully before each side posts. The host is the game's `/play` page with `?streamhost=`, and `src/lib/node/stream-host.ts` captures the whole tab: picture, sound, menus and HUD. The node grants that capture through a DevTools gesture, since the browser was started with `--auto-accept-this-tab-capture`. The player's page is `/stream`.

## Files

- `src/main.ts`: entry, engines, pairing code, `--mcp` over stdio.
- `src/server.ts`: HTTP routes, auth, CORS, MCP tools.
- `src/jobs.ts`: the queue (one job at a time per kind) and the cache by key.
- `src/store.ts`: content-addressed files, jobs, hashed keys.
- `src/browser.ts`: the headless browser.
- `src/stream.ts`: stream sessions and the capture grant.
- `src/engines/`: `voice.ts` (Kokoro), `probes.ts`, `environment.ts`, `image.ts`.

The game's side is in `src/lib/node/` (client, pack, booth pre-voicing, garage light, stream host), `src/components/node/` (the bake page and the stream page) and `src/components/settings/RenderNodeCard.tsx`. `scripts/verify/verify-overline-node.ts` tests it end to end with a stand-in voice.

## What it needs

- Node 20 or later.
- The game's dependencies: `kokoro-js` and `onnxruntime-node` for the voice, `playwright-core` and a Chrome or Chromium for bakes and streams.
- For CUDA voice on Linux, the CUDA 12 runtime that onnxruntime-node expects.

Kokoro-82M is Apache-2.0. The node reports every model it carries, with its licence, in its capabilities.
