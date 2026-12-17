/**
 * Streams: a race played on the node. The node's browser opens the game's own page (the player's race, with their
 * settings) and plays it on the node's GPU; the whole tab's picture and sound (menus included) go to the player's
 * browser over WebRTC, and the player's keys, pointer and gamepad come back on a data channel. The simulation is the game's own code in the node's page: the
 * node only renders it somewhere stronger.
 *
 * Signalling is plain HTTP through the node: the host page (src/lib/node/stream-host.ts) posts its offer, the player's
 * page (/stream) takes it and posts its answer. ICE is gathered whole before each side posts (no trickle), so two posts
 * connect them. STUN by default; TURN from OVERLINE_NODE_TURN (url|user|credential) for players behind strict NATs.
 */
import { randomBytes } from "node:crypto";
import type { Page } from "playwright-core";
import type { NodeStream } from "../../src/lib/node/protocol";
import { gamePage } from "./browser";

interface Session extends NodeStream {
  hostKey: string;
  answer?: string;
  page?: Page;
  createdAt: number;
}

export function iceServers(): NodeStream["iceServers"] {
  const list: NodeStream["iceServers"] = [{ urls: process.env.OVERLINE_NODE_STUN ?? "stun:stun.l.google.com:19302" }];
  const turn = process.env.OVERLINE_NODE_TURN;
  if (turn) {
    const [urls, username, credential] = turn.split("|");
    list.push({ urls, username, credential });
  }
  return list;
}

export class Streams {
  private sessions = new Map<string, Session>();

  constructor(
    private readonly selfUrl: () => string,
    private readonly log: (s: string) => void
  ) {}

  /** Opens the game's page `url` in the node's browser as a stream's host */
  async open(url: string, storage: Record<string, string>, width = 1280, height = 720): Promise<NodeStream> {
    if (!/^https?:\/\//.test(url)) throw Object.assign(new Error("a stream needs the game page's full address"), { status: 400, code: "bad_url" });
    const id = `st_${randomBytes(8).toString("base64url")}`;
    const s: Session = { id, status: "starting", iceServers: iceServers(), hostKey: randomBytes(18).toString("base64url"), createdAt: Date.now() };
    this.sessions.set(id, s);
    const w = Math.max(640, Math.min(2560, width)), h = Math.max(360, Math.min(1440, height));
    const page = await gamePage(storage, w, h);
    s.page = page;
    page.on("console", (m) => {
      if (m.type() === "error") this.log(`stream ${id}: ${m.text().slice(0, 160)}`);
    });
    page.on("close", () => {
      if (s.status !== "failed") s.status = "ended";
    });
    const join = url.includes("?") ? "&" : "?";
    const host = `${url}${join}streamhost=${id}&streamnode=${encodeURIComponent(this.selfUrl())}&streamkey=${s.hostKey}`;
    page
      .goto(host, { waitUntil: "domcontentloaded", timeout: 180_000 })
      .then(() => this.grantCapture(page, s))
      .catch((e) => {
        s.status = "failed";
        s.error = String(e?.message ?? e).slice(0, 300);
      });
    this.log(`stream ${id}: opening ${url} at ${w}×${h}`);
    return this.view(s);
  }

  /**
   * The host captures its whole tab (picture and sound, the game's menus included), which a browser allows only on a
   * user's gesture: the node gives it one through DevTools once the host is ready (the browser was started with the
   * capture's prompt accepted for its own tab)
   */
  private async grantCapture(page: Page, s: Session): Promise<void> {
    const cdp = await page.context().newCDPSession(page);
    for (let i = 0; i < 180 && s.status === "starting"; i++) {
      const r = (await cdp
        .send("Runtime.evaluate", { expression: "window.__lcStreamCapture ? window.__lcStreamCapture() : 'wait'", userGesture: true, awaitPromise: true, returnByValue: true })
        .catch(() => null)) as { result?: { value?: unknown } } | null;
      const v = r?.result?.value;
      if (v === "ok") return;
      if (typeof v === "string" && v.startsWith("error")) this.log(`stream ${s.id}: tab capture refused (${v}); the game's canvas is sent alone`);
      if (v !== "wait" && v !== undefined) return;
      await new Promise((res) => setTimeout(res, 1000));
    }
  }

  view(s: Session): NodeStream {
    return { id: s.id, status: s.status, offer: s.offer, error: s.error, iceServers: s.iceServers };
  }

  get(id: string): Session | undefined {
    return this.sessions.get(id);
  }

  hostAllowed(id: string, key: string | null): Session | null {
    const s = this.sessions.get(id);
    return s && key && key === s.hostKey ? s : null;
  }

  setOffer(s: Session, sdp: string): void {
    s.offer = sdp;
    s.status = "offer";
  }

  setAnswer(s: Session, sdp: string): void {
    s.answer = sdp;
    s.status = "connected";
    this.log(`stream ${s.id}: connected`);
  }

  async end(id: string): Promise<void> {
    const s = this.sessions.get(id);
    if (!s) return;
    s.status = "ended";
    await s.page?.close().catch(() => {});
    this.log(`stream ${id}: ended`);
  }

  async endAll(): Promise<void> {
    for (const id of this.sessions.keys()) await this.end(id);
  }

  count(): number {
    return [...this.sessions.values()].filter((s) => s.status !== "ended" && s.status !== "failed").length;
  }
}
