/**
 * The memos' look (the OpenUI components of lib/paddock/paddock-library), in the game's own tokens and type: carbon
 * cards on the void, Chakra for headings, Geist for copy, Geist Mono for figures, volt for the player's actions,
 * each staff member's colour as an accent only. The page around them is built from the UI kit (Paddock.tsx).
 */
const HEAD = `"LC Chakra Ext", var(--font-chakra), "Segoe UI", system-ui, sans-serif`;
const BODY = `"LC Geist Ext", var(--font-geist), ui-sans-serif, system-ui, sans-serif`;
const MONO = `"LC Geist Mono Ext", var(--font-geist-mono), ui-monospace, monospace`;

export const PADDOCK_CSS = `
.pd-label { display: block; font: 700 11px/1 ${HEAD}; letter-spacing: .14em; text-transform: uppercase; color: var(--color-lc-slate); }
.pd-memo { --s: var(--staff); font-family: ${BODY}; color: var(--color-lc-chalk); }
.pd-memo > header { display: flex; gap: 14px; align-items: center; padding: 0 0 14px; border-bottom: 1px solid var(--color-lc-line); }
.pd-memo > header h3 { margin: 6px 0 0; font: 700 24px/1.15 ${HEAD}; letter-spacing: -.005em; color: var(--color-lc-chalk); }
.pd-memo-body { padding: 16px 0; display: flex; flex-direction: column; gap: 16px; }
.pd-memo-body > * { animation: pd-in .45s cubic-bezier(.2,.9,.2,1) both; }
.pd-memo > footer { display: flex; align-items: baseline; gap: 12px; padding: 12px 0 0; border-top: 1px dashed var(--color-lc-line); color: var(--color-lc-slate); font-size: 13px; }
.pd-avatar { flex: none; width: 44px; height: 44px; border-radius: 50%; display: grid; place-items: center; font: 700 15px ${HEAD}; color: var(--color-lc-void); background: var(--staff, var(--color-lc-volt)); }
.pd-sign { font: italic 600 20px ${HEAD}; color: var(--staff); letter-spacing: .02em; }
.pd-para { margin: 0; font-size: 15px; line-height: 1.55; color: var(--color-lc-fog); max-width: 72ch; }
.pd-figs { display: flex; gap: 10px; flex-wrap: wrap; }
.pd-fig { display: flex; flex-direction: column; gap: 6px; min-width: 120px; padding: 10px 12px; border-radius: 10px; border: 1px solid var(--color-lc-line); background: var(--color-lc-well); }
.pd-fig b { font: 600 20px/1 ${MONO}; font-variant-numeric: tabular-nums; color: var(--color-lc-chalk); }
.pd-choices { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 10px; }
.pd-card { display: flex; flex-direction: column; gap: 8px; padding: 14px; border-radius: 12px; background: color-mix(in srgb, var(--color-lc-carbon) 82%, transparent); border: 1px solid rgba(255,255,255,.09); transition: transform .15s, border-color .2s; }
.pd-card:hover { transform: translateY(-2px); border-color: color-mix(in srgb, var(--staff) 60%, transparent); }
.pd-card.pd-short { opacity: .55; }
.pd-card-top { display: flex; justify-content: space-between; align-items: center; }
.pd-area { font: 700 10px ${HEAD}; letter-spacing: .14em; text-transform: uppercase; color: var(--staff); }
.pd-cost { font: 600 18px ${MONO}; font-variant-numeric: tabular-nums; }
.pd-card-title { font: 600 15px/1.25 ${HEAD}; }
.pd-gain { color: var(--color-lc-gain); font: 600 13px ${MONO}; }
.pd-detail { color: var(--color-lc-slate); font-size: 12px; line-height: 1.45; flex: 1; }
.pd-levels { display: flex; gap: 4px; } .pd-levels span { flex: 1; height: 5px; border-radius: 3px; background: var(--color-lc-titanium); }
.pd-levels span.on { background: var(--staff); } .pd-levels span.next { background: repeating-linear-gradient(90deg, var(--staff) 0 3px, transparent 3px 6px); }
.pd-warn { color: var(--color-lc-loss-ink); font: 700 12px ${HEAD}; text-transform: uppercase; letter-spacing: .08em; }
.pd-ok { color: var(--color-lc-gain); font: 700 12px ${HEAD}; }
.pd-call { font: 700 14px ${HEAD}; letter-spacing: .02em; padding: 0 16px; height: 40px; border-radius: 999px; cursor: pointer; transition: filter .15s, transform .1s, background .15s; }
.pd-call:hover:not(:disabled) { filter: brightness(1.12); transform: translateY(-1px); }
.pd-call:disabled { opacity: .4; cursor: default; }
.pd-calls { display: flex; gap: 10px; flex-wrap: wrap; }
.pd-stints { display: flex; gap: 4px; } .pd-stints span { flex: 1; border-top: 4px solid; padding-top: 6px; font: 600 11px ${MONO}; color: var(--color-lc-slate); }
.pd-ref { font: 600 11px ${MONO}; color: var(--color-lc-void); background: var(--color-lc-caution); padding: 2px 6px; border-radius: 4px; }
.pd-risk { font: 600 11px ${MONO}; }
.pd-riskbar { height: 4px; border-radius: 2px; background: var(--color-lc-titanium); overflow: hidden; } .pd-riskbar span { display: block; height: 100%; }
.pd-clause { padding: 12px 14px; border-radius: 10px; background: var(--color-lc-well); border: 1px solid var(--color-lc-line); border-left: 3px solid var(--color-lc-caution); }
.pd-clause-head { font: 700 14px ${HEAD}; display: flex; gap: 8px; align-items: center; }
.pd-clause p { margin: 8px 0; font: 14px/1.5 ${BODY}; color: var(--color-lc-fog); }
.pd-clause code { font: 11px ${MONO}; color: var(--color-lc-dim); }
.pd-grey { font-size: 12px !important; color: var(--color-lc-caution) !important; }
.pd-hearing { padding: 16px 18px; border-radius: 12px; background: var(--color-lc-well); border: 1px solid var(--color-lc-keyline); position: relative; overflow: hidden; }
.pd-hearing::before { content: ""; position: absolute; inset: 0 0 auto 0; height: 3px; background: repeating-linear-gradient(90deg, var(--color-lc-chalk) 0 12px, var(--color-lc-void) 12px 24px); opacity: .6; }
.pd-hearing p { font-size: 15px; line-height: 1.55; color: var(--color-lc-fog); }
.pd-hearing-foot { display: flex; align-items: center; gap: 16px; font: 600 13px ${MONO}; }
.pd-stamp { border: 3px solid; border-radius: 6px; padding: 4px 12px; font: 800 18px ${HEAD}; letter-spacing: .2em; text-transform: uppercase; transform: rotate(-5deg); animation: pd-stamp .45s cubic-bezier(.2,.9,.2,1) .4s both; }
@keyframes pd-stamp { from { transform: rotate(-5deg) scale(2.4); opacity: 0 } }
@keyframes pd-in { from { opacity: 0; transform: translateY(10px) } }
@keyframes pd-write { 0%, 100% { opacity: .35 } 50% { opacity: 1 } }
.pd-writing { animation: pd-write 1.1s ease-in-out infinite; }
.pd-window-in { animation: pd-in .4s cubic-bezier(.2,.9,.2,1) both; }
.pd-scan { position: relative; }
.pd-scan::after { content: ""; position: absolute; left: 0; right: 0; top: 0; height: 2px; background: linear-gradient(90deg, transparent, var(--staff), transparent); animation: pd-scanline 1.6s linear infinite; pointer-events: none; }
@keyframes pd-scanline { from { top: 0 } to { top: 100% } }
`;
