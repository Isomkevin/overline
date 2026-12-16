/**
 * The booth on screen: each line as a lower-third caption, the speaker's name over it, while it is said (and a moment
 * after). Separate from the engineer's radio captions and styled differently: the broadcast's voice, not the team's.
 */
import type { CommentaryLine } from "./types";

const NAMES = { lead: "Nia Achieng", analyst: "Theo Brandt" } as const;
const ROLES = { lead: "Commentary", analyst: "Analysis" } as const;

export class CommentaryCaptions {
  private el: HTMLDivElement;
  private name: HTMLSpanElement;
  private text: HTMLSpanElement;
  private timer = 0;

  constructor(container: HTMLElement) {
    const el = document.createElement("div");
    el.setAttribute("role", "status");
    el.setAttribute("aria-live", "polite");
    el.className = "lc-commentary";
    el.style.cssText =
      "position:absolute;left:50%;bottom:clamp(140px,19vh,210px);transform:translateX(-50%) translateY(8px);max-width:min(640px,80vw);" +
      "padding:7px 12px 8px;border-left:3px solid #f2f3f5;background:linear-gradient(90deg,rgba(8,10,14,.82),rgba(8,10,14,.62));" +
      "color:#f2f3f5;font:500 14px/1.35 Inter,system-ui,sans-serif;pointer-events:none;opacity:0;transition:opacity .25s,transform .25s;z-index:30;border-radius:2px";
    const name = document.createElement("span");
    name.style.cssText = "display:block;font:700 10px/1.2 Inter,system-ui,sans-serif;letter-spacing:.12em;text-transform:uppercase;color:rgba(242,243,245,.65);margin-bottom:2px";
    const text = document.createElement("span");
    el.append(name, text);
    container.appendChild(el);
    this.el = el;
    this.name = name;
    this.text = text;
  }

  show(line: CommentaryLine): void {
    this.name.textContent = `${NAMES[line.speaker]} · ${ROLES[line.speaker]}${line.source === "ai" ? " · AI" : ""}`;
    this.text.textContent = line.text;
    this.el.style.borderLeftColor = line.tone === "serious" ? "#f43f5e" : line.speaker === "lead" ? "#f2f3f5" : "#7dd3fc";
    this.el.style.opacity = "1";
    this.el.style.transform = "translateX(-50%) translateY(0)";
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.hide(), 1800 + line.text.length * 62);
  }

  hide(): void {
    this.el.style.opacity = "0";
    this.el.style.transform = "translateX(-50%) translateY(8px)";
  }

  dispose(): void {
    window.clearTimeout(this.timer);
    this.el.remove();
  }
}

export const COMMENTATOR_NAMES = NAMES;
