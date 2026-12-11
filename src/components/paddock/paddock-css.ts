/** The Paddock's look: a carbon-dark team office, each staff member in their own colour */
export const PADDOCK_CSS = `
.pd-root { --ink: #e6ecf0; --dim: rgba(230,236,240,.6); --line: rgba(255,255,255,.08); --panel: rgba(16,19,24,.82);
  position: fixed; inset: 0; display: grid; grid-template-rows: auto 1fr auto; color: var(--ink); font-family: var(--font-geist, system-ui), system-ui, sans-serif;
  background: radial-gradient(ellipse at 20% -10%, rgba(204,255,0,.08), transparent 50%), radial-gradient(ellipse at 90% 110%, rgba(56,189,248,.08), transparent 50%),
  repeating-linear-gradient(45deg, #0b0e12 0 6px, #0d1015 6px 12px); overflow: hidden; }
.pd-loading { position: fixed; inset: 0; display: grid; place-items: center; background: #0b0e12; color: #ccff00; font: 800 13px system-ui; letter-spacing: .3em; text-transform: uppercase; }
.pd-label { display: block; font: 700 10px/1 var(--font-chakra, system-ui); letter-spacing: .18em; text-transform: uppercase; color: var(--dim); margin-bottom: 10px; }
.pd-top { display: flex; align-items: center; gap: 26px; padding: 14px 24px; border-bottom: 1px solid var(--line); background: rgba(8,10,13,.85); backdrop-filter: blur(8px); }
.pd-back { color: var(--dim); text-decoration: none; font: 700 12px system-ui; }
.pd-brand { font: italic 300 22px/1 var(--font-chakra, system-ui); letter-spacing: .12em; white-space: nowrap; }
.pd-brand b { font-weight: 900; color: #ccff00; }
.pd-team { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.pd-team b { font-size: 15px; } .pd-team span { color: var(--dim); font-size: 12px; }
.pd-demo { margin-left: 8px; font-style: normal; font-weight: 800; font-size: 10px; letter-spacing: .1em; text-transform: uppercase; color: #0b0d10; background: #f59e0b; padding: 2px 6px; }
.pd-kpis { margin-left: auto; display: flex; gap: 28px; }
.pd-kpi { display: flex; flex-direction: column; gap: 4px; min-width: 90px; }
.pd-kpi > span { font: 700 10px var(--font-chakra, system-ui); letter-spacing: .16em; text-transform: uppercase; color: var(--dim); }
.pd-kpi > b { font: 800 18px/1 system-ui; font-variant-numeric: tabular-nums; white-space: nowrap; }
.pd-kpi > small { color: var(--dim); font-size: 11px; white-space: nowrap; }
.pd-trust { width: 110px; height: 7px; background: rgba(255,255,255,.08); margin: 6px 0 2px; }
.pd-trust i { display: block; height: 100%; transition: width .6s; }
.pd-main { display: grid; grid-template-columns: 290px minmax(0, 1fr) 320px; gap: 0; min-height: 0; }
.pd-staff, .pd-side { padding: 18px 16px; overflow: auto; border-right: 1px solid var(--line); background: rgba(8,10,13,.45); }
.pd-side { border-right: 0; border-left: 1px solid var(--line); display: flex; flex-direction: column; gap: 22px; }
.pd-person { width: 100%; display: grid; grid-template-columns: 44px 1fr auto; gap: 12px; align-items: center; text-align: left; padding: 12px; margin-bottom: 8px;
  background: rgba(255,255,255,.02); border: 1px solid var(--line); color: inherit; cursor: pointer; position: relative; transition: background .2s, border-color .2s, transform .15s; }
.pd-person:hover { background: rgba(255,255,255,.05); transform: translateX(2px); }
.pd-person.on { border-color: var(--staff); background: linear-gradient(90deg, color-mix(in srgb, var(--staff) 16%, transparent), transparent); }
.pd-person.on::before { content: ""; position: absolute; left: -1px; top: -1px; bottom: -1px; width: 3px; background: var(--staff); }
.pd-avatar { width: 44px; height: 44px; display: grid; place-items: center; font: 900 15px var(--font-chakra, system-ui); color: #0b0d10; background: var(--staff, #ccff00); clip-path: polygon(12% 0, 100% 0, 88% 100%, 0 100%); }
.pd-avatar.big { width: 72px; height: 72px; font-size: 24px; }
.pd-person-text { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.pd-person-text b { font-size: 14px; } .pd-person-text small { color: var(--staff); font-weight: 700; font-size: 11px; }
.pd-person-text em { font-style: normal; color: var(--dim); font-size: 11px; line-height: 1.3; }
.pd-badge { font: 900 10px system-ui; text-transform: uppercase; letter-spacing: .06em; color: #0b0d10; background: var(--staff); padding: 3px 6px; }
.pd-ai { margin-top: 14px; color: var(--dim); font-size: 11px; line-height: 1.4; }
.pd-desk { padding: 18px 28px 20px; overflow: auto; display: flex; flex-direction: column; gap: 12px; min-width: 0; }
.pd-desk-head { display: flex; align-items: center; gap: 12px; }
.pd-desk-head .pd-label { margin: 0; }
.pd-writing { color: #ccff00; font: 700 12px system-ui; animation: pd-pulse 1s infinite; }
@keyframes pd-pulse { 50% { opacity: .4 } }
.pd-ghost { margin-left: auto; background: transparent; border: 1px solid var(--line); color: var(--ink); font: 700 12px system-ui; padding: 6px 12px; cursor: pointer; }
.pd-ghost:disabled { opacity: .4; }
.pd-paper { animation: pd-in .5s cubic-bezier(.2,.9,.2,1) both; }
@keyframes pd-in { from { opacity: 0; transform: translateY(12px) } }
.pd-empty { display: flex; flex-direction: column; align-items: center; gap: 14px; padding: 80px 0; color: var(--dim); }
.pd-memo { --s: var(--staff); background: var(--panel); border: 1px solid var(--line); border-top: 3px solid var(--staff); box-shadow: 0 20px 50px rgba(0,0,0,.4); }
.pd-memo > header { display: flex; gap: 16px; align-items: center; padding: 18px 22px 14px; border-bottom: 1px solid var(--line); }
.pd-memo > header h3 { margin: 6px 0 0; font: italic 800 24px/1.15 system-ui; letter-spacing: -.01em; }
.pd-memo-body { padding: 18px 22px; display: flex; flex-direction: column; gap: 16px; }
.pd-memo-body > * { animation: pd-in .45s cubic-bezier(.2,.9,.2,1) both; }
.pd-memo > footer { display: flex; align-items: baseline; gap: 12px; padding: 12px 22px 16px; border-top: 1px dashed var(--line); }
.pd-sign { font: italic 600 22px 'Brush Script MT', 'Segoe Script', cursive; color: var(--staff); }
.pd-para { margin: 0; font-size: 15px; line-height: 1.55; color: rgba(230,236,240,.9); max-width: 70ch; }
.pd-figs { display: flex; gap: 28px; flex-wrap: wrap; padding: 10px 0; border-top: 1px solid var(--line); border-bottom: 1px solid var(--line); }
.pd-fig { display: flex; flex-direction: column; gap: 4px; } .pd-fig b { font: 800 20px/1 system-ui; font-variant-numeric: tabular-nums; }
.pd-choices { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; }
.pd-card { display: flex; flex-direction: column; gap: 8px; padding: 14px; background: rgba(255,255,255,.03); border: 1px solid var(--line); transition: transform .15s, border-color .2s; }
.pd-card:hover { transform: translateY(-2px); border-color: color-mix(in srgb, var(--staff) 60%, transparent); }
.pd-card.pd-short { opacity: .55; }
.pd-card-top { display: flex; justify-content: space-between; align-items: center; }
.pd-area { font: 800 10px system-ui; letter-spacing: .14em; text-transform: uppercase; color: var(--staff); }
.pd-cost { font: 900 18px system-ui; font-variant-numeric: tabular-nums; }
.pd-card-title { font-size: 15px; line-height: 1.25; }
.pd-gain { color: #ccff00; font: 700 13px system-ui; }
.pd-detail { color: var(--dim); font-size: 12px; line-height: 1.4; flex: 1; }
.pd-levels { display: flex; gap: 4px; } .pd-levels span { flex: 1; height: 5px; background: rgba(255,255,255,.08); }
.pd-levels span.on { background: var(--staff); } .pd-levels span.next { background: repeating-linear-gradient(90deg, var(--staff) 0 3px, transparent 3px 6px); }
.pd-warn { color: #ef4444; font: 800 12px system-ui; text-transform: uppercase; letter-spacing: .08em; }
.pd-ok { color: #ccff00; font: 800 12px system-ui; }
.pd-call { font: 900 12px system-ui; letter-spacing: .06em; text-transform: uppercase; padding: 9px 12px; cursor: pointer; transition: filter .15s, transform .1s; }
.pd-call:hover:not(:disabled) { filter: brightness(1.15); transform: translateY(-1px); }
.pd-call:disabled { opacity: .35; cursor: default; }
.pd-calls { display: flex; gap: 10px; flex-wrap: wrap; }
.pd-stints { display: flex; gap: 4px; } .pd-stints span { flex: 1; border-top: 4px solid; padding-top: 6px; font: 700 11px system-ui; color: var(--dim); }
.pd-ref { font: 900 11px ui-monospace, monospace; color: #0b0d10; background: #f59e0b; padding: 2px 6px; }
.pd-risk { font: 800 11px system-ui; }
.pd-riskbar { height: 4px; background: rgba(255,255,255,.08); } .pd-riskbar span { display: block; height: 100%; }
.pd-clause { padding: 12px 14px; background: rgba(245,158,11,.06); border-left: 3px solid #f59e0b; }
.pd-clause-head { font: 800 13px system-ui; display: flex; gap: 8px; align-items: center; }
.pd-clause p { margin: 8px 0; font: 14px/1.5 Georgia, 'Times New Roman', serif; color: rgba(230,236,240,.88); }
.pd-clause code { font: 11px ui-monospace, monospace; color: var(--dim); }
.pd-grey { font-family: system-ui !important; font-size: 12px !important; color: #f59e0b !important; }
.pd-hearing { padding: 18px; background: #f3efe6; color: #1b1b1b; font-family: Georgia, serif; position: relative; }
.pd-hearing span { color: #6b6b6b !important; }
.pd-hearing p { font-size: 15px; line-height: 1.55; }
.pd-hearing-foot { display: flex; align-items: center; gap: 16px; font-family: system-ui; font-weight: 700; font-size: 13px; }
.pd-stamp { border: 3px solid; padding: 4px 12px; font: 900 18px system-ui; letter-spacing: .2em; text-transform: uppercase; transform: rotate(-5deg); animation: pd-stamp .45s cubic-bezier(.2,.9,.2,1) .4s both; }
@keyframes pd-stamp { from { transform: rotate(-5deg) scale(2.4); opacity: 0 } }
.pd-decided { color: #ccff00; font: 800 13px system-ui; }
.pd-ask { display: flex; gap: 8px; margin-top: auto; }
.pd-ask input { flex: 1; background: rgba(255,255,255,.04); border: 1px solid var(--line); color: var(--ink); padding: 10px 12px; font: 14px system-ui; }
.pd-ask button { background: #ccff00; color: #0b0d10; border: 0; font: 900 12px system-ui; text-transform: uppercase; padding: 0 16px; cursor: pointer; }
.pd-line { display: flex; justify-content: space-between; gap: 10px; padding: 7px 0; border-bottom: 1px solid var(--line); font-size: 12px; line-height: 1.35; }
.pd-line b { white-space: nowrap; } .pd-line span { color: rgba(230,236,240,.82); }
.pd-line .neg { color: #ef4444; } .pd-line .pos { color: #ccff00; }
.pd-none { color: var(--dim); font-size: 12px; }
.pd-v { font: 900 10px system-ui; text-transform: uppercase; letter-spacing: .08em; padding: 2px 5px; height: fit-content; }
.pd-v-pending { background: rgba(255,255,255,.1); } .pd-v-upheld { background: #ef4444; color: #0b0d10; } .pd-v-warning { background: #f59e0b; color: #0b0d10; } .pd-v-dismissed { background: #ccff00; color: #0b0d10; }
.pd-rules { border-top: 1px solid var(--line); background: rgba(8,10,13,.92); max-height: 48vh; display: flex; flex-direction: column; }
.pd-rules-tab { background: none; border: 0; color: var(--ink); text-align: left; padding: 10px 24px; font: 800 13px system-ui; cursor: pointer; }
.pd-rules-tab small { color: var(--dim); font-weight: 500; margin-left: 8px; }
.pd-rules-list { overflow: auto; padding: 0 24px 18px; display: grid; grid-template-columns: repeat(auto-fit, minmax(380px, 1fr)); gap: 12px; }
.pd-toast { position: fixed; bottom: 24px; left: 50%; transform: translateX(-50%); background: #ccff00; color: #0b0d10; font: 800 14px system-ui; padding: 12px 18px; box-shadow: 0 10px 30px rgba(0,0,0,.5); animation: pd-in .25s ease-out; z-index: 10; }
.pd-toast.bad { background: #ef4444; color: #fff; }
@media (max-width: 1200px) { .pd-main { grid-template-columns: 240px minmax(0,1fr); } .pd-side { display: none; } .pd-kpis { gap: 16px; } }
`;
