"use client";
/**
 * Overline's pit wall on screen: the engineer's OpenUI panel over the right of the HUD, drawn as it streams in.
 *
 * Its own small React root beside the game's canvas (like the radio's captions, nothing per frame). A button on the
 * panel is an order: it goes to `onOrder`, which hands it to the same functions the MFD uses, and the engineer
 * confirms on the radio. A follow-up button asks the engineer again.
 */
import { createRoot, type Root } from "react-dom/client";
import { useEffect, useState } from "react";
import { Renderer, type ActionEvent } from "@openuidev/react-lang";
import { pitWallLibrary } from "./pit-wall-library";
import { injectCinemaCss, radioChirp } from "./cinema";

export type PitWallOrder =
  | { type: "box"; compound: string; repair: boolean }
  | { type: "stayOut" }
  | { type: "engineMap"; map: number }
  | { type: "brakeBias"; pct: number };

/** Seconds a finished panel stays up with nobody looking at it */
const LINGER_S = 14;

interface View {
  program: string;
  streaming: boolean;
  source: "ai" | "game" | "";
  question: string;
  done: string;
  shownAt: number;
}

export class PitWallUi {
  private readonly el: HTMLDivElement;
  private readonly root: Root;
  private view: View = { program: "", streaming: false, source: "", question: "", done: "", shownAt: 0 };
  private hideTimer = 0;
  private hovered = false;

  constructor(
    host: HTMLElement,
    private readonly handlers: { onOrder: (o: PitWallOrder) => string | null; onAsk: (question: string) => void; volume?: () => number }
  ) {
    injectCinemaCss();
    this.el = document.createElement("div");
    Object.assign(this.el.style, { position: "absolute", right: "18px", top: "50%", transform: "translateY(-50%)", zIndex: "42", pointerEvents: "none" });
    this.el.addEventListener("pointerenter", () => {
      this.hovered = true;
      window.clearTimeout(this.hideTimer);
    });
    this.el.addEventListener("pointerleave", () => {
      this.hovered = false;
      this.armHide();
    });
    host.appendChild(this.el);
    this.root = createRoot(this.el);
    this.render();
  }

  /** A new question: the panel clears and waits for the first statements */
  begin(question: string) {
    window.clearTimeout(this.hideTimer);
    radioChirp(this.handlers.volume?.() ?? 0.6);
    this.view = { program: "", streaming: true, source: "", question, done: "", shownAt: performance.now() };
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
  }

  hide() {
    window.clearTimeout(this.hideTimer);
    this.view = { ...this.view, program: "", streaming: false, question: "" };
    this.render();
  }

  dispose() {
    window.clearTimeout(this.hideTimer);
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
    this.root.render(<Panel view={this.view} onAction={this.onAction} />);
  }
}

function Panel({ view, onAction }: { view: View; onAction: (e: ActionEvent) => void }) {
  const [, tick] = useState(0);
  // A ticking "thinking" bar while nothing has arrived yet
  useEffect(() => {
    if (!view.streaming || view.program) return;
    const t = window.setInterval(() => tick((n) => n + 1), 120);
    return () => window.clearInterval(t);
  }, [view.streaming, view.program]);
  if (!view.question && !view.program) return null;
  return (
    <div style={{ pointerEvents: "auto", display: "flex", flexDirection: "column", gap: 6, alignItems: "flex-end", animation: "none" }}>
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
