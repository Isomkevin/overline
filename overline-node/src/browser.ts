/**
 * The node's browser: a headless Chrome on the node's GPU, in which the game's own pages render its scenes at full
 * quality (environment bakes, streams). One browser, a page per job. Chrome is found at OVERLINE_NODE_CHROME, else
 * Playwright's own Chromium, else the installed Chrome. OVERLINE_NODE_ANGLE picks the graphics backend
 * (`default`: the GPU; `swiftshader`: software, for a machine without one).
 */
import { existsSync } from "node:fs";
import { chromium, type Browser, type Page } from "playwright-core";

let browser: Promise<Browser> | null = null;

const CANDIDATES = [
  process.env.OVERLINE_NODE_CHROME,
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
].filter(Boolean) as string[];

export function chromePath(): string | null {
  return CANDIDATES.find((p) => existsSync(p)) ?? null;
}

export function hasBrowser(): boolean {
  return !!chromePath();
}

export function getBrowser(): Promise<Browser> {
  if (browser) return browser;
  const exe = chromePath();
  if (!exe) return Promise.reject(new Error("no Chrome on this node (set OVERLINE_NODE_CHROME)"));
  const angle = process.env.OVERLINE_NODE_ANGLE ?? "default";
  const args = ["--no-sandbox", "--ignore-gpu-blocklist", "--enable-gpu", "--autoplay-policy=no-user-gesture-required", "--auto-accept-this-tab-capture", `--use-angle=${angle}`];
  if (angle === "swiftshader") args.push("--use-gl=angle", "--enable-unsafe-swiftshader");
  browser = chromium.launch({ executablePath: exe, args, headless: true });
  browser.catch(() => (browser = null));
  return browser;
}

/** A page with the game's storage set first (the player's settings, so the scene is theirs), at `w`×`h` */
export async function gamePage(storage: Record<string, string>, w = 1280, h = 720): Promise<Page> {
  const b = await getBrowser();
  const ctx = await b.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  await ctx.addInitScript((s: Record<string, string>) => {
    try {
      for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v);
    } catch {
      /* storage refused */
    }
  }, storage);
  const page = await ctx.newPage();
  page.on("close", () => void ctx.close().catch(() => {}));
  return page;
}

export async function closeBrowser(): Promise<void> {
  if (!browser) return;
  const b = await browser.catch(() => null);
  browser = null;
  await b?.close().catch(() => {});
}

/** The GPU the browser renders on, as WebGL names it */
export async function gpuName(): Promise<string | null> {
  try {
    const page = await gamePage({});
    await page.setContent("<canvas id=c></canvas>");
    const name = await page.evaluate(() => {
      const gl = (document.getElementById("c") as HTMLCanvasElement).getContext("webgl2");
      if (!gl) return null;
      const ext = gl.getExtension("WEBGL_debug_renderer_info");
      return String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    });
    await page.close();
    return name;
  } catch {
    return null;
  }
}
