/**
 * Images made by an image model the node can reach over an OpenAI-compatible images endpoint (a local server on the
 * node's GPU such as LocalAI or a ComfyUI bridge, or a provider): OVERLINE_NODE_IMAGE_URL, OVERLINE_NODE_IMAGE_MODEL,
 * OVERLINE_NODE_IMAGE_KEY. Without one, the node does not offer `forge.image`, and the game keeps its own art.
 *
 * The prompt is shaped by what the image is for, and always asks for invented brands only: the game never shows a real
 * company's mark.
 */
import type { ImageForgeInput } from "../../../src/lib/node/protocol";
import type { Engine } from "../jobs";

export function imageBackend(): { url: string; model: string; key?: string } | null {
  const url = process.env.OVERLINE_NODE_IMAGE_URL;
  if (!url) return null;
  return { url: url.replace(/\/+$/, ""), model: process.env.OVERLINE_NODE_IMAGE_MODEL ?? "default", key: process.env.OVERLINE_NODE_IMAGE_KEY };
}

const SHAPE: Record<ImageForgeInput["purpose"], string> = {
  "partner-board": "A clean, flat sponsor board graphic for a motorsport garage wall, bold invented brand mark and wordmark, high contrast, no real company names or logos",
  poster: "A motorsport team poster, dramatic lighting, invented team branding only, no real company names, logos or people",
  texture: "A seamless tileable texture, even lighting, no text",
};

export function imageEngine(backend = imageBackend()): Engine | null {
  if (!backend) return null;
  return async (input, progress) => {
    const job = input as ImageForgeInput;
    const prompt = `${SHAPE[job.purpose] ?? SHAPE.texture}. ${String(job.prompt ?? "").slice(0, 600)}`;
    const w = Math.max(256, Math.min(2048, Math.round(job.width || 1024)));
    const h = Math.max(256, Math.min(2048, Math.round(job.height || 1024)));
    progress(0.1);
    const res = await fetch(`${backend.url}/v1/images/generations`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(backend.key ? { authorization: `Bearer ${backend.key}` } : {}) },
      body: JSON.stringify({ model: backend.model, prompt, size: `${w}x${h}`, n: 1, response_format: "b64_json" }),
    });
    if (!res.ok) throw new Error(`image model answered ${res.status}`);
    const body = (await res.json()) as { data?: { b64_json?: string; url?: string }[] };
    const item = body.data?.[0];
    let bytes: Uint8Array;
    if (item?.b64_json) bytes = new Uint8Array(Buffer.from(item.b64_json, "base64"));
    else if (item?.url) bytes = new Uint8Array(await (await fetch(item.url)).arrayBuffer());
    else throw new Error("image model returned no image");
    const isPng = bytes[0] === 0x89 && bytes[1] === 0x50;
    const isJpg = bytes[0] === 0xff && bytes[1] === 0xd8;
    if (!isPng && !isJpg) throw new Error("image model returned something that is not a PNG or JPEG");
    progress(1);
    return { files: [{ name: isPng ? "image.png" : "image.jpg", type: isPng ? "image/png" : "image/jpeg", bytes }], meta: { model: backend.model, width: w, height: h } };
  };
}
