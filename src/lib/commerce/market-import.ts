/**
 * The marketplace into the game: what the connected Overline Cloud server lists (free packages, and the paid ones this
 * account owns), brought in with one press.
 *
 * - On a copy that takes mods (the offline launcher, a clone's dev server: mod-manifest.ts `modsAvailableOn`), the
 *   package is installed whole, as the Mods panel installs one: circuits, cars, liveries and kits.
 * - On the web, where the game serves no package files, what is pure data comes in: a package's team kits are kept in
 *   this browser (team-kit.ts `importPackageKits`). Circuits, cars and liveries carry files, so those need the launcher;
 *   the answer says so, and what did come in.
 *
 * Either way the zip is checked as the catalogue states it (its size and SHA-256 as it downloads), then its mod.json is
 * checked as any package's is, before anything is kept.
 */
import { marketCatalogueUrl } from "./commerce";
import { downloadPackage, readCatalogue, type CatalogueEntry } from "@/lib/mods/mod-catalogue";
import { describePackage, installPackage, modsStorageAvailable, packageRoot, zipSource, type PackageSource } from "@/lib/mods/mod-store";
import { modDefinitions } from "@/lib/mods/mod-content";
import { modsAvailableOn, validateModManifest } from "@/lib/mods/mod-manifest";
import { importedKits, importPackageKits } from "@/lib/mods/team-kit";

export type MarketEntries = { ok: true; entries: CatalogueEntry[] } | { ok: false; reason: string };

/** What the marketplace offers this account: free packages and the paid ones it owns */
export async function marketEntries(signal?: AbortSignal): Promise<MarketEntries> {
  const url = await marketCatalogueUrl().catch(() => null);
  if (!url) return { ok: false, reason: "No Overline Cloud server with a marketplace is connected." };
  const read = await readCatalogue(url, window.location.origin, { signal });
  if (read.state === "ok") return { ok: true, entries: read.catalogue.packages };
  return { ok: false, reason: read.state === "unreachable" ? "The marketplace can't be reached right now." : "The marketplace sent nothing the game can read." };
}

export type ImportResult =
  | { ok: true; how: "installed" | "kits"; name: string; kits: number; left: string[] }
  | { ok: false; errors: string[] };

/** Whether this copy installs whole packages (else only their kits come in) */
export const takesWholePackages = (): boolean =>
  typeof window !== "undefined" && modsAvailableOn(window.location.hostname) && modsStorageAvailable();

/** Brings one marketplace package into the game */
export async function importFromMarket(entry: CatalogueEntry, opts: { signal?: AbortSignal; onProgress?: (received: number, total: number) => void } = {}): Promise<ImportResult> {
  const blob = await downloadPackage(entry, opts);
  const source: PackageSource = await zipSource(blob);
  return importPackageSource(source, { id: entry.id, hash: entry.hash }, takesWholePackages());
}

/** The rest of an import, once the package is in hand (and the step the checks drive) */
export async function importPackageSource(source: PackageSource, expected: { id: string; hash: string }, whole: boolean): Promise<ImportResult> {
  const known = modDefinitions();
  if (whole) {
    const r = await installPackage(source, known, expected);
    if (!r.ok) return { ok: false, errors: r.errors };
    return { ok: true, how: "installed", name: r.manifest.name, kits: r.manifest.kits?.length ?? 0, left: [] };
  }
  const d = await describePackage(source, known);
  if (!d.ok) return { ok: false, errors: d.errors };
  if (d.id !== expected.id || d.hash !== expected.hash) return { ok: false, errors: ["The package isn't the one the marketplace listed (its id or contents differ)"] };
  // the manifest again, for its kits (describePackage has checked it and its files)
  const root = packageRoot(source.paths) ?? "";
  const checked = validateModManifest(JSON.parse(new TextDecoder().decode(await source.read(`${root}mod.json`))), known);
  if (!checked.ok) return { ok: false, errors: checked.errors };
  const m = checked.manifest;
  const left: string[] = [];
  if (m.tracks?.length) left.push(`${m.tracks.length} circuit${m.tracks.length === 1 ? "" : "s"}`);
  if (m.cars?.length) left.push(`${m.cars.length} car${m.cars.length === 1 ? "" : "s"}`);
  const liveries = (m.skins?.length ?? 0) + (m.cars ?? []).reduce((n, c) => n + (c.skins?.length ?? 0), 0);
  if (liveries) left.push(liveries === 1 ? "1 livery" : `${liveries} liveries`);
  if (!m.kits?.length) {
    return { ok: false, errors: [`On the web the game takes team kits only. This package's ${left.join(", ")} come in through the offline launcher, which installs it whole.`] };
  }
  const n = importPackageKits(m);
  return { ok: true, how: "kits", name: m.name, kits: n, left };
}

/** Whether a marketplace package's kits are already here (brought in on the web) */
export const kitsImported = (packageId: string): boolean => importedKits().some((k) => k.packageId === packageId);
