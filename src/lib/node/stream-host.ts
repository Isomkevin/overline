/**
 * The host side of a stream (overline-node/src/stream.ts): runs in the node's browser, in the game's own /play page,
 * opened with `?streamhost=<id>&streamnode=<node>&streamkey=<key>`. Sends the whole tab, picture and sound (the game's
 * menus and HUD as well as its canvas; the node grants the tab capture with a gesture of its own), over WebRTC to the
 * player's /stream page, or the largest canvas alone where the capture isn't granted, and plays the
 * player's keys, pointer and gamepad back into the page as if they were this browser's own. The game runs as it always
 * does: the stream is only where it is drawn and heard.
 */
import type { StreamInput } from "./protocol";

interface HostParams {
  id: string;
  node: string;
  key: string;
}

export function streamHostParams(search = typeof location !== "undefined" ? location.search : ""): HostParams | null {
  const q = new URLSearchParams(search);
  const id = q.get("streamhost"), node = q.get("streamnode"), key = q.get("streamkey");
  return id && node && key ? { id, node, key } : null;
}

type PadState = { axes: number[]; buttons: number[]; id: string } | null;

/** A virtual gamepad the page's input code reads through navigator.getGamepads (the player's pad, mirrored) */
function installPad(): (s: PadState) => void {
  let pad: PadState = null;
  const real = navigator.getGamepads?.bind(navigator);
  const virtual = () => {
    if (!pad) return null;
    return {
      id: `${pad.id} (streamed)`,
      index: 0,
      connected: true,
      mapping: "standard" as GamepadMappingType,
      timestamp: performance.now(),
      axes: pad.axes.slice(),
      buttons: pad.buttons.map((v) => ({ pressed: v > 0.5, touched: v > 0.05, value: v })),
      hapticActuators: [],
      vibrationActuator: null,
    } as unknown as Gamepad;
  };
  Object.defineProperty(navigator, "getGamepads", {
    configurable: true,
    value: () => {
      const v = virtual();
      const list = real ? Array.from(real()) : [];
      return v ? [v, ...list.slice(1)] : list;
    },
  });
  let announced = false;
  return (s) => {
    pad = s;
    if (s && !announced) {
      announced = true;
      window.dispatchEvent(Object.assign(new Event("gamepadconnected"), { gamepad: virtual() }));
    }
  };
}

function biggestCanvas(): HTMLCanvasElement | null {
  let best: HTMLCanvasElement | null = null;
  let area = 0;
  for (const c of Array.from(document.querySelectorAll("canvas"))) {
    const r = c.getBoundingClientRect();
    if (r.width * r.height > area && getComputedStyle(c).display !== "none") {
      area = r.width * r.height;
      best = c;
    }
  }
  return best;
}

function waitIce(pc: RTCPeerConnection, ms = 4000): Promise<void> {
  if (pc.iceGatheringState === "complete") return Promise.resolve();
  return new Promise((r) => {
    const t = setTimeout(r, ms);
    pc.addEventListener("icegatheringstatechange", () => {
      if (pc.iceGatheringState === "complete") {
        clearTimeout(t);
        r();
      }
    });
  });
}

/** Plays one input from the player into this page */
export function playInput(m: StreamInput, setPad: (s: PadState) => void): void {
  if (m.t === "key") {
    const target = (document.activeElement as HTMLElement | null) ?? document.body;
    const ev = new KeyboardEvent(m.type, { key: m.key, code: m.code, bubbles: true, cancelable: true });
    target.dispatchEvent(ev);
  } else if (m.t === "pad") {
    setPad({ axes: m.axes, buttons: m.buttons, id: m.id });
  } else if (m.t === "pointer") {
    const x = m.x * innerWidth, y = m.y * innerHeight;
    const el = document.elementFromPoint(x, y) ?? document.body;
    const base = { clientX: x, clientY: y, bubbles: true, cancelable: true, button: m.button, view: window };
    if (m.type === "wheel") {
      el.dispatchEvent(new WheelEvent("wheel", { ...base, deltaY: m.dy ?? 0 }));
      return;
    }
    const type = m.type === "down" ? "pointerdown" : m.type === "up" ? "pointerup" : "pointermove";
    el.dispatchEvent(new PointerEvent(type, { ...base, pointerId: 1, pointerType: "mouse", isPrimary: true }));
    el.dispatchEvent(new MouseEvent(m.type === "down" ? "mousedown" : m.type === "up" ? "mouseup" : "mousemove", base));
    if (m.type === "up") el.dispatchEvent(new MouseEvent("click", base));
    if (m.type === "down" && el instanceof HTMLElement) el.focus?.();
  }
}

/** Starts the host: resolves once the player is connected (or throws) */
export async function startStreamHost(p: HostParams): Promise<RTCPeerConnection> {
  const base = `${p.node.replace(/\/+$/, "")}/v1/node/stream/${p.id}`;
  const q = `hostkey=${encodeURIComponent(p.key)}`;
  // the whole tab, once the node grants it a gesture (window.__lcStreamCapture), else the game's canvas
  const tab = await new Promise<MediaStream | null>((resolve) => {
    const t = setTimeout(() => resolve(null), 30000);
    (window as unknown as { __lcStreamCapture?: () => Promise<string> }).__lcStreamCapture = async () => {
      try {
        const s = await navigator.mediaDevices.getDisplayMedia({
          video: { frameRate: { ideal: 60 }, width: { ideal: innerWidth * devicePixelRatio }, height: { ideal: innerHeight * devicePixelRatio } },
          audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, suppressLocalAudioPlayback: true } as MediaTrackConstraints,
          preferCurrentTab: true,
          selfBrowserSurface: "include",
          surfaceSwitching: "exclude",
        } as DisplayMediaStreamOptions);
        clearTimeout(t);
        resolve(s);
        return "ok";
      } catch (e) {
        clearTimeout(t);
        resolve(null);
        return `error ${(e as Error).name}: ${(e as Error).message}`;
      }
    };
  });
  const first = (await (await fetch(`${base}/answer?${q}`)).json()) as { iceServers?: RTCIceServer[] };
  const pc = new RTCPeerConnection({ iceServers: first.iceServers ?? [{ urls: "stun:stun.l.google.com:19302" }] });
  const out = new MediaStream();
  let canvas: HTMLCanvasElement | null = null;
  if (tab) for (const t of tab.getTracks()) out.addTrack(t);
  else {
    for (let i = 0; i < 120 && !canvas; i++) {
      canvas = biggestCanvas();
      if (!canvas) await new Promise((r) => setTimeout(r, 500));
    }
    if (canvas) for (const t of canvas.captureStream(60).getVideoTracks()) out.addTrack(t);
  }
  for (const t of out.getTracks()) {
    const sender = pc.addTrack(t, out);
    if (t.kind !== "video") continue;
    if ("contentHint" in t) t.contentHint = "motion";
    const params = sender.getParameters();
    params.encodings = [{ maxBitrate: 12_000_000, maxFramerate: 60 }];
    (params as RTCRtpSendParameters & { degradationPreference?: string }).degradationPreference = "maintain-framerate";
    void sender.setParameters(params).catch(() => {});
  }
  const setPad = installPad();
  const ch = pc.createDataChannel("input", { ordered: true });
  ch.onmessage = (e) => {
    try {
      const m = JSON.parse(String(e.data)) as StreamInput;
      if (m.t === "ping") ch.send(JSON.stringify(m));
      else playInput(m, setPad);
    } catch {
      /* not an input */
    }
  };
  // sending the canvas alone: a canvas the game replaces (a new circuit loaded) is followed
  const follow = window.setInterval(() => {
    if (tab) return;
    const c = biggestCanvas();
    if (c && c !== canvas) {
      canvas = c;
      const track = c.captureStream(60).getVideoTracks()[0];
      const sender = pc.getSenders().find((s) => s.track?.kind === "video");
      if (track && sender) void sender.replaceTrack(track);
    }
  }, 1000);
  pc.addEventListener("connectionstatechange", () => {
    if (pc.connectionState === "closed" || pc.connectionState === "failed") clearInterval(follow);
  });
  await pc.setLocalDescription(await pc.createOffer());
  await waitIce(pc);
  await fetch(`${base}/offer?${q}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sdp: pc.localDescription!.sdp }) });
  for (let i = 0; i < 600; i++) {
    const r = (await (await fetch(`${base}/answer?${q}`)).json()) as { answer: string | null; status: string };
    if (r.answer) {
      await pc.setRemoteDescription({ type: "answer", sdp: r.answer });
      return pc;
    }
    if (r.status === "ended" || r.status === "failed") throw new Error("the stream ended before the player joined");
    await new Promise((res) => setTimeout(res, 500));
  }
  throw new Error("no player joined");
}
