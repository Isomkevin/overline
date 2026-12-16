/**
 * Team kits (mods/team-kit.ts): the package format's `kits`, a kit made in the game leaving as a package that installs
 * again, the chosen kit, and what a package switched off takes with it.
 *
 *   npx tsx scripts/verify/verify-team-kits.ts
 */
const store = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
  clear: () => store.clear(),
  key: () => null,
  length: 0,
} as Storage;

import { validateModManifest } from "@/lib/mods/mod-manifest";
import { modDefinitions, registerModContent } from "@/lib/mods/mod-content";
import { describePackage, zipSource } from "@/lib/mods/mod-store";
import { zipStored, crc32 } from "@/lib/mods/zip-writer";
import {
  activeKit,
  allKits,
  BUILT_IN_KITS,
  chooseKit,
  chosenKit,
  kitFromColour,
  kitPackManifest,
  myKits,
  removeMyKit,
  sanitizeKitColours,
  saveMyKit,
} from "@/lib/mods/team-kit";

let failed = 0;
const check = (ok: boolean, what: string) => {
  console.log(`${ok ? "ok  " : "FAIL"} ${what}`);
  if (!ok) failed++;
};

async function main() {
  const known = modDefinitions();

  // ---- the format ----
  const good = {
    format: 1,
    id: "maker.sunset-kit",
    name: "Sunset kit",
    version: "1.0.0",
    credit: { author: "Maker", license: "CC-BY-4.0" },
    kits: [{ id: "sunset", name: "Sunset", primary: "#FF7A1A", secondary: "#1b1d22", floor: "dark", wordmark: "SUNSET" }],
  };
  const v = validateModManifest(good, known);
  check(v.ok, "a package with only a kit is valid");
  if (v.ok) {
    const k = v.manifest.kits![0];
    check(k.primary === "#ff7a1a", "colours are kept lowercase");
    check(k.tertiary === "#f2f4f7" && k.helmet === "#ff7a1a" && k.accent === "#ff7a1a" && k.blanket === "#ff7a1a", "missing colours take their defaults");
    check(k.floor === "dark" && k.wordmark === "SUNSET", "floor and wordmark kept");
  }
  const bad = validateModManifest({ ...good, kits: [{ id: "Bad Id", name: "", primary: "orange", floor: "grey" }] }, known);
  check(!bad.ok && bad.errors.some((e) => e.includes("kits[0].primary")) && bad.errors.some((e) => e.includes("kits[0].floor")), "bad colours and floors are refused, by name");
  const nothing = validateModManifest({ ...good, kits: [] }, known);
  check(!nothing.ok && nothing.errors.some((e) => e.includes("kits")), "a package that adds nothing names kits among the things to add");

  // ---- the zip ----
  check(crc32(new TextEncoder().encode("123456789")) === 0xcbf43926, "crc32 matches the standard check value");
  const made = { ...kitFromColour("#2b6cff"), name: "Harbour", wordmark: "HARBOUR" };
  const manifest = kitPackManifest(made, "Kevin Boaz");
  check(manifest.id === "kevin-boaz.harbour", "a made kit's package id is author.name");
  const zip = zipStored([{ path: "mod.json", data: JSON.stringify(manifest) }]);
  const d = await describePackage(await zipSource(new Blob([zip as BlobPart])), known);
  check(d.ok && d.kits === 1 && d.cars === 0, "the exported zip reads back as a package with one kit");
  if (d.ok) check(/^[0-9a-f]{64}$/.test(d.hash), "and has a content hash to publish with");

  // ---- the kits on offer and the chosen one ----
  check(BUILT_IN_KITS.length >= 6 && new Set(BUILT_IN_KITS.map((k) => k.id)).size === BUILT_IN_KITS.length, "the game's kits have distinct ids");
  check(chosenKit("#ccff00") === undefined, "nothing chosen: the team wears its own colour");
  check(activeKit("#123456").primary === "#123456" && activeKit("#123456").id === null, "the team colour's own kit");

  if (v.ok) registerModContent([{ manifest: v.manifest, origin: { kind: "stored" } as never }]);
  const pkg = allKits().find((k) => k.id === "mod:maker.sunset-kit/sunset");
  check(!!pkg && pkg.source === "package" && pkg.author === "Maker", "a package's kit is on offer, named mod:<package>/<id>");
  chooseKit("mod:maker.sunset-kit/sunset");
  check(chosenKit("#ccff00")?.primary === "#ff7a1a", "choosing it dresses the team");
  registerModContent([]);
  check(chosenKit("#ccff00") === undefined, "switching the package off takes its kit with it: back to the team colour");

  const id = saveMyKit({ ...made });
  chooseKit(id);
  check(myKits().length === 1 && chosenKit("#ccff00")?.name === "Harbour", "a kit made here is kept and worn");
  saveMyKit({ ...made, id, primary: "#ffffff" });
  check(myKits().length === 1 && myKits()[0].primary === "#ffffff", "editing keeps one kit");
  removeMyKit(id);
  check(myKits().length === 0 && chosenKit("#ccff00") === undefined, "deleting it takes the team back to its colour");

  const s = sanitizeKitColours({ primary: "javascript:alert(1)", wordmark: "A\u0000B".repeat(20), floor: "x" }, kitFromColour("#ccff00"));
  check(s.primary === "#ccff00" && !/\u0000/.test(s.wordmark ?? "") && (s.wordmark?.length ?? 0) <= 24 && s.floor === "light", "kept kits are cleaned: bad colours, control characters, long words");

  // ---- the marketplace into the game ----
  {
    const { importPackageSource } = await import("@/lib/commerce/market-import");
    const kitZip = zipStored([{ path: "mod.json", data: JSON.stringify(good) }]);
    const src = await zipSource(new Blob([kitZip as BlobPart]));
    const dd = await describePackage(src, known);
    const r = dd.ok ? await importPackageSource(src, { id: dd.id, hash: dd.hash }, false) : null;
    check(!!r && r.ok && r.how === "kits" && r.kits === 1, "on the web a marketplace package's kits come in");
    check(allKits().some((k) => k.id === "mod:maker.sunset-kit/sunset" && k.source === "package"), "and are on offer from then on, no install needed");
    const again = dd.ok ? await importPackageSource(src, { id: dd.id, hash: dd.hash }, false) : null;
    check(!!again && again.ok && allKits().filter((k) => k.id === "mod:maker.sunset-kit/sunset").length === 1, "bringing it in again keeps one copy");
    const wrong = dd.ok ? await importPackageSource(src, { id: dd.id, hash: "0".repeat(64) }, false) : null;
    check(!!wrong && !wrong.ok, "a package that isn't the one listed is refused");
    const { removeImportedPackage } = await import("@/lib/mods/team-kit");
    chooseKit("mod:maker.sunset-kit/sunset");
    removeImportedPackage("maker.sunset-kit");
    check(chosenKit("#ccff00") === undefined, "removing it takes the kit away and the team back to its colour");
  }

  if (failed) {
    console.log(`${failed} check(s) failed.`);
    process.exit(1);
  }
  console.log("All team kit checks passed.");
}
void main();
