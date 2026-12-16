"use client";
/**
 * Build a circuit on this computer, no account needed: its length, corners, character, direction and climb, the land
 * it stands in and what stands round it (farms, a town, a city). The layout is drawn as the sliders move (the game's own
 * generator, trackgen/generate.ts); "Build it" keeps it and lists it with the circuits, as the Cloud's creator tool
 * does (creator-content.ts).
 */
import { useEffect, useMemo, useState } from "react";
import { generateTrack } from "@/lib/trackgen/generate";
import { SPEC_LIMITS } from "@/lib/trackgen/spec";
import { addCreatorCircuit } from "@/lib/commerce/creator-content";
import type { CircuitBiome, CircuitSettlement } from "@/lib/trackgen/identity";

const card = "flex flex-col gap-2 rounded border border-white/10 p-3";
const btn = "rounded bg-lc-volt px-3 py-1 text-sm font-semibold text-black disabled:opacity-50";
const chip = (on: boolean) => `rounded border px-2.5 py-1 text-xs ${on ? "border-lc-volt text-lc-volt" : "border-white/15 text-white/80"}`;

const CHARACTERS = [
  ["balanced", "Balanced"],
  ["technical", "Technical"],
  ["fast", "Fast"],
  ["flowing", "Flowing"],
] as const;
const LANDS: [CircuitBiome | "", string][] = [
  ["", "Let it choose"],
  ["temperate", "Green country"],
  ["highland", "Highlands"],
  ["savanna", "Savanna"],
  ["coastal", "Coast"],
  ["arid", "Desert"],
];
const SURROUNDINGS: [CircuitSettlement | "", string][] = [
  ["", "Let it choose"],
  ["rural", "Farms and villages"],
  ["semi-urban", "Beside a town"],
  ["urban", "In a city"],
];

const newSeed = () => Math.random().toString(36).slice(2, 10);

export function CircuitBuilder() {
  const [name, setName] = useState("");
  const [lengthKm, setLengthKm] = useState(4.2);
  const [corners, setCorners] = useState(12);
  const [character, setCharacter] = useState<(typeof CHARACTERS)[number][0]>("balanced");
  const [direction, setDirection] = useState<"clockwise" | "anticlockwise">("clockwise");
  const [elevationM, setElevationM] = useState(18);
  const [biome, setBiome] = useState<CircuitBiome | "">("");
  const [settlement, setSettlement] = useState<CircuitSettlement | "">("");
  const [seed, setSeed] = useState(newSeed);
  const [note, setNote] = useState("");

  const spec = { seed, lengthM: Math.round(lengthKm * 1000), widthM: 13, corners, character, direction, elevationM };
  // drawn a moment after the sliders stop (a layout takes 0.1-0.3 s to make)
  const key = JSON.stringify([spec, name.trim()]);
  const [drawn, setDrawn] = useState(key);
  useEffect(() => {
    const t = setTimeout(() => setDrawn(key), 220);
    return () => clearTimeout(t);
  }, [key]);
  // the layout, drawn from the generator's samples: a failed draw says so instead
  const preview = useMemo(() => {
    const [sp, nm] = JSON.parse(drawn) as [typeof spec, string];
    try {
      const g = generateTrack({ ...sp, ...(nm ? { name: nm } : {}) });
      const pts = (g.data.samples as { p: number[] }[]).map((s) => [s.p[0], s.p[2]] as const);
      const xs = pts.map((p) => p[0]), zs = pts.map((p) => p[1]);
      const minX = Math.min(...xs), maxX = Math.max(...xs), minZ = Math.min(...zs), maxZ = Math.max(...zs);
      const k = 200 / Math.max(maxX - minX, maxZ - minZ);
      const path = pts.map(([x, z], i) => `${i ? "L" : "M"}${(10 + (x - minX) * k).toFixed(1)},${(10 + (z - minZ) * k).toFixed(1)}`).join(" ") + " Z";
      const [sx, sz] = pts[0];
      return { ok: true as const, name: g.name, place: g.place, stats: g.stats, path, start: [10 + (sx - minX) * k, 10 + (sz - minZ) * k], w: 20 + (maxX - minX) * k, h: 20 + (maxZ - minZ) * k };
    } catch (e) {
      return { ok: false as const, why: e instanceof Error ? e.message : String(e) };
    }
  }, [drawn]);

  const build = () => {
    if (!preview.ok || drawn !== key) return;
    const id = addCreatorCircuit(
      { ...spec, name: name.trim() || preview.name, story: `Built in Overline: ${preview.place}.` },
      { ...(biome ? { biome } : {}), ...(settlement ? { settlement } : {}) }
    );
    setNote(id ? `${name.trim() || preview.name} is in Circuits now (under Made by you). Pick it there and race it.` : "That one couldn't be built: try another layout.");
  };

  const row = "flex flex-wrap items-center gap-2";
  const label = "w-28 text-sm text-white/70";
  return (
    <div className={card}>
      <span className="text-white/60">Build a circuit (on this computer, no account needed)</span>
      <div className="flex flex-wrap gap-4">
        <div className="flex min-w-[260px] flex-1 flex-col gap-2">
          <label className={row}>
            <span className={label}>Name</span>
            <input className="min-w-0 flex-1 rounded border border-white/15 bg-black/30 px-2 py-1 text-sm text-white" value={name} maxLength={48} placeholder={preview.ok ? preview.name : "A name"} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className={row}>
            <span className={label}>Length</span>
            <input type="range" min={SPEC_LIMITS.lengthM[0] / 1000} max={SPEC_LIMITS.lengthM[1] / 1000} step={0.1} value={lengthKm} onChange={(e) => setLengthKm(Number(e.target.value))} className="flex-1" />
            <span className="w-16 text-right text-sm text-white">{lengthKm.toFixed(1)} km</span>
          </label>
          <label className={row}>
            <span className={label}>Corners</span>
            <input type="range" min={SPEC_LIMITS.corners[0]} max={SPEC_LIMITS.corners[1]} step={1} value={corners} onChange={(e) => setCorners(Number(e.target.value))} className="flex-1" />
            <span className="w-16 text-right text-sm text-white">{corners}</span>
          </label>
          <label className={row}>
            <span className={label}>Climb</span>
            <input type="range" min={SPEC_LIMITS.elevationM[0]} max={SPEC_LIMITS.elevationM[1]} step={1} value={elevationM} onChange={(e) => setElevationM(Number(e.target.value))} className="flex-1" />
            <span className="w-16 text-right text-sm text-white">{elevationM} m</span>
          </label>
          <div className={row}>
            <span className={label}>Character</span>
            {CHARACTERS.map(([id, l]) => (
              <button key={id} type="button" className={chip(character === id)} aria-pressed={character === id} onClick={() => setCharacter(id)}>
                {l}
              </button>
            ))}
          </div>
          <div className={row}>
            <span className={label}>Direction</span>
            {(["clockwise", "anticlockwise"] as const).map((d) => (
              <button key={d} type="button" className={chip(direction === d)} aria-pressed={direction === d} onClick={() => setDirection(d)}>
                {d === "clockwise" ? "Clockwise" : "Anticlockwise"}
              </button>
            ))}
          </div>
          <div className={row}>
            <span className={label}>Land</span>
            {LANDS.map(([id, l]) => (
              <button key={id || "any"} type="button" className={chip(biome === id)} aria-pressed={biome === id} onClick={() => setBiome(id)}>
                {l}
              </button>
            ))}
          </div>
          <div className={row}>
            <span className={label}>Surroundings</span>
            {SURROUNDINGS.map(([id, l]) => (
              <button key={id || "any"} type="button" className={chip(settlement === id)} aria-pressed={settlement === id} onClick={() => setSettlement(id)}>
                {l}
              </button>
            ))}
          </div>
        </div>
        <div className="flex w-[240px] flex-col items-center gap-1">
          {preview.ok ? (
            <>
              <svg viewBox={`0 0 ${preview.w} ${preview.h}`} width={220} height={220} role="img" aria-label={`${preview.name}: the layout`} className="rounded bg-black/30">
                <path d={preview.path} fill="none" stroke="#ccff00" strokeWidth={3} strokeLinejoin="round" />
                <circle cx={preview.start[0]} cy={preview.start[1]} r={4} fill="#fff" />
              </svg>
              <span className="text-sm text-white">{name.trim() || preview.name}</span>
              <span className="text-center text-xs text-white/60">
                {(preview.stats.lengthM / 1000).toFixed(2)} km · {preview.stats.turns} turns · longest straight {Math.round(preview.stats.longestStraightM)} m
              </span>
            </>
          ) : (
            <span className="text-xs text-white/60">This combination can't be drawn: try a new layout or other settings.</span>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="rounded border border-white/20 px-3 py-1 text-sm text-white" onClick={() => setSeed(newSeed())}>
          New layout
        </button>
        <button type="button" className={btn} disabled={!preview.ok || drawn !== key} onClick={build}>
          Build it and add it to my circuits
        </button>
        <span className="text-xs text-white/70" aria-live="polite">
          {note}
        </span>
      </div>
    </div>
  );
}
