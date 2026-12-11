"use client";
/**
 * The briefing and the debrief on screen: letterbox bars, film grain, the graphic wiping in as it streams, and a
 * sting (the Overlord's low drop in its trials, a broadcast hit otherwise). Click, Enter or Space closes it; the
 * briefing also leaves by itself once the race is under way.
 */
import { createRoot, type Root } from "react-dom/client";
import { Renderer } from "@openuidev/react-lang";
import { broadcastLibrary } from "./broadcast-library";
import { broadcastHit, injectCinemaCss, overlordSting } from "./cinema";

interface View {
  kind: "briefing" | "debrief" | "";
  voice: "overlord" | "engineer";
  program: string;
  streaming: boolean;
  source: "ai" | "game" | "";
}

export class BroadcastUi {
  private readonly el: HTMLDivElement;
  private readonly root: Root;
  private view: View = { kind: "", voice: "engineer", program: "", streaming: false, source: "" };
  private timer = 0;

  constructor(
    host: HTMLElement,
    private readonly opts: { volume?: () => number; onClose?: () => void } = {}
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

  begin(kind: "briefing" | "debrief", voice: "overlord" | "engineer") {
    window.clearTimeout(this.timer);
    this.view = { kind, voice, program: "", streaming: true, source: "" };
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
    this.timer = window.setTimeout(() => this.close(), lingerS * 1000);
  }

  close = () => {
    if (!this.view.kind) return;
    window.clearTimeout(this.timer);
    this.view = { kind: "", voice: "engineer", program: "", streaming: false, source: "" };
    this.render();
    this.opts.onClose?.();
  };

  dispose() {
    window.clearTimeout(this.timer);
    window.removeEventListener("keydown", this.onKey, true);
    const root = this.root;
    queueMicrotask(() => root.unmount());
    this.el.remove();
  }

  private onKey = (e: KeyboardEvent) => {
    if (!this.view.kind) return;
    if (e.key === "Enter" || e.key === " " || e.key === "Escape") {
      e.stopPropagation();
      e.preventDefault();
      this.close();
    }
  };

  private render() {
    const v = this.view;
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
