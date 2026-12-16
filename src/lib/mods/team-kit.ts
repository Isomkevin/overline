/**
 * Team kits: the look of the player's team away from the car. A kit dresses the pit crew (suit, panels, trim, helmet)
 * and the team's garage (the walls and bands, the screens' accent, the tyre blankets, the floor, the wordmark), in the
 * Paddock and in a race's pit lane.
 *
 * Kits come from three places, all data and never code:
 * - the game's own (`BUILT_IN_KITS`);
 * - packages: a `kits` list in a package's `mod.json` (mod-manifest.ts), from the Mods panel or the marketplace;
 * - the player: made in the kit editor, kept in this browser, and exportable as a package to publish.
 *
 * The chosen kit is kept per browser. With none chosen, the team's own colour makes the kit (`kitFromColour`), so a
 * team that never picks one looks as it always has.
 */

export type KitFloor = "light" | "dark";

/** The colours a kit sets. Every colour is #rrggbb */
export interface KitColours {
  /** The suit's main colour, and the garage's walls, bands and cabinets */
  primary: string;
  /** The suit's side panels (dark by default) */
  secondary: string;
  /** The suit's stripes and trim (white by default) */
  tertiary: string;
  /** The crew's helmets */
  helmet: string;
  /** The garage's accent: the bay's band, the screens' highlights */
  accent: string;
  /** The tyre blankets */
  blanket: string;
  floor: KitFloor;
  /** The wordmark on the garage wall; the team's name when empty */
  wordmark?: string;
}

export interface TeamKit extends KitColours {
  /** Built-in: `kit:<id>`; a package's: `mod:<package>/<id>`; the player's: `mine:<id>` */
  id: string;
  name: string;
  author: string;
  source: "built-in" | "package" | "mine";
  /** The package a package kit came from */
  packageId?: string;
}

const HEX = /^#[0-9a-fA-F]{6}$/;
export const isHexColour = (v: unknown): v is string => typeof v === "string" && HEX.test(v);

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x);
const toHex = (r: number, g: number, b: number) =>
  `#${[r, g, b].map((v) => Math.round(clamp01(v) * 255).toString(16).padStart(2, "0")).join("")}`;
const rgb = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];

/** `hex` scaled toward black (`k` < 1) */
export function shadeHex(hex: string, k: number): string {
  const [r, g, b] = rgb(hex);
  return toHex(r * k, g * k, b * k);
}

/** `hex` mixed toward `to` by `t` */
export function mixHex(hex: string, to: string, t: number): string {
  const a = rgb(hex), b = rgb(to);
  return toHex(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t);
}

/** Relative luminance (sRGB, roughly): how light a colour reads */
export function lightness(hex: string): number {
  const [r, g, b] = rgb(hex);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** The kit a team colour makes on its own: the colour, dark panels, white trim, as the game always dressed a crew */
export function kitFromColour(colour: string): KitColours {
  const c = isHexColour(colour) ? colour.toLowerCase() : "#ccff00";
  return {
    primary: c,
    secondary: "#16181d",
    tertiary: "#f2f4f7",
    helmet: shadeHex(c, 0.85),
    accent: c,
    blanket: shadeHex(c, 0.8),
    floor: "light",
  };
}

const kit = (id: string, name: string, c: Omit<KitColours, "floor"> & { floor?: KitFloor }): TeamKit => ({
  id: `kit:${id}`,
  name,
  author: "Overline",
  source: "built-in",
  floor: "light",
  ...c,
});

/** The game's own kits: original colourways, none of them a real team's */
export const BUILT_IN_KITS: readonly TeamKit[] = [
  kit("volt", "Volt", { primary: "#ccff00", secondary: "#14161a", tertiary: "#f2f4f7", helmet: "#14161a", accent: "#ccff00", blanket: "#1d2026", floor: "dark" }),
  kit("ember", "Ember", { primary: "#ff6a13", secondary: "#1b1d22", tertiary: "#ffffff", helmet: "#ff6a13", accent: "#ffb21a", blanket: "#cc4f0c" }),
  kit("glacier", "Glacier", { primary: "#e9eef3", secondary: "#1f5fbf", tertiary: "#0d1b33", helmet: "#1f5fbf", accent: "#3d8bff", blanket: "#1f5fbf" }),
  kit("forest", "Forest", { primary: "#0f5a3c", secondary: "#c9a227", tertiary: "#f4f1e6", helmet: "#c9a227", accent: "#c9a227", blanket: "#0b4430", floor: "dark" }),
  kit("midnight", "Midnight", { primary: "#151a2c", secondary: "#7a5cff", tertiary: "#e6e2ff", helmet: "#7a5cff", accent: "#7a5cff", blanket: "#151a2c", floor: "dark" }),
  kit("rosso", "Rosso", { primary: "#d0142a", secondary: "#f5f5f5", tertiary: "#111111", helmet: "#f5f5f5", accent: "#d0142a", blanket: "#a10f20" }),
];

// ---- the kits on offer ----

let packageKits: TeamKit[] = [];
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((f) => f());

/** Calls `fn` whenever the kits on offer or the chosen kit change; returns its removal */
export function onKitsChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** The enabled packages' kits, in place of those before (mod-content.ts) */
export function registerPackageKits(kits: readonly TeamKit[]): void {
  packageKits = [...kits];
  changed();
}

const MINE_KEY = "overline.teamKits.mine.v1";
const IMPORTED_KEY = "overline.teamKits.imported.v1";
const CHOSEN_KEY = "overline.teamKit.chosen.v1";

const storage = (): Storage | null => {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
};

/** A kit's colours, from anything: missing or broken colours fall back to `base` */
export function sanitizeKitColours(raw: unknown, base: KitColours): KitColours {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const pick = (k: keyof Omit<KitColours, "floor" | "wordmark">) => (isHexColour(r[k]) ? (r[k] as string).toLowerCase() : base[k]);
  const wordmark = typeof r.wordmark === "string" ? r.wordmark.replace(/[\u0000-\u001f]/g, "").trim().slice(0, 24) : base.wordmark;
  return {
    primary: pick("primary"),
    secondary: pick("secondary"),
    tertiary: pick("tertiary"),
    helmet: pick("helmet"),
    accent: pick("accent"),
    blanket: pick("blanket"),
    floor: r.floor === "dark" || r.floor === "light" ? r.floor : base.floor,
    ...(wordmark ? { wordmark } : {}),
  };
}

/** The player's own kits */
export function myKits(): TeamKit[] {
  try {
    const v = JSON.parse(storage()?.getItem(MINE_KEY) ?? "[]") as unknown;
    if (!Array.isArray(v)) return [];
    return v
      .filter((k): k is Record<string, unknown> => !!k && typeof k === "object" && typeof (k as { id?: unknown }).id === "string")
      .slice(0, 24)
      .map((k) => ({
        ...sanitizeKitColours(k, kitFromColour("#ccff00")),
        id: String(k.id).startsWith("mine:") ? String(k.id).slice(0, 40) : `mine:${String(k.id).slice(0, 32)}`,
        name: typeof k.name === "string" && k.name.trim() ? k.name.trim().slice(0, 40) : "My kit",
        author: "You",
        source: "mine" as const,
      }));
  } catch {
    return [];
  }
}

/** Keeps one of the player's kits (a new one, or in place of the one with its id); its id */
export function saveMyKit(k: { id?: string; name: string } & KitColours): string {
  const id = k.id?.startsWith("mine:") ? k.id : `mine:${Date.now().toString(36)}`;
  const colours = sanitizeKitColours(k, kitFromColour("#ccff00"));
  const own: TeamKit = { ...colours, id, name: k.name.trim().slice(0, 40) || "My kit", author: "You", source: "mine" };
  const list = [own, ...myKits().filter((x) => x.id !== id)].slice(0, 24);
  try {
    storage()?.setItem(MINE_KEY, JSON.stringify(list));
  } catch {
    /* kept for this page only */
  }
  changed();
  return id;
}

export function removeMyKit(id: string): void {
  try {
    storage()?.setItem(MINE_KEY, JSON.stringify(myKits().filter((k) => k.id !== id)));
  } catch {
    /* nothing kept */
  }
  if (chosenKitId() === id) chooseKit(null);
  changed();
}

// ---- kits brought in from the marketplace (any copy of the game, the web included) ----

/**
 * Kits taken straight from a package the marketplace sent: kept in this browser, so they work where mods can't be
 * installed (a copy on the web). Kits are colours and words, never files, so nothing a package carries is run or served.
 */
export function importedKits(): TeamKit[] {
  try {
    const v = JSON.parse(storage()?.getItem(IMPORTED_KEY) ?? "[]") as unknown;
    if (!Array.isArray(v)) return [];
    return v
      .filter((k): k is Record<string, unknown> => !!k && typeof k === "object" && typeof (k as { id?: unknown }).id === "string" && String((k as { id: string }).id).startsWith("mod:"))
      .slice(0, 128)
      .map((k) => ({
        ...sanitizeKitColours(k, kitFromColour("#ccff00")),
        id: String(k.id).slice(0, 80),
        name: typeof k.name === "string" ? k.name.slice(0, 40) : "Kit",
        author: typeof k.author === "string" ? k.author.slice(0, 80) : "",
        source: "package" as const,
        packageId: typeof k.packageId === "string" ? k.packageId.slice(0, 41) : undefined,
      }));
  } catch {
    return [];
  }
}

/** Keeps a package's kits (a checked manifest's), in place of any kept from the same package; how many */
export function importPackageKits(m: { id: string; credit: { author: string }; kits?: readonly (KitColours & { id: string; name: string })[] }): number {
  const kits: TeamKit[] = (m.kits ?? []).map((k) => ({
    ...sanitizeKitColours(k, kitFromColour(k.primary)),
    id: `mod:${m.id}/${k.id}`,
    name: k.name,
    author: m.credit.author,
    source: "package",
    packageId: m.id,
  }));
  const list = [...kits, ...importedKits().filter((k) => k.packageId !== m.id)].slice(0, 128);
  try {
    storage()?.setItem(IMPORTED_KEY, JSON.stringify(list));
  } catch {
    return 0;
  }
  changed();
  return kits.length;
}

/** Takes a package's imported kits away (a kit worn from it goes back to the team colour) */
export function removeImportedPackage(packageId: string): void {
  try {
    storage()?.setItem(IMPORTED_KEY, JSON.stringify(importedKits().filter((k) => k.packageId !== packageId)));
  } catch {
    /* nothing kept */
  }
  changed();
}

/** Every kit the player can pick: the game's, the installed packages', those brought in from the marketplace, their own */
export const allKits = (): TeamKit[] => {
  const installed = new Set(packageKits.map((k) => k.id));
  return [...BUILT_IN_KITS, ...packageKits, ...importedKits().filter((k) => !installed.has(k.id)), ...myKits()];
};

/** The chosen kit's id; null: the team's own colour */
export function chosenKitId(): string | null {
  const v = storage()?.getItem(CHOSEN_KEY) ?? null;
  return v && v.length <= 80 ? v : null;
}

export function chooseKit(id: string | null): void {
  try {
    if (id) storage()?.setItem(CHOSEN_KEY, id);
    else storage()?.removeItem(CHOSEN_KEY);
  } catch {
    /* for this page only */
  }
  changed();
}

/**
 * The kit the player's team wears: the chosen one while it is on offer (a package switched off takes its kits with
 * it), else the team colour's own
 */
export function activeKit(teamColour: string): KitColours & { name: string; id: string | null } {
  const id = chosenKitId();
  const k = id ? allKits().find((x) => x.id === id) : undefined;
  if (k) return { ...k };
  return { ...kitFromColour(teamColour), name: "Team colours", id: null };
}

// ---- export as a package ----

/** A package id from a name: `author.name`, lowercase (mod-manifest.ts's grammar) */
export function kitPackageId(author: string, name: string): string {
  const slug = (s: string, n: number) => s.toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^[-_]+|[-_]+$/g, "").slice(0, n) || "kit";
  return `${slug(author, 16)}.${slug(name, 24)}`;
}

/** The `mod.json` that carries a kit as a skin pack, for the Mods panel or the marketplace */
export function kitPackManifest(k: { name: string } & KitColours, author: string, version = "1.0.0"): Record<string, unknown> {
  const local = k.name.toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^[-_]+|[-_]+$/g, "").slice(0, 16) || "kit";
  const { primary, secondary, tertiary, helmet, accent, blanket, floor, wordmark } = k;
  return {
    format: 1,
    id: kitPackageId(author, k.name),
    name: `${k.name} team kit`,
    version,
    description: `A team kit: crew suits, helmets and garage in ${k.name}'s colours.`,
    credit: { author, license: "CC-BY-4.0" },
    kits: [{ id: local, name: k.name, primary, secondary, tertiary, helmet, accent, blanket, floor, ...(wordmark ? { wordmark } : {}) }],
  };
}

/** The chosen kit while it is on offer; undefined when the team wears its own colour (and looks as it always has) */
export function chosenKit(teamColour: string): (KitColours & { name: string }) | undefined {
  const k = activeKit(teamColour);
  return k.id ? k : undefined;
}
