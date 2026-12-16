"use client";

import React from "react";
import { applyPreset, PRESET_LABEL, type CommentaryPreset, type CommentarySettings } from "@/lib/commentary/config";
import { SettingsCard } from "./fields";
import { useSettingsEnv } from "./env";

/**
 * Settings > Audio > Race commentary: the booth (Nia Achieng and Theo Brandt), its presets, and every switch: on or
 * off, AI-written lines, one or two voices, volume, intensity, how often and how technical, which events are announced,
 * real-world news, captions. Saved with the player's settings, so they carry over; a race reads them live.
 */
export function CommentaryCard() {
  const env = useSettingsEnv();
  const c = env.settings.audio.commentary;
  const ai = env.settings.audio.engineerAi;
  const set = (patch: Partial<CommentarySettings>, keepPreset = false) =>
    env.update((s) => ({ ...s, audio: { ...s.audio, commentary: { ...s.audio.commentary, ...patch, preset: keepPreset ? s.audio.commentary.preset : "custom" } } }));
  const preset = (p: Exclude<CommentaryPreset, "custom">) => env.update((s) => ({ ...s, audio: { ...s.audio, commentary: applyPreset(s.audio.commentary, p) } }));
  const chip = (on: boolean) => `rounded border px-3 py-1.5 text-sm ${on ? "border-lc-volt text-lc-volt" : "border-white/15 text-white/80 hover:border-white/40"}`;
  const levels = (label: string, value: 0 | 1 | 2, names: [string, string, string], key: "intensity" | "frequency" | "technical") => (
    <div className="flex flex-wrap items-center gap-2">
      <span className="w-40 text-white/70">{label}</span>
      {names.map((n, i) => (
        <button key={n} type="button" className={chip(value === i)} aria-pressed={value === i} onClick={() => set({ [key]: i } as Partial<CommentarySettings>)}>
          {n}
        </button>
      ))}
    </div>
  );
  const ann = c.announce;
  const annLabels: [keyof typeof ann, string][] = [
    ["overtakes", "Passes and battles"],
    ["pits", "Pit stops"],
    ["incidents", "Incidents, flags, penalties"],
    ["fastestLaps", "Fastest laps"],
    ["strategy", "Strategy (undercuts)"],
    ["weather", "Weather"],
  ];
  const aiReady = ai.provider !== "off";
  return (
    <SettingsCard
      title="Race commentary"
      description="A broadcast booth that follows the race: Nia Achieng on the play-by-play and Theo Brandt, a former race engineer, on the analysis. They speak only from what happens on track, and stop for your race engineer's radio. Without AI they use a curated library; with AI (your race engineer AI's model, or Overline Cloud) they write their own lines, every one checked against the race before it is said."
    >
      <div className="flex flex-col gap-3 px-4 py-3 text-sm text-lc-chalk">
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Commentary preset">
          {(["fullBroadcast", "driverFocus", "engineerFocus", "minimal", "off"] as const).map((p) => (
            <button key={p} type="button" role="radio" aria-checked={c.preset === p} className={chip(c.preset === p)} onClick={() => preset(p)}>
              {PRESET_LABEL[p]}
            </button>
          ))}
          {c.preset === "custom" && <span className="self-center text-white/50">Custom</span>}
        </div>
        <p className="m-0 text-white/55">
          {c.preset === "fullBroadcast"
            ? "Both voices, the whole field, plenty of analysis."
            : c.preset === "driverFocus"
              ? "Fewer words while you drive: the big moments and your own race. The engineer always comes first."
              : c.preset === "engineerFocus"
                ? "For the pit wall: the field, strategy, undercuts and tyres."
                : c.preset === "minimal"
                  ? "One voice, the important moments only."
                  : c.preset === "off"
                    ? "No commentary. Nothing else in the race changes."
                    : "Your own mix."}
        </p>
        {c.enabled && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <span className="w-40 text-white/70">Voices</span>
              <button type="button" className={chip(c.commentators === 1)} onClick={() => set({ commentators: 1 })}>
                One commentator
              </button>
              <button type="button" className={chip(c.commentators === 2)} onClick={() => set({ commentators: 2 })}>
                Two-person booth
              </button>
            </div>
            <label className="flex items-center gap-2">
              <span className="w-40 text-white/70">Volume</span>
              <input type="range" min={0} max={1} step={0.05} value={c.volume} onChange={(e) => set({ volume: Number(e.target.value) }, true)} className="w-56 accent-lc-volt" aria-label="Commentary volume" />
              <span className="tabular-nums text-white/60">{Math.round(c.volume * 100)}%</span>
            </label>
            {levels("Intensity", c.intensity, ["Calm", "Normal", "Lively"], "intensity")}
            {levels("How often", c.frequency, ["Big moments", "Normal", "Busy"], "frequency")}
            {levels("Technical analysis", c.technical, ["Light", "Some", "Deep"], "technical")}
            <div className="flex flex-wrap items-center gap-2">
              <span className="w-40 text-white/70">Announce</span>
              {annLabels.map(([k, label]) => (
                <button key={k} type="button" className={chip(ann[k])} aria-pressed={ann[k]} onClick={() => set({ announce: { ...ann, [k]: !ann[k] } })}>
                  {label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="w-40 text-white/70">AI commentary</span>
              <button type="button" className={chip(c.ai)} aria-pressed={c.ai} onClick={() => set({ ai: !c.ai }, true)}>
                {c.ai ? "On" : "Off"}
              </button>
              <span className="text-white/50">{aiReady ? "Uses the race engineer AI below." : "Set up the race engineer AI below first; until then the library speaks."}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="w-40 text-white/70">Real-world news</span>
              <button type="button" className={chip(c.news)} aria-pressed={c.news} onClick={() => set({ news: !c.news }, true)} disabled={!c.ai}>
                {c.news ? "On" : "Off"}
              </button>
              <span className="text-white/50">Verified motorsport news, now and then, in quiet spells. Needs AI and a news source (Overline Cloud).</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="w-40 text-white/70">Captions</span>
              <button type="button" className={chip(c.captions)} aria-pressed={c.captions} onClick={() => set({ captions: !c.captions }, true)}>
                {c.captions ? "On" : "Off"}
              </button>
              <span className="text-white/50">Language: English</span>
            </div>
          </>
        )}
      </div>
    </SettingsCard>
  );
}
