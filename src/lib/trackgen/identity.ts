/**
 * A generated circuit's look: which land it stands in and how its buildings are dressed, from its id, so every circuit
 * keeps its own and no two neighbours in the list look alike by chance. The land's palette (procedural-terrain.ts) and
 * the venue's colours and woods (procedural-venue.ts) both read it. Pure.
 */
export type CircuitBiome = "temperate" | "savanna" | "arid" | "coastal" | "highland";

export interface VenueTheme {
  biome: CircuitBiome;
  /** Roofs and canopies, the stands' and pit building's concrete, the seats' tint */
  roof: number;
  concrete: number;
  seats: number;
  /** How thick the woods are (1 as before), and the crowns' hue range (HSL hue, saturation, lightness bases) */
  treeDensity: number;
  crownHue: [number, number];
  crownSat: number;
  crownLight: number;
  trunk: number;
}

const THEMES: Record<CircuitBiome, Omit<VenueTheme, "biome">> = {
  temperate: { roof: 0x1b1f27, concrete: 0xbfc4cc, seats: 0x3b4252, treeDensity: 1, crownHue: [0.24, 0.33], crownSat: 0.48, crownLight: 0.22, trunk: 0x4a3626 },
  savanna: { roof: 0x6b3b22, concrete: 0xd6c3a5, seats: 0x5a2e1d, treeDensity: 0.55, crownHue: [0.17, 0.24], crownSat: 0.4, crownLight: 0.26, trunk: 0x5a3b26 },
  arid: { roof: 0xe9e1d0, concrete: 0xe2cfa9, seats: 0x8c5a2b, treeDensity: 0.18, crownHue: [0.14, 0.2], crownSat: 0.3, crownLight: 0.3, trunk: 0x6b4a2f },
  coastal: { roof: 0xf4f6f8, concrete: 0xe8ecef, seats: 0x1e4f8a, treeDensity: 0.45, crownHue: [0.22, 0.3], crownSat: 0.45, crownLight: 0.27, trunk: 0x6a5338 },
  highland: { roof: 0x2d3a33, concrete: 0xa9aea8, seats: 0x2f4a3a, treeDensity: 1.35, crownHue: [0.3, 0.38], crownSat: 0.38, crownLight: 0.16, trunk: 0x3b2a1e },
};

const BIOMES: CircuitBiome[] = ["temperate", "savanna", "arid", "coastal", "highland"];

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** The land a generated circuit stands in (`?biome=highland` in the address shows a circuit in another, to compare) */
export function circuitBiome(id: string): CircuitBiome {
  if (typeof window !== "undefined" && typeof window.location?.search === "string") {
    const asked = new URLSearchParams(window.location.search).get("biome");
    if (asked && (BIOMES as string[]).includes(asked)) return asked as CircuitBiome;
  }
  return BIOMES[hash(`biome:${id}`) % BIOMES.length];
}

export function venueTheme(id: string): VenueTheme {
  const biome = circuitBiome(id);
  return { biome, ...THEMES[biome] };
}
