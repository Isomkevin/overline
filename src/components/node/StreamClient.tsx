"use client";
/**
 * The player's side of a stream: asks the paired Overline Node to open the game in its browser (with this computer's
 * settings and career), shows its picture and plays its sound here, and sends this computer's keys, mouse and gamepad
 * back. Esc twice, or the End button, ends it. Signalling is plain HTTP through the node (overline-node/src/stream.ts).
 */
import { useEffect, useRef, useState } from "react";
import { withBasePath } from "@/lib/base-path";
import { checkNode, nodeConnection, nodeDoes, onNodeChange } from "@/lib/node/node-client";
import { gameOrigin } from "@/lib/node/garage-light";
import type { NodeStream, StreamInput } from "@/lib/node/protocol";

type Phase = "idle" | "starting" | "waiting" | "live" | "ended" | "error";

/** The game's own saved state to take along (settings, career, cars), never sign-in tokens */
function storageSnapshot(): Record<string, string> {
  const out: Record<string, string> = {};
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)!;
      if (!/^(bugesera|overline|lc|librecorsa)[.\w:-]*$/i.test(k) || /token|account|sync|auth|session|overline\.node/i.test(k)) continue;
      out[k] = localStorage.getItem(k) ?? "";
    }
  } catch {
    /* no storage */
  }
  return out;
}

export function StreamClient() {
  const video = useRef<HTMLVideoElement>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [msg, setMsg] = useState<string>("");
  const [rtt, setRtt] = useState<number | null>(null);
  const session = useRef<{ pc: RTCPeerConnection; ch: RTCDataChannel; id: string; stop: () => void } | null>(null);

  // the node's status as it is checked (what it can do decides the Start button)
  const [, setTick] = useState(0);
  useEffect(() => onNodeChange(() => setTick((n) => n + 1)), []);
  useEffect(() => {
    void checkNode(true).then(() => {
      if (!nodeConnection()) setMsg("Pair an Overline Node first: Settings, Display, Graphics, Render node.");
      else if (!nodeDoes("stream")) setMsg("The paired node can't stream: it needs Chrome on it.");
    });
    return () => session.current?.stop();
  }, []);

  const end = async () => {
    const s = session.current;
    session.current = null;
    s?.stop();
    const c = nodeConnection();
    if (s && c) await fetch(`${c.url}/v1/node/stream/${s.id}`, { method: "DELETE", headers: { authorization: `Bearer ${c.key}` } }).catch(() => {});
    setPhase("ended");
  };

  const start = async () => {
    const c = nodeConnection();
    if (!c) return;
    setPhase("starting");
    setMsg("The node is opening the game…");
    try {
      const auth = { authorization: `Bearer ${c.key}`, "content-type": "application/json" };
      const r = await fetch(`${c.url}/v1/node/stream`, {
        method: "POST",
        headers: auth,
        body: JSON.stringify({ url: `${gameOrigin()}/play`, storage: storageSnapshot(), width: Math.min(1920, innerWidth * devicePixelRatio), height: Math.min(1080, innerHeight * devicePixelRatio) }),
      });
      if (!r.ok) throw new Error(((await r.json().catch(() => null)) as { error?: { message?: string } } | null)?.error?.message ?? `the node answered ${r.status}`);
      let st = (await r.json()) as NodeStream;
      setPhase("waiting");
      for (let i = 0; i < 360 && !st.offer; i++) {
        if (st.status === "failed" || st.status === "ended") throw new Error(st.error ?? "the node's browser stopped");
        await new Promise((res) => setTimeout(res, 500));
        st = (await (await fetch(`${c.url}/v1/node/stream/${st.id}`, { headers: auth })).json()) as NodeStream;
      }
      if (!st.offer) throw new Error("the node's browser didn't start the stream");
      const pc = new RTCPeerConnection({ iceServers: st.iceServers });
      const media = new MediaStream();
      pc.ontrack = (e) => {
        media.addTrack(e.track);
        if (video.current && video.current.srcObject !== media) {
          video.current.srcObject = media;
          void video.current.play().catch(() => {});
        }
      };
      let ch: RTCDataChannel | null = null;
      const ready = new Promise<RTCDataChannel>((ok) => (pc.ondatachannel = (e) => ok((ch = e.channel))));
      await pc.setRemoteDescription({ type: "offer", sdp: st.offer });
      await pc.setLocalDescription(await pc.createAnswer());
      if (pc.iceGatheringState !== "complete")
        await new Promise<void>((ok) => {
          const t = setTimeout(ok, 4000);
          pc.addEventListener("icegatheringstatechange", () => pc.iceGatheringState === "complete" && (clearTimeout(t), ok()));
        });
      await fetch(`${c.url}/v1/node/stream/${st.id}/answer`, { method: "POST", headers: auth, body: JSON.stringify({ sdp: pc.localDescription!.sdp }) });
      const channel = await ready;
      const send = (m: StreamInput) => channel.readyState === "open" && channel.send(JSON.stringify(m));
      // inputs: keys (Esc twice quickly ends), the pointer on the picture, the gamepad polled
      let lastEsc = 0;
      const key = (e: KeyboardEvent) => {
        if (e.key === "Escape" && e.type === "keydown") {
          if (performance.now() - lastEsc < 600) return void end();
          lastEsc = performance.now();
        }
        e.preventDefault();
        if (!e.repeat) send({ t: "key", type: e.type as "keydown" | "keyup", key: e.key, code: e.code });
      };
      const at = (e: PointerEvent | WheelEvent) => {
        const r = video.current!.getBoundingClientRect();
        return { x: Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), y: Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)) };
      };
      const ptr = (type: "down" | "up" | "move") => (e: PointerEvent) => send({ t: "pointer", type, ...at(e), button: e.button });
      const down = ptr("down"), up = ptr("up"), move = ptr("move");
      const wheel = (e: WheelEvent) => send({ t: "pointer", type: "wheel", ...at(e), button: 0, dy: e.deltaY });
      window.addEventListener("keydown", key);
      window.addEventListener("keyup", key);
      const v = video.current!;
      v.addEventListener("pointerdown", down);
      v.addEventListener("pointerup", up);
      v.addEventListener("pointermove", move);
      v.addEventListener("wheel", wheel, { passive: true });
      let raf = 0;
      let lastPad = "";
      const poll = () => {
        raf = requestAnimationFrame(poll);
        const p = navigator.getGamepads?.().find((g) => g);
        if (!p) return;
        const m: StreamInput = { t: "pad", axes: p.axes.map((a) => Math.round(a * 1000) / 1000), buttons: p.buttons.map((b) => Math.round(b.value * 1000) / 1000), id: p.id };
        const k = JSON.stringify(m);
        if (k !== lastPad) {
          lastPad = k;
          send(m);
        }
      };
      raf = requestAnimationFrame(poll);
      const pinger = window.setInterval(() => send({ t: "ping", at: performance.now() }), 2000);
      channel.onmessage = (e) => {
        const m = JSON.parse(String(e.data)) as StreamInput;
        if (m.t === "ping") setRtt(Math.round(performance.now() - m.at));
      };
      pc.addEventListener("connectionstatechange", () => {
        if (pc.connectionState === "failed" || pc.connectionState === "disconnected") {
          setMsg("The stream was lost.");
          void end();
        }
      });
      session.current = {
        pc,
        ch: channel,
        id: st.id,
        stop: () => {
          window.removeEventListener("keydown", key);
          window.removeEventListener("keyup", key);
          v.removeEventListener("pointerdown", down);
          v.removeEventListener("pointerup", up);
          v.removeEventListener("pointermove", move);
          v.removeEventListener("wheel", wheel);
          cancelAnimationFrame(raf);
          clearInterval(pinger);
          ch?.close();
          pc.close();
        },
      };
      setPhase("live");
      setMsg("");
    } catch (e) {
      setPhase("error");
      setMsg(String((e as Error).message ?? e));
      session.current?.stop();
    }
  };

  return (
    <div className="relative h-full w-full">
      <video ref={video} className="h-full w-full object-contain" playsInline autoPlay data-stream-video />
      {phase !== "live" && (
        <div className="absolute inset-0 grid place-items-center">
          <div className="flex max-w-md flex-col items-center gap-3 text-center text-white/80">
            <h1 className="lc-h3 text-lc-volt">Stream from your node</h1>
            <p className="text-sm text-white/60">
              The race runs in the browser on your Overline Node, on its graphics card, and comes to this screen. Your keys, mouse and gamepad drive it from here. Esc twice ends it.
            </p>
            {msg && (
              <p className="text-sm" aria-live="polite" data-stream-msg>
                {msg}
              </p>
            )}
            {phase !== "starting" && phase !== "waiting" && nodeDoes("stream") && (
              <button type="button" className="rounded border border-lc-volt px-4 py-2 text-lc-volt hover:bg-lc-volt hover:text-black" onClick={() => void start()}>
                {phase === "ended" || phase === "error" ? "Start again" : "Start"}
              </button>
            )}
            <a className="text-xs text-white/40 underline" href={withBasePath("/play")}>
              Play on this computer instead
            </a>
          </div>
        </div>
      )}
      {phase === "live" && (
        <div className="pointer-events-none absolute right-3 top-3 flex items-center gap-2 text-xs text-white/50">
          <span>{rtt !== null ? `${rtt} ms` : ""}</span>
          <button type="button" className="pointer-events-auto rounded border border-white/20 px-2 py-0.5 hover:border-lc-volt" onClick={() => void end()}>
            End
          </button>
        </div>
      )}
    </div>
  );
}
