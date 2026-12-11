"use client";
/**
 * The briefing and the debrief on screen: letterbox bars, film grain, the graphic wiping in as it streams, and a
 * sting (the Overlord's low drop in its trials, a broadcast hit otherwise). Click, Enter or Space closes it; the
 * briefing also leaves by itself once the race is under way.
 *
 * With the car moving it never takes the screen: the same graphic comes in as a see-through card at the top left
 * ("hud" mode), takes no driving keys (Space is boost), fades back after a few seconds, and switches off with the
 * × or Enter.
 */
import { createRoot, type Root } from "react-dom/client";
import { Renderer } from "@openuidev/react-lang";
import { broadcastLibrary } from "./broadcast-library";
import { broadcastHit, injectCinemaCss, overlordSting, radioOff } from "./cinema";

export type BroadcastMode = "cinema" | "hud";

interface View {
  kind: "briefing" | "debrief" | "";
  voice: "overlord" | "engineer";
  mode: BroadcastMode;
  program: string;
  streaming: boolean;
  source: "ai" | "game" | "";
  dim: boolean;
  leaving: boolean;
}

const EMPTY: View = { kind: "", voice: "engineer", mode: "cinema", program: "", streaming: false, source: "", dim: false, leaving: false };

export class BroadcastUi {
  private readonly el: HTMLDivElement;
  private readonly root: Root;
  private view: View = EMPTY;
  private timer = 0;
  private dimTimer = 0;

  constructor(
    host: HTMLElement,
    private readonly opts: { volume?: () => number; onClose?: () => void; canKeyDismiss?: (code: string) => boolean } = {}
  ) {
    injectCinemaCss();
    this.el = document.createElement("div");
    Object.assign(this.el.style, { position: "absolute", inset: "0", zIndex: "44", pointerEvents: "none" });
    host.appendChild(this.el);
    this.root = createRoot(this.el);
    window.addEventListener("keydown", this.onKey, true);
    this.render();
  }

  get open(): boolean {
    return this.view.kind !== "";
  }
  get kind() {
    return this.view.kind;
  }

  get mode(): BroadcastMode {
    return this.view.mode;
  }

  begin(kind: "briefing" | "debrief", voice: "overlord" | "engineer", mode: BroadcastMode = "cinema") {
    window.clearTimeout(this.timer);
    window.clearTimeout(this.dimTimer);
    this.view = { ...EMPTY, kind, voice, mode, streaming: true };
    const v = this.opts.volume?.() ?? 0.6;
    if (voice === "overlord") overlordSting(v);
    else broadcastHit(v);
    this.render();
  }

  stream(program: string) {
    if (!this.view.kind) return;
    this.view = { ...this.view, program, streaming: true };
    this.render();
  }

  finish(program: string, source: "ai" | "game", lingerS: number) {
    if (!this.view.kind) return;
    this.view = { ...this.view, program, streaming: false, source };
    this.render();
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.close(), (this.view.mode === "hud" ? Math.min(lingerS, 22) : lingerS) * 1000);
    if (this.view.mode === "hud") this.dimTimer = window.setTimeout(() => this.view.kind && this.set({ dim: true }), 6000);
  }

  close = () => {
    if (!this.view.kind || this.view.leaving) return;
    window.clearTimeout(this.timer);
    window.clearTimeout(this.dimTimer);
    if (this.view.mode === "hud") {
      // Switched off like the pit wall's panels
      radioOff(this.opts.volume?.() ?? 0.6);
      this.set({ leaving: true });
      this.timer = window.setTimeout(() => this.clear(), 340);
      return;
    }
    this.clear();
  };

  private clear() {
    this.view = EMPTY;
    this.render();
    this.opts.onClose?.();
  }

  private set(patch: Partial<View>) {
    this.view = { ...this.view, ...patch };
    this.render();
  }

  dispose() {
    window.clearTimeout(this.timer);
    window.clearTimeout(this.dimTimer);
    window.removeEventListener("keydown", this.onKey, true);
    const root = this.root;
    queueMicrotask(() => root.unmount());
    this.el.remove();
  }

  private onKey = (e: KeyboardEvent) => {
    if (!this.view.kind) return;
    if (this.view.mode === "hud") {
      // Driving keys pass through; only an unbound Enter switches the card off
      if ((e.code === "Enter" || e.code === "NumpadEnter") && !e.repeat && (this.opts.canKeyDismiss?.(e.code) ?? true)) {
        e.preventDefault();
        this.close();
      }
      return;
    }
    if (e.key === "Enter" || e.key === " " || e.key === "Escape") {
      e.stopPropagation();
      e.preventDefault();
      this.close();
    }
  };

  private render() {
    const v = this.view;
    if (v.kind && v.mode === "hud") {
      this.root.render(
        <div className={`bc-hud bc-v-${v.voice}${v.dim ? " bc-dim" : ""}${v.leaving ? " pw-leaving" : ""}`} onPointerEnter={() => v.dim && this.set({ dim: false })}>
          <button className="pw-x" onClick={() => this.close()} title="Switch it off (Enter)">
            Off <kbd>⏎</kbd>
          </button>
          <div className="bc-stage">
            {v.program ? (
              <Renderer response={v.program} library={broadcastLibrary} isStreaming={v.streaming} />
            ) : (
              <div style={{ padding: "14px 18px", background: "rgba(8,10,14,.7)", borderLeft: `3px solid ${v.voice === "overlord" ? "#ef233c" : "#ccff00"}`, font: "800 13px system-ui", letterSpacing: ".3em", color: v.voice === "overlord" ? "#ef233c" : "#ccff00", textTransform: "uppercase" }}>
                {v.voice === "overlord" ? "✶ The Overlord speaks" : v.kind === "briefing" ? "Race briefing" : "Debrief"}
              </div>
            )}
          </div>
        </div>
      );
      return;
    }
    this.root.render(
      v.kind ? (
        <div className={`bc-overlay bc-v-${v.voice}`} onClick={() => this.close()}>
          <div className="bc-letter top" />
          <div className="bc-letter bottom" />
          <div className="bc-grain" />
          <div className="bc-stage" onClick={(e) => e.stopPropagation()}>
            {v.program ? (
              <Renderer response={v.program} library={broadcastLibrary} isStreaming={v.streaming} />
            ) : (
              <div style={{ font: "800 13px system-ui", letterSpacing: ".3em", color: v.voice === "overlord" ? "#ef233c" : "#ccff00", textTransform: "uppercase" }}>
                {v.voice === "overlord" ? "✶ The Overlord speaks" : v.kind === "briefing" ? "Race briefing" : "Debrief"}
              </div>
            )}
          </div>
          {!v.streaming && (
            <div className="bc-hint">
              {v.source === "ai" ? (v.voice === "overlord" ? "drawn by the Overlord" : "drawn by the engineer AI") : "drawn by the game"} · OpenUI · Enter to continue
            </div>
          )}
        </div>
      ) : null
    );
  }
}
