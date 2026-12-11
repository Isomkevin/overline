// Records the Paddock segment of Overline's Burn the Chat video: the staff's memos drawing themselves, a package
// funded, a race plan and a grey-area play adopted, a protest lodged and the stewards' ruling stamped.
//   npm run dev   then   node record/record-paddock.mjs     → record/out/paddock.mp4
// With a race engineer AI set in Settings the memos are written live; without one the game writes them.
import { chromium } from "playwright-core";
import { execFileSync } from "node:child_process";
import { mkdirSync, renameSync, rmSync } from "node:fs";
import path from "node:path";

const URL = (process.env.APP_URL || "http://localhost:3000") + "/paddock";
const OUT = path.resolve("record/out");
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chrome" }), args: ["--hide-scrollbars"] });
const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, recordVideo: { dir: OUT, size: { width: 1920, height: 1080 } } });
const page = await ctx.newPage();
const wait = (ms) => page.waitForTimeout(ms);
// RAW=1: no cards or captions burnt in (the trailer is edited afterwards); moments go to record/out/paddock.marks.json
const RAW = !!process.env.RAW;
const T0 = Date.now();
const marks = [];
const mark = (what) => marks.push({ t: (Date.now() - T0) / 1000, what });
await page.goto(URL, { timeout: 240_000 });
// Filmed at 1920 x 1080 with the page zoomed, so the interface reads large on a phone (after load: Next.js
// replaces the head while it hydrates); the Next.js dev badge hidden
await page.addStyleTag({ content: "html{zoom:1.333} nextjs-portal{display:none!important}" });
await page.addStyleTag({
  content: `#rec-cap{position:fixed;left:50%;bottom:34px;transform:translateX(-50%);z-index:9998;max-width:1000px;padding:14px 24px;border-radius:12px;background:rgba(8,9,13,.92);border:1px solid #262b3d;color:#f5f7fa;font:700 24px/1.3 "LC Chakra Ext",system-ui;text-align:center;opacity:0;transition:opacity .35s}#rec-cap.on{opacity:1}#rec-cap b{color:#ccff00}
#rec-card{position:fixed;inset:0;z-index:9999;display:grid;place-items:center;background:radial-gradient(ellipse at 50% 40%,#1b1f2b,#08090d 70%);color:#f5f7fa;text-align:center;transition:opacity .6s;font-family:"LC Chakra Ext",system-ui}
#rec-card .t{font-size:84px;font-weight:800;font-style:italic;text-transform:uppercase;letter-spacing:-.01em}#rec-card .t b{color:#ccff00}#rec-card .s{font-size:26px;opacity:.8;margin-top:12px}#rec-card .b{margin-top:34px;font-size:16px;opacity:.55;letter-spacing:.25em;text-transform:uppercase}`,
});
const caption = (h) => RAW ? Promise.resolve(void mark("cap:" + h)) : page.evaluate((h) => {
  let c = document.getElementById("rec-cap");
  if (!c) ((c = document.createElement("div")), (c.id = "rec-cap"), document.body.appendChild(c));
  c.innerHTML = h;
  c.classList.toggle("on", !!h);
}, h);
const card = async (t, s, b, ms) => {
  if (RAW) return void mark("card:" + t);
  await page.evaluate(([t, s, b]) => {
    const d = document.createElement("div");
    d.id = "rec-card";
    d.innerHTML = `<div><div class="t">${t}</div><div class="s">${s}</div><div class="b">${b}</div></div>`;
    document.body.appendChild(d);
  }, [t, s, b]);
  await wait(ms);
  await page.evaluate(() => ((document.getElementById("rec-card").style.opacity = "0"), setTimeout(() => document.getElementById("rec-card")?.remove(), 700)));
  await wait(700);
};
const memoReady = () => page.waitForFunction(() => !document.querySelector(".pd-scan") && document.querySelector(".pd-memo"), null, { timeout: 60_000 });
const click = async (loc) => {
  if (!(await loc.count())) return false;
  await loc.first().scrollIntoViewIfNeeded();
  await loc.first().hover();
  await wait(500);
  await loc.first().click();
  return true;
};

await card("The <b>Paddock</b>", "Run the team between races. Your staff write to you; you decide.", "Overline · Built with OpenUI", 3000);
await memoReady();
await caption("The game draws the standings, budget and ledger. The <b>memo window</b> is the staff's, in OpenUI.");
await wait(3800);
await caption("The Technical Director spends where <b>your driving</b> loses time");
await click(page.locator(".pd-call", { hasText: /approve/i }));
await wait(2600);
await page.click("text=Tomás Reyes");
await memoReady();
await caption("The strategist plans the next round: it shows up in the <b>race briefing</b>");
await wait(2500);
await click(page.locator(".pd-call", { hasText: /adopt/i }));
await wait(2400);
await page.click("text=Odile Marchetti");
await memoReady();
await caption("The loophole specialist quotes the rulebook <b>read from the game's own code</b>");
await wait(3500);
await page.mouse.wheel(0, 300);
await click(page.locator(".pd-call", { hasText: /adopt play/i }));
await wait(1500);
await click(page.locator(".pd-call", { hasText: /protest/i }));
await wait(2400);
await page.mouse.wheel(0, -600);
await page.click("text=The Stewards");
await memoReady();
await caption("And the stewards rule: fines, warnings and your <b>reputation</b> on the line");
await wait(4500);
await caption("");
await card("Every memo is a live <b>OpenUI</b> screen", "Overline: an AI racing game with a pit wall that talks back", "OpenUI · @openuidev · #BurnTheChat", 3200);
const video = page.video();
await ctx.close();
await browser.close();
const webm = await video.path();
const mp4 = path.join(OUT, RAW ? "paddock-raw.mp4" : "paddock.mp4");
if (RAW) (await import("node:fs")).writeFileSync(path.join(OUT, "paddock.marks.json"), JSON.stringify(marks, null, 1));
execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", webm, "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", "-movflags", "+faststart", mp4]);
rmSync(webm, { force: true });
console.log("Saved", mp4);
