/**
 * Race commentary: the schemas every part shares.
 *
 * The race reaches the commentary only as `CommentaryEvent`s (what happened, read off the authoritative race status)
 * and the `RaceStory` the context manager keeps from them; the commentary never reads the simulation itself. A line
 * says only what an event or the story holds: names, places, gaps, laps and compounds all come from there.
 */
import type { TireCompound } from "@/types/f1";

export type CommentaryEventKind =
  | "raceIntro"
  | "lightsOut"
  | "startGains"
  | "overtake"
  | "newLeader"
  | "battle"
  | "defence"
  | "closing"
  | "fastestLap"
  | "pitStop"
  | "undercut"
  | "retired"
  | "incident"
  | "yellow"
  | "vsc"
  | "vscEnd"
  | "penalty"
  | "investigation"
  | "rain"
  | "drying"
  | "halfway"
  | "finalLap"
  | "winner"
  | "finished"
  | "quiet";

/** A driver as the commentary knows them */
export interface DriverRef {
  code: string;
  /** Full name when the race has one (a career's rivals), else the code */
  name: string;
  /** Surname or code, as said aloud */
  short: string;
  team?: string;
  player: boolean;
}

export interface CommentaryEvent {
  /** Unique within the race */
  id: string;
  kind: CommentaryEventKind;
  /** When it happened (ms, the game's clock) and on which lap of the race (the leader's) */
  atMs: number;
  lap: number;
  /** 0..1: how much it matters to the race as a whole (a pass for the lead is near 1, a pass for P14 low) */
  importance: number;
  /** The drivers in it, the first the subject */
  drivers: DriverRef[];
  /** Whether the player's car is in it */
  player: boolean;
  /** The facts a line may use, and only these: places, gaps, laps, compounds, times */
  facts: {
    position?: number;
    places?: number;
    gapS?: number;
    lapsTogether?: number;
    lapMs?: number;
    stationaryS?: number;
    compound?: TireCompound | string;
    fromCompound?: TireCompound | string;
    reason?: string;
    text?: string;
    lapsLeft?: number;
    totalLaps?: number;
    trend?: "closing" | "steady" | "pulling away";
    rateS?: number;
    catchLaps?: number | null;
    swaps?: number;
    startPos?: number;
    rainPct?: number;
  };
  /** After this (ms) the event is old news: a line about it is not said */
  staleAtMs: number;
  /** A serious moment (a retirement, a heavy crash): no humour */
  serious?: boolean;
}

/** The ongoing stories of the race, kept by the context manager from the events */
export type StoryKind = "rivalry" | "recovery" | "underdog" | "pitTrouble" | "altStrategy" | "leadPressure" | "charge";

export interface Story {
  kind: StoryKind;
  key: string;
  drivers: string[];
  /** When it began, last moved, and how many times it has been mentioned */
  sinceLap: number;
  lastLap: number;
  mentions: number;
  /** Facts the story stands on */
  facts: Record<string, number | string>;
}

export interface DriverStory {
  ref: DriverRef;
  startPos: number | null;
  position: number;
  best: number;
  worst: number;
  passes: number;
  passedBy: number;
  stops: number;
  compound?: string;
  compounds: string[];
  bestLapMs: number | null;
  retired: boolean;
  incidents: number;
  lastMentionedMs: number;
}

/** What the race is as a story at a moment: for the director, the lines and the AI's prompt */
export interface RaceStory {
  lap: number;
  totalLaps: number;
  phase: "pre" | "start" | "early" | "middle" | "late" | "final" | "finished";
  leader?: DriverRef;
  order: { ref: DriverRef; position: number; gapS?: number; intervalS?: number; compound?: string; stops: number; inPit?: boolean }[];
  drivers: Record<string, DriverStory>;
  stories: Story[];
  /** The events said or seen lately, newest first, for continuity */
  recent: { kind: CommentaryEventKind; lap: number; summary: string }[];
  weather?: { rainPct: number; wet: boolean };
  vsc: boolean;
  trackName: string;
  /** The championship where the race is a career round (positions and points before this race) */
  championship?: { code: string; position: number; points: number }[];
}

export type Speaker = "lead" | "analyst";
export type Tone = "excited" | "measured" | "serious" | "anticipation" | "warm" | "wry";

export interface CommentaryLine {
  speaker: Speaker;
  text: string;
  tone: Tone;
  /** The event it is about; the director drops it when the event goes stale */
  eventId: string;
  staleAtMs: number;
  /** Who wrote it: the curated library, the AI, or the AI's answer checked and rejected for the library's */
  source: "library" | "ai";
  /** 1 most urgent (an incident), 3 colour */
  urgency: 1 | 2 | 3;
}

/** The player's role: driving, on the pit wall (the AI driver has the car), or watching */
export type PlayerRole = "driver" | "engineer" | "spectator";
