"use client";
/**
 * Overline's pit wall on screen: the engineer's OpenUI panel over the right of the HUD, drawn as it streams in.
 *
 * Its own small React root beside the game's canvas (like the radio's captions, nothing per frame). A button on the
 * panel is an order: it goes to `onOrder`, which hands it to the same functions the MFD uses, and the engineer
 * confirms on the radio. A follow-up button asks the engineer again.
 *
 * It never blocks the drive: see-through over the track, fading back after a few seconds unless it's urgent or the
 * mouse is on it, and switched off like an old monitor with the × or Enter (when Enter isn't bound to a control).
 */
import { createRoot, type Root } from "react-dom/client";
import { useEffect, useState } from "react";
import { Renderer, type ActionEvent } from "@openuidev/react-lang";
import { pitWallLibrary } from "./pit-wall-library";
import { injectCinemaCss, radioChirp, radioOff } from "./cinema";

export type PitWallOrder =
  | { type: "box"; compound: string; repair: boolean }
  | { type: "stayOut" }
  | { type: "engineMap"; map: number }
  | { type: "brakeBias"; pct: number }
  /** The Paddock's decisions at the pit wall: move the plan's next stop; a new front wing at the next stop; a play stood down */
  | { type: "planStop"; lap: number; compound: string }
  | { type: "newWing" }
  | { type: "standDown"; ref: string };

/** Seconds a finished panel stays up with nobody looking at it */
const LINGER_S = 14;
/** Seconds before it fades back so the track shows through */
const GHOST_S = 5;

interface View {
  program: string;
  streaming: boolean;
  source: "ai" | "game" | "";
  question: string;
  done: string;
  shownAt: number;
  ghost: boolean;
  leaving: boolean;
}

export class PitWallUi {
  private readonly el: HTMLDivElement;
  private readonly root: Root;
  private view: View = { program: "", streaming: false, source: "", question: "", done: "", shownAt: 0, ghost: false, leaving: false };
  private hideTimer = 0;
  private ghostTimer = 0;
  private hovered = false;

  constructor(
    host: HTMLElement,
    private readonly handlers: {
      onOrder: (o: PitWallOrder) => string | null;
      onAsk: (question: string) => void;
      volume?: () => number;
      /** May this key switch the panel off right now (not typing on the radio, not bound to a control)? */
      canKeyDismiss?: (code: string) => boolean;
    }
  ) {
    injectCinemaCss();
    this.el = document.createElement("div");
    Object.assign(this.el.style, { position: "absolute", right: "18px", top: "50%", transform: "translateY(-50%)", zIndex: "42", pointerEvents: "none", maxWidth: "380px" });
    this.el.addEventListener("pointerenter", () => {
      this.hovered = true;
      window.clearTimeout(this.hideTimer);
      if (this.view.ghost) this.set({ ghost: false });
    });
    this.el.addEventListener("pointerleave", () => {
      this.hovered = false;
      this.armHide();
    });
    host.appendChild(this.el);
    this.root = createRoot(this.el);
    window.addEventListener("keydown", this.onKey, true);
    this.render();
  }

  get visible(): boolean {
    return !!(this.view.program || this.view.question) && !this.view.leaving;
  }

  /** Switched off with flair: the panel collapses to a line, then a dot, with the radio keying off. */
  dismiss = () => {
    if (!this.visible) return;
    window.clearTimeout(this.hideTimer);
    window.clearTimeout(this.ghostTimer);
    radioOff(this.handlers.volume?.() ?? 0.6);
    this.set({ leaving: true });
    this.hideTimer = window.setTimeout(() => this.hide(), 330);
  };

  private onKey = (e: KeyboardEvent) => {
    if ((e.code !== "Enter" && e.code !== "NumpadEnter") || e.repeat || !this.visible) return;
    if (this.handlers.canKeyDismiss && !this.handlers.canKeyDismiss(e.code)) return;
    e.preventDefault();
    this.dismiss();
  };

  private set(patch: Partial<View>) {
    this.view = { ...this.view, ...patch };
    this.render();
  }

  private armGhost() {
    window.clearTimeout(this.ghostTimer);
    if (/Wall\([^)]*"urgent"\)/.test(this.view.program.split("\n")[0] ?? "")) return;
    this.ghostTimer = window.setTimeout(() => !this.hovered && this.set({ ghost: true }), GHOST_S * 1000);
  }

  /** A new question: the panel clears and waits for the first statements */
  begin(question: string) {
    window.clearTimeout(this.hideTimer);
    window.clearTimeout(this.ghostTimer);
    radioChirp(this.handlers.volume?.() ?? 0.6);
    this.view = { program: "", streaming: true, source: "", question, done: "", shownAt: performance.now(), ghost: false, leaving: false };
    this.render();
  }

  stream(program: string) {
    this.view = { ...this.view, program, streaming: true };
    this.render();
  }

  finish(program: string, source: "ai" | "game") {
    if (/Wall\([^)]*"urgent"\)/.test(program.split("\n")[0] ?? "")) radioChirp(this.handlers.volume?.() ?? 0.6, true);
    this.view = { ...this.view, program, streaming: false, source };
    this.render();
    this.armHide();
    this.armGhost();
  }

  hide() {
    window.clearTimeout(this.hideTimer);
    window.clearTimeout(this.ghostTimer);
    this.view = { ...this.view, program: "", streaming: false, question: "", ghost: false, leaving: false };
    this.render();
  }

  dispose() {
    window.clearTimeout(this.hideTimer);
    window.clearTimeout(this.ghostTimer);
    window.removeEventListener("keydown", this.onKey, true);
    const root = this.root;
    // React refuses to unmount during a render; the session can end mid-frame
    queueMicrotask(() => root.unmount());
    this.el.remove();
  }

  private armHide() {
    window.clearTimeout(this.hideTimer);
    if (this.hovered || this.view.streaming) return;
    this.hideTimer = window.setTimeout(() => this.hide(), LINGER_S * 1000);
  }

  private onAction = (e: ActionEvent) => {
    const p = (e.params ?? {}) as Record<string, unknown>;
    let order: PitWallOrder | null = null;
    if (e.type === "Box") order = { type: "box", compound: String(p.compound ?? "medium"), repair: p.repair !== false };
    else if (e.type === "StayOut") order = { type: "stayOut" };
    else if (e.type === "EngineMap") order = { type: "engineMap", map: Number(p.map) };
    else if (e.type === "BrakeBias") order = { type: "brakeBias", pct: Number(p.pct) };
    else if (e.type === "PlanStop") order = { type: "planStop", lap: Number(p.lap), compound: String(p.compound ?? "medium") };
    else if (e.type === "NewWing") order = { type: "newWing" };
    else if (e.type === "StandDown") order = { type: "standDown", ref: String(p.ref ?? "") };
    else if (e.type === "continue_conversation") {
      const question = e.humanFriendlyMessage || String(p.context ?? "");
      if (question) this.handlers.onAsk(question);
      return;
    }
    if (!order) return;
    const done = this.handlers.onOrder(order);
    if (done) {
      this.view = { ...this.view, done };
      this.render();
      this.armHide();
    }
  };

  private render() {
    this.root.render(<Panel view={this.view} onAction={this.onAction} onDismiss={this.dismiss} />);
  }
}

function Panel({ view, onAction, onDismiss }: { view: View; onAction: (e: ActionEvent) => void; onDismiss: () => void }) {
  const [, tick] = useState(0);
  // A ticking "thinking" bar while nothing has arrived yet
  useEffect(() => {
    if (!view.streaming || view.program) return;
    const t = window.setInterval(() => tick((n) => n + 1), 120);
    return () => window.clearInterval(t);
  }, [view.streaming, view.program]);
  if (!view.question && !view.program) return null;
  return (
    <div className={`pw-host${view.ghost ? " pw-ghost" : ""}${view.leaving ? " pw-leaving" : ""}`} style={{ pointerEvents: "auto", display: "flex", flexDirection: "column", gap: 6, alignItems: "flex-end" }}>
      <button className="pw-x" onClick={onDismiss} title="Switch the panel off (Enter)">
        Off <kbd>⏎</kbd>
      </button>
      {view.question && (
        <div style={{ maxWidth: 340, padding: "4px 9px", borderRadius: 4, background: "rgba(8,10,14,.75)", color: "rgba(244,246,248,.75)", font: "600 12px system-ui, sans-serif" }}>
          <span style={{ color: "#ccff00", letterSpacing: ".1em", fontSize: 10, marginRight: 6 }}>YOU</span>
          {view.question}
        </div>
      )}
      {view.program ? (
        <Renderer response={view.program} library={pitWallLibrary} isStreaming={view.streaming} onAction={onAction} />
      ) : (
        <div style={{ width: 340, height: 64, borderRadius: 8, background: "rgba(10,12,16,.85)", borderLeft: "3px solid #ccff00", display: "flex", alignItems: "center", padding: "0 14px", gap: 10, color: "#ccff00", font: "700 11px system-ui", letterSpacing: ".12em" }}>
          PIT WALL
          <span style={{ flex: 1, height: 3, background: "rgba(204,255,0,.15)", borderRadius: 2, overflow: "hidden", position: "relative" }}>
            <span style={{ position: "absolute", top: 0, bottom: 0, width: "30%", background: "#ccff00", left: `${(performance.now() / 12) % 100}%` }} />
          </span>
        </div>
      )}
      {view.done && (
        <div style={{ padding: "5px 10px", borderRadius: 4, background: "#ccff00", color: "#0b0d10", font: "800 12px system-ui, sans-serif", letterSpacing: ".04em" }}>✓ {view.done}</div>
      )}
      {!view.streaming && view.source && (
        <div style={{ font: "600 10px system-ui, sans-serif", color: "rgba(244,246,248,.45)", letterSpacing: ".06em" }}>
          {view.source === "ai" ? "drawn by the engineer AI · OpenUI" : "drawn by the game · OpenUI"}
        </div>
      )}
    </div>
  );
}
