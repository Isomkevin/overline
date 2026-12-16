/**
 * The people's faces, in the shipped models (public/models/crew): the garage staff and the mechanic have eyes with a
 * white, an iris and a pupil; hair shells carry UVs for their strands; the textures are lossless (PNG), so the masks'
 * exact codes survive; hair and brows are coded apart from the kit's dark trim (green between 0.5 and 0.97, red and blue
 * none), so no team colour ever reaches a person's hair; the face bones the face rig drives are in every skeleton.
 */
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";

let failed = 0;
const check = (ok: boolean, what: string) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failed++;
};

interface Gltf {
  meshes: { name: string; primitives: { attributes: Record<string, number>; material?: number }[] }[];
  materials: { name: string }[];
  images?: { mimeType?: string; bufferView: number }[];
  bufferViews: { byteOffset?: number; byteLength: number }[];
  nodes: { name?: string }[];
  skins?: { joints: number[] }[];
}

function readGlb(file: string): { json: Gltf; bin: Buffer } {
  const b = fs.readFileSync(file);
  const len = b.readUInt32LE(12);
  const json = JSON.parse(b.subarray(20, 20 + len).toString()) as Gltf;
  return { json, bin: b.subarray(20 + len + 8) };
}

async function main() {
  const dir = path.join(process.cwd(), "public/models/crew");
  for (const name of ["crew-a", "crew-b", "mech-a", "staff-m", "staff-f"]) {
    const { json, bin } = readGlb(path.join(dir, `${name}.glb`));
    console.log(name);
    const bones = new Set((json.skins?.[0]?.joints ?? []).map((i) => json.nodes[i].name));
    check(["head", "jaw", "eye.L", "eye.R", "oculi01.L", "oculi01.R"].every((b) => bones.has(b)), "the face rig's bones are in the skeleton (head, jaw, eyes, brows)");
    const imgs = json.images ?? [];
    check(imgs.length > 0 && imgs.every((i) => i.mimeType === "image/png"), "its texture is lossless (PNG)");
    const faced = name !== "crew-a" && name !== "crew-b";
    if (faced) {
      for (const side of ["eyeL", "eyeR"]) {
        const m = json.meshes.find((x) => x.name === side);
        const mats = (m?.primitives ?? []).map((p) => json.materials[p.material ?? -1]?.name ?? "");
        check(mats.some((n) => n.startsWith("eye-white")) && mats.some((n) => n.startsWith("eye-iris")) && mats.some((n) => n.startsWith("eye-pupil")), `${side}: a white, an iris and a pupil`);
      }
      const hair = json.meshes.find((x) => x.name === "hair");
      check(!!hair && hair.primitives.every((p) => p.attributes.TEXCOORD_0 !== undefined), "the hair shell has UVs for its strands");
    }
    // the mask: hair coded in green below the trim's full 1, never mixed with the kit's colours
    const view = json.bufferViews[imgs[0].bufferView];
    const png = bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength);
    const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
    let hairTexels = 0, mixed = 0;
    for (let i = 0; i < data.length; i += info.channels) {
      const r = data[i], g = data[i + 1], b = data[i + 2];
      if (g >= 118 && g <= 248 && r < 14 && b < 14) hairTexels++;
      // a kit colour with a partial green beside it: what a lossy format makes at the hairline
      else if (g > 20 && g < 235 && r > 20 && r < 235 && b < 14) mixed++;
    }
    if (faced) check(hairTexels > 2000, `hair and brows coded apart from the kit (${hairTexels} texels)`);
    check(mixed < 400, `no team colour bleeds into the trim or hair codes (${mixed} mixed texels)`);
  }
  if (failed) {
    console.log(`${failed} check(s) failed.`);
    process.exit(1);
  }
  console.log("All people and face checks passed.");
}
void main();
