// Race footage for the trailer on a software-rendered browser: an AI race on the autopilot, then its replay played
// at a quarter speed and filmed (sped back up afterwards: the replay is drawn four times as densely as live).
//   npm run dev; node record/race-footage.mjs  → record/out/race-footage.webm + race-footage.marks.json
import { chromium } from "playwright-core";
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
const URL = (process.env.APP_URL || "http://localhost:3000") + "/play?pitwall=showcase";
const OUT = path.resolve("record/out");
mkdirSync(OUT, { recursive: true });
const RACE_S = Number(process.env.RACE_S || 110);
const b = await chromium.launch({
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chrome" }),
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--hide-scrollbars", "--autoplay-policy=no-user-gesture-required"],
});
const ctx = await b.newContext({ viewport: { width: 1920, height: 1080 }, recordVideo: { dir: OUT, size: { width: 1920, height: 1080 } } });
const p = await ctx.newPage();
const T0 = Date.now();
const marks = [];
const mark = (w) => (marks.push({ t: (Date.now() - T0) / 1000, w }), console.log(((Date.now() - T0) / 1000).toFixed(1), w));
const wait = (ms) => p.waitForTimeout(ms);
await p.goto(URL, { timeout: 300000 });
await p.waitForSelector("text=RACE AI", { timeout: 240000 });
mark("menu");
await wait(6000);
await p.locator("text=GOT IT").click({ timeout: 5000 }).catch(() => {});
await wait(4000);
mark("menu-clean");
await wait(4000);
await p.locator("text=RACE AI").first().click();
await wait(3000);
await p.locator("text=START RACE").first().click();
await wait(5000);
await p.locator("text=SKIP").first().click({ timeout: 20000 }).catch(() => {});
mark("race");
await wait(4000);
await p.keyboard.press("p");
await wait(1500);
await p.keyboard.press("F8");
mark("tv");
await wait(RACE_S * 1000);
mark("race-end");
await p.keyboard.press("t");
await wait(5000);
const playBtn = () => p.locator('button[aria-label="Play replay"], button[aria-label="Pause replay"]').first();
const playing = async () => (await playBtn().getAttribute("aria-label", { timeout: 3000 }).catch(() => "")) === "Pause replay";
const setPlaying = async (on) => {
  for (let i = 0; i < 3 && (await playing()) !== on; i++) {
    await playBtn().evaluate((b) => b.click());
    await wait(700);
  }
  console.log("playing:", await playing());
};
await setPlaying(false);
// The replay bar hidden while filming (the keys still work)
const hideBar = (on) =>
  p.evaluate((on) => {
    const btn = [...document.querySelectorAll("button")].find((b) => /export clip/i.test(b.textContent || ""));
    let el = btn;
    for (let i = 0; i < 8 && el && el.parentElement && el.parentElement !== document.body; i++) {
      el = el.parentElement;
      if (el.getBoundingClientRect().height > 120) break;
    }
    if (el) el.style.visibility = on ? "hidden" : "";
    for (const k of document.querySelectorAll("kbd")) k.closest("div") && (k.closest("div").style.visibility = on ? "hidden" : "");
  }, on);
async function pass(name, back, playMs) {
  for (let i = 0; i < back; i++) {
    await p.keyboard.press("ArrowLeft");
    await wait(250);
  }
  await p.getByText("0.25×", { exact: true }).first().click().catch(() => {});
  await wait(800);
  // the speed button keeps the focus (Space would press it again): drop it, then play
  await setPlaying(true);
  await hideBar(true);
  mark(`${name}-start`);
  await wait(playMs);
  await hideBar(false);
  await setPlaying(false);
  mark(`${name}-end`);
}
await pass("tv", 8, Number(process.env.PASS_MS || 200000));
await p.keyboard.press("c");
await wait(1500);
await pass("cam2", 8, Number(process.env.PASS_MS || 200000));
const video = p.video();
await ctx.close();
await b.close();
const file = path.join(OUT, "race-footage.webm");
renameSync(await video.path(), file);
writeFileSync(path.join(OUT, "race-footage.marks.json"), JSON.stringify(marks, null, 1));
console.log("saved", file);
