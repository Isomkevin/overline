/**
 * The curated commentary library: what the booth says without AI. Two original voices:
 *
 * - **Nia Achieng**, lead commentator. Grew up on the Safari Rally's stages as a co-driver before the microphone; quick,
 *   vivid, carries the race's thread and lifts for the big moments without shouting at the small ones.
 * - **Theo Brandt**, technical co-commentator. Twenty years a race engineer on the pit wall; measured, explains tyres,
 *   gaps and strategy, and has a dry line ready when the race allows one.
 *
 * Each line is a template with slots filled only from the event's facts and the race story: a slot with nothing to
 * fill it rules the line out. Conditions pick the line that fits (a pass for the lead, a pass after a long fight, a
 * late-braking move on the final laps), and the engine avoids lines said lately.
 *
 * Slots: {A} {B} subject and second driver (surname or code), {A_full}, {pos} place ("P3"), {posWord} ("third"),
 * {gap} seconds ("0.4"), {laps} laps together, {places}, {start} grid slot, {lap}, {total}, {left} laps left,
 * {cmp} compound, {from} previous compound, {stop} seconds stationary, {lapTime} ("1:23.456"), {rate}, {catch},
 * {reason}, {track}, {leader}, {P2}, {rain}.
 */
import type { CommentaryEvent, CommentaryEventKind, RaceStory, Speaker, StoryKind, Tone } from "./types";

export interface LineTemplate {
  id: string;
  kind: CommentaryEventKind | `story:${StoryKind}` | "resume";
  speaker: Speaker;
  tone: Tone;
  text: string;
  /** Only when this holds */
  when?: (e: CommentaryEvent, s: RaceStory) => boolean;
  /** Needs technical analysis on (0 little, 1 some, 2 a lot) */
  technical?: 0 | 1 | 2;
  /** A line with humour: never in a serious moment */
  wit?: boolean;
}

const pos = (e: CommentaryEvent) => e.facts.position ?? 99;
const late = (_: CommentaryEvent, s: RaceStory) => s.phase === "late" || s.phase === "final";
const early = (_: CommentaryEvent, s: RaceStory) => s.phase === "start" || s.phase === "early";

export const LIBRARY: LineTemplate[] = [
  // ── Before the lights ──
  { id: "intro-1", kind: "raceIntro", speaker: "lead", tone: "warm", text: "Welcome to {track}. {total} laps ahead of us, and {A} lines up on pole." },
  { id: "intro-2", kind: "raceIntro", speaker: "lead", tone: "warm", text: "Good afternoon from {track}, where {A} starts from the front and {B} sits right alongside. {total} laps to decide it." },
  { id: "intro-3", kind: "raceIntro", speaker: "lead", tone: "anticipation", text: "Engines settling on the grid here at {track}. Pole for {A}, {B} second, and {total} laps of racing to come." },
  { id: "intro-wet", kind: "raceIntro", speaker: "lead", tone: "anticipation", text: "A damp grid at {track}, rain at {rain} percent, and {A} on pole wondering how much grip the first corner will offer.", when: (e) => (e.facts.rainPct ?? 0) > 15 },
  { id: "intro-a1", kind: "raceIntro", speaker: "analyst", tone: "measured", text: "The start is where this one is won or lost, Nia. Track position will be gold over {total} laps.", technical: 0 },
  { id: "intro-a2", kind: "raceIntro", speaker: "analyst", tone: "measured", text: "Keep an eye on {C} from third. A good launch and the run to the first corner opens right up.", technical: 0 },
  { id: "intro-a3", kind: "raceIntro", speaker: "analyst", tone: "wry", text: "{field} cars, one first corner. Somebody always finds out the laws of physics still apply.", wit: true },

  // ── Lights out ──
  { id: "lights-1", kind: "lightsOut", speaker: "lead", tone: "excited", text: "Lights out and away we go!" },
  { id: "lights-2", kind: "lightsOut", speaker: "lead", tone: "excited", text: "And it's lights out at {track}! {A} gets away cleanly from the front." },
  { id: "lights-3", kind: "lightsOut", speaker: "lead", tone: "excited", text: "Five lights, and they're gone! The race is on." },
  { id: "lights-4", kind: "lightsOut", speaker: "lead", tone: "excited", text: "Away they go! {A} leads them down to the first corner." },

  // ── The opening lap ──
  { id: "start-1", kind: "startGains", speaker: "lead", tone: "excited", text: "What a first lap from {A}: up from {start} to {pos}, {places} places in one lap!" },
  { id: "start-2", kind: "startGains", speaker: "lead", tone: "excited", text: "{A} was the one who woke up when the lights went out. {places} places made, {pos} already." },
  { id: "start-3", kind: "startGains", speaker: "lead", tone: "excited", text: "Lap one belongs to {A}: from {start} on the grid to {pos}." },
  { id: "start-a1", kind: "startGains", speaker: "analyst", tone: "measured", text: "That's the race in a nutshell for {A}. Make the places at the start, then you don't have to fight for them later.", technical: 0 },
  { id: "start-a2", kind: "startGains", speaker: "analyst", tone: "wry", text: "Somewhere a strategist just tore up a very carefully made plan for {A}. In a good way.", wit: true },

  // ── Passes ──
  { id: "pass-lead-1", kind: "newLeader", speaker: "lead", tone: "excited", text: "{A} takes the lead! Past {B}, and we have a new leader at {track}!" },
  { id: "pass-lead-2", kind: "newLeader", speaker: "lead", tone: "excited", text: "And it's done! {A} goes by {B} and leads the race!" },
  { id: "pass-lead-3", kind: "newLeader", speaker: "lead", tone: "excited", text: "Change at the front! {A} is the new leader, {B} has to settle for second." },
  { id: "pass-lead-4", kind: "newLeader", speaker: "lead", tone: "excited", text: "After {laps} laps of trying, {A} finally finds a way past {B} for the lead!", when: (e) => (e.facts.lapsTogether ?? 0) >= 3 },
  { id: "pass-lead-late", kind: "newLeader", speaker: "lead", tone: "excited", text: "With {left} laps to go, {A} takes the lead from {B}! This could be the move that wins it!", when: late },
  { id: "pass-lead-a1", kind: "newLeader", speaker: "analyst", tone: "measured", text: "{B} will feel that one. Now it's {A} who gets the clean air, and that's worth a few tenths a lap on its own.", technical: 1 },
  { id: "pass-lead-a2", kind: "newLeader", speaker: "analyst", tone: "measured", text: "{A} had been sitting in that wake for {laps} laps. Patient, then decisive.", technical: 1, when: (e) => (e.facts.lapsTogether ?? 0) >= 2 },

  { id: "pass-pod-1", kind: "overtake", speaker: "lead", tone: "excited", text: "{A} through on {B}, and that's {pos}, a podium place!", when: (e) => pos(e) <= 3 },
  { id: "pass-pod-2", kind: "overtake", speaker: "lead", tone: "excited", text: "Up to {pos} goes {A}! {B} couldn't hold on.", when: (e) => pos(e) <= 3 },
  { id: "pass-pod-3", kind: "overtake", speaker: "lead", tone: "excited", text: "{A} moves into {pos}, and suddenly the podium picture looks different.", when: (e) => pos(e) === 3 },
  { id: "pass-top-1", kind: "overtake", speaker: "lead", tone: "measured", text: "{A} past {B} for {pos}.", when: (e) => pos(e) > 3 },
  { id: "pass-top-2", kind: "overtake", speaker: "lead", tone: "measured", text: "That's {pos} now for {A}, {B} the one to give way.", when: (e) => pos(e) > 3 },
  { id: "pass-top-3", kind: "overtake", speaker: "lead", tone: "measured", text: "{A} gets the job done on {B}. Up to {pos}.", when: (e) => pos(e) > 3 },
  { id: "pass-long-1", kind: "overtake", speaker: "lead", tone: "excited", text: "At last! After {laps} laps glued to the back of {B}, {A} is through for {pos}!", when: (e) => (e.facts.lapsTogether ?? 0) >= 3 },
  { id: "pass-long-2", kind: "overtake", speaker: "lead", tone: "excited", text: "{laps} laps of patience pay off for {A}. That's {pos}, and {B} has nothing left to answer.", when: (e) => (e.facts.lapsTogether ?? 0) >= 3 },
  { id: "pass-multi-1", kind: "overtake", speaker: "lead", tone: "excited", text: "{A} takes {places} places in one go! Up to {pos}!", when: (e) => (e.facts.places ?? 1) >= 2 },
  { id: "pass-late-1", kind: "overtake", speaker: "lead", tone: "excited", text: "{left} laps left and {A} makes the move on {B}! {pos}!", when: (e, s) => late(e, s) && pos(e) <= 8 },
  { id: "pass-late-2", kind: "overtake", speaker: "lead", tone: "excited", text: "Late in the race, late on the brakes: {A} past {B} for {pos}!", when: (e, s) => late(e, s) && pos(e) <= 10 },
  { id: "pass-you-1", kind: "overtake", speaker: "lead", tone: "excited", text: "And there's a move from {A}, up to {pos} at the expense of {B}.", when: (e) => e.drivers[0]?.player === true },
  { id: "pass-you-2", kind: "overtake", speaker: "lead", tone: "measured", text: "{B} loses {pos} to {A}. That will hurt.", when: (e) => e.drivers[1]?.player === true },
  { id: "pass-back-1", kind: "overtake", speaker: "lead", tone: "excited", text: "And {A} takes it straight back! {pos} again.", when: (e) => (e.facts.swaps ?? 0) >= 1 },
  { id: "pass-back-2", kind: "overtake", speaker: "lead", tone: "excited", text: "Back past goes {A}! {B} just can't shake {A} off.", when: (e) => (e.facts.swaps ?? 0) >= 1 },
  { id: "pass-back-3", kind: "overtake", speaker: "lead", tone: "excited", text: "They've swapped again! {A} back ahead for {pos}.", when: (e) => (e.facts.swaps ?? 0) >= 1 },
  { id: "pass-back-4", kind: "overtake", speaker: "lead", tone: "measured", text: "{A} answers straight away. {pos} changes hands once more.", when: (e) => (e.facts.swaps ?? 0) >= 2 },
  { id: "pass-back-a1", kind: "overtake", speaker: "analyst", tone: "wry", text: "These two simply cannot leave each other alone.", wit: true, when: (e) => (e.facts.swaps ?? 0) >= 1 },
  { id: "pass-back-a2", kind: "overtake", speaker: "analyst", tone: "measured", text: "Every time {B} gets ahead, {A} has the answer. Neither is quick enough to break the tow.", technical: 1, when: (e) => (e.facts.swaps ?? 0) >= 1 },
  { id: "pass-back-a3", kind: "overtake", speaker: "analyst", tone: "measured", text: "That's the trouble with this pair, Nia. Whoever is behind gets the tow, and back they come.", technical: 1, when: (e) => (e.facts.swaps ?? 0) >= 2 },
  { id: "pass-a1", kind: "overtake", speaker: "analyst", tone: "measured", text: "{A} is on the {cmpA} against {B}'s {cmpB}. That's what made the difference on the exit.", technical: 1, when: (e, s) => !!cmpOf(s, e.drivers[0]?.code) && cmpOf(s, e.drivers[0]?.code) !== cmpOf(s, e.drivers[1]?.code) },
  { id: "pass-a2", kind: "overtake", speaker: "analyst", tone: "measured", text: "Decisive from {A}. Once alongside, there was only going to be one winner of that corner.", technical: 1 },
  { id: "pass-a3", kind: "overtake", speaker: "analyst", tone: "measured", text: "Clean and fair. {B} left just enough room, and {A} didn't need any more.", technical: 0 },
  { id: "pass-a4", kind: "overtake", speaker: "analyst", tone: "wry", text: "{B} won't be watching the replay of that one with much enthusiasm.", wit: true, technical: 0 },
  { id: "pass-a6", kind: "overtake", speaker: "analyst", tone: "wry", text: "{A} made that look easy. I promise you it wasn't.", wit: true },
  { id: "pass-a7", kind: "overtake", speaker: "analyst", tone: "measured", text: "That's {pos} for {A}. The gap behind over the next lap will tell us whether it sticks.", technical: 1 },
  { id: "pass-a8", kind: "overtake", speaker: "analyst", tone: "measured", text: "{B} will want that one back. Watch the next few corners.", technical: 0 },
  { id: "pass-a9", kind: "overtake", speaker: "analyst", tone: "measured", text: "Committed and clean. {A} picked the moment and didn't hesitate.", technical: 0 },
  { id: "pass-a10", kind: "overtake", speaker: "analyst", tone: "measured", text: "Every place counts at this end of the field, and {A} has just collected one.", technical: 0, when: (e) => (e.facts.position ?? 0) >= 7 },
  { id: "pass-a5", kind: "overtake", speaker: "analyst", tone: "measured", text: "Now the question for {A} is what's up the road. A pass is only worth it if you can use the clean air.", technical: 1, when: early },

  // ── Fights ──
  { id: "battle-1", kind: "battle", speaker: "lead", tone: "excited", text: "Now here's a fight: {A} right on the gearbox of {B} for {pos}, just {gap} seconds apart." },
  { id: "battle-2", kind: "battle", speaker: "lead", tone: "measured", text: "{A} and {B} have been nose to tail for {laps} laps now, the gap {gap}." },
  { id: "battle-3", kind: "battle", speaker: "lead", tone: "excited", text: "{gap} seconds between {B} and {A}, and the fight for {pos} is properly on." },
  { id: "battle-lead", kind: "battle", speaker: "lead", tone: "excited", text: "{A} is all over the back of the leader, {B}. {gap} seconds is nothing!", when: (e) => pos(e) === 1 },
  { id: "battle-a1", kind: "battle", speaker: "analyst", tone: "measured", text: "The gap is coming down lap by lap. Right now {A} looks the quicker of the two.", technical: 1, when: (e) => e.facts.trend === "closing" },
  { id: "battle-a2", kind: "battle", speaker: "analyst", tone: "measured", text: "It's stable at the moment. {A} is close enough to look, but not yet close enough to strike.", technical: 1, when: (e) => e.facts.trend === "steady" },
  { id: "battle-a3", kind: "battle", speaker: "analyst", tone: "measured", text: "Running this close costs {A} front tyre. The dirty air will start to tell if it goes on much longer.", technical: 2 },
  { id: "battle-a4", kind: "battle", speaker: "analyst", tone: "wry", text: "{B}'s mirrors are getting more attention than the track right now.", wit: true },

  { id: "def-1", kind: "defence", speaker: "lead", tone: "excited", text: "{A} is holding firm! {B} has thrown everything at it for {laps} laps, and {A} still leads the pair." },
  { id: "def-2", kind: "defence", speaker: "lead", tone: "excited", text: "Superb defence from {A}. {B} is right there, {gap} seconds behind, but there's no way past." },
  { id: "def-3", kind: "defence", speaker: "lead", tone: "measured", text: "{A} keeps closing every door. {B} keeps knocking." },
  { id: "def-a1", kind: "defence", speaker: "analyst", tone: "measured", text: "{A} is giving nothing away. Every time {B} looks, the door is shut. It costs time, but it keeps the place.", technical: 1 },
  { id: "def-a2", kind: "defence", speaker: "analyst", tone: "measured", text: "The longer {B} sits in that wake, the hotter those fronts get. There's a cost to all this pressure.", technical: 2 },
  { id: "def-a3", kind: "defence", speaker: "analyst", tone: "wry", text: "{A} is driving as if the car is twice as wide as it is. Legally, mind.", wit: true },

  { id: "close-1", kind: "closing", speaker: "lead", tone: "measured", text: "{A} is reeling in {B}: {gap} seconds now, and coming down." },
  { id: "close-2", kind: "closing", speaker: "lead", tone: "anticipation", text: "Keep an eye on {A}. The gap to {B} is {gap} seconds and falling every lap." },
  { id: "close-a1", kind: "closing", speaker: "analyst", tone: "measured", text: "{rate} seconds a lap quicker. At that rate {A} is with {B} in {catch} laps.", technical: 1, when: (e) => !!e.facts.catchLaps },
  { id: "close-a2", kind: "closing", speaker: "analyst", tone: "measured", text: "{A} is taking {rate} a lap out of {B}. Whether that holds once the gap is under a second is another matter.", technical: 1 },

  // ── Times ──
  { id: "fl-1", kind: "fastestLap", speaker: "lead", tone: "measured", text: "Fastest lap of the race to {A}: a {lapTime}." },
  { id: "fl-2", kind: "fastestLap", speaker: "lead", tone: "excited", text: "Purple across the board for {A}! {lapTime}, the quickest lap so far." },
  { id: "fl-3", kind: "fastestLap", speaker: "lead", tone: "measured", text: "{A} goes quickest of anyone today, {lapTime}." },
  { id: "fl-a1", kind: "fastestLap", speaker: "analyst", tone: "measured", text: "The cars get lighter every lap as the fuel burns off. Expect the times to keep falling.", technical: 1, when: (e, s) => s.phase !== "early" && s.phase !== "start" },
  { id: "fl-a2", kind: "fastestLap", speaker: "analyst", tone: "wry", text: "{A} clearly read the memo about tyre management. And then filed it.", wit: true },

  // ── The pit lane ──
  { id: "pit-1", kind: "pitStop", speaker: "lead", tone: "measured", text: "{A} in and out of the pits: {stop} seconds stationary, {cmp}s fitted." },
  { id: "pit-2", kind: "pitStop", speaker: "lead", tone: "measured", text: "Stop done for {A}. {cmp} tyres on, {stop} seconds in the box." },
  { id: "pit-3", kind: "pitStop", speaker: "lead", tone: "measured", text: "{A} has made the stop from {pos}. On to the {cmp}." },
  { id: "pit-slow-1", kind: "pitStop", speaker: "lead", tone: "serious", text: "That's a slow one for {A}. {stop} seconds stationary, time the team didn't want to lose.", when: (e) => (e.facts.stationaryS ?? 0) > 4 },
  { id: "pit-slow-2", kind: "pitStop", speaker: "lead", tone: "serious", text: "Problem in the pit box for {A}! {stop} seconds before the car could go.", when: (e) => (e.facts.stationaryS ?? 0) > 5 },
  { id: "pit-fast-1", kind: "pitStop", speaker: "lead", tone: "excited", text: "Lightning stop for {A}! {stop} seconds, and back out on {cmp}s.", when: (e) => (e.facts.stationaryS ?? 9) < 2.4 },
  { id: "pit-a1", kind: "pitStop", speaker: "analyst", tone: "measured", text: "From the {from} to the {cmp}. Can {A} make those last to the flag? That's the question now.", technical: 1, when: (e) => !!e.facts.fromCompound && e.facts.fromCompound !== e.facts.compound },
  { id: "pit-a2", kind: "pitStop", speaker: "analyst", tone: "measured", text: "The out lap matters now. {A} has to get heat into those {cmp}s before the cars behind come through.", technical: 2 },
  { id: "pit-a3", kind: "pitStop", speaker: "analyst", tone: "measured", text: "Early stop. That's an attempt at the undercut, watch the gap to the car that was ahead.", technical: 1, when: early },
  { id: "pit-a4", kind: "pitStop", speaker: "analyst", tone: "wry", text: "Four new tyres in the time it takes most of us to find our car keys.", wit: true, when: (e) => (e.facts.stationaryS ?? 9) < 2.8 },

  { id: "uc-1", kind: "undercut", speaker: "lead", tone: "excited", text: "The undercut has worked! {A} stopped first and comes out ahead of {B}!" },
  { id: "uc-2", kind: "undercut", speaker: "lead", tone: "excited", text: "{A} has jumped {B} in the stops! That's {pos} for {A} now." },
  { id: "uc-a1", kind: "undercut", speaker: "analyst", tone: "measured", text: "Textbook. {A}'s new tyres were worth more than {B}'s extra laps on old ones.", technical: 1 },
  { id: "uc-a2", kind: "undercut", speaker: "analyst", tone: "measured", text: "{B} stayed out a lap too long. In a race this close, one lap is the whole story.", technical: 1 },

  // ── Trouble ──
  { id: "ret-1", kind: "retired", speaker: "lead", tone: "serious", text: "Oh no. {A} is out of the race." },
  { id: "ret-2", kind: "retired", speaker: "lead", tone: "serious", text: "That's the end of the afternoon for {A}. Retired from {pos}." },
  { id: "ret-3", kind: "retired", speaker: "lead", tone: "serious", text: "{A} is out. A cruel way for the race to end, from {pos}." },
  { id: "ret-a1", kind: "retired", speaker: "analyst", tone: "serious", text: "Hard to watch. The team will want to know exactly what happened before the next race.", technical: 0 },
  { id: "inc-1", kind: "incident", speaker: "lead", tone: "serious", text: "Trouble for {A}! There's damage on that car." },
  { id: "inc-2", kind: "incident", speaker: "lead", tone: "serious", text: "{A} has picked up damage. Let's see how much it costs." },
  { id: "inc-heavy", kind: "incident", speaker: "lead", tone: "serious", text: "Big impact for {A}! Heavy damage, that one hurt.", when: (e) => e.facts.text === "heavy damage" },
  { id: "inc-a1", kind: "incident", speaker: "analyst", tone: "measured", text: "If the front wing is gone, {A} loses downforce at the front, and that shows up straight away in the quick corners.", technical: 1 },

  { id: "yel-1", kind: "yellow", speaker: "lead", tone: "serious", text: "Yellow flags out. Caution in that sector." },
  { id: "yel-2", kind: "yellow", speaker: "lead", tone: "serious", text: "We have a yellow flag. Drivers, take care." },
  { id: "vsc-1", kind: "vsc", speaker: "lead", tone: "serious", text: "Virtual safety car! Everybody slows to the delta." },
  { id: "vsc-2", kind: "vsc", speaker: "lead", tone: "serious", text: "The virtual safety car is out. The race is neutralised for now." },
  { id: "vsc-a1", kind: "vsc", speaker: "analyst", tone: "measured", text: "Cheap pit stop alert. Under the VSC a stop costs about half what it does at racing speed.", technical: 1 },
  { id: "vscend-1", kind: "vscEnd", speaker: "lead", tone: "anticipation", text: "VSC ending. Back up to speed, and we're racing again!" },
  { id: "vscend-2", kind: "vscEnd", speaker: "lead", tone: "anticipation", text: "Green again! The virtual safety car is over." },

  { id: "pen-1", kind: "penalty", speaker: "lead", tone: "serious", text: "A penalty from race control: {text}." },
  { id: "pen-2", kind: "penalty", speaker: "lead", tone: "serious", text: "Race control has made its call. {text}." },
  { id: "pen-a1", kind: "penalty", speaker: "analyst", tone: "measured", text: "That time goes on at the flag, so it's about the gap behind now, not position on the road.", technical: 1 },
  { id: "inv-1", kind: "investigation", speaker: "lead", tone: "serious", text: "The stewards are taking a look: {text}." },
  { id: "inv-2", kind: "investigation", speaker: "lead", tone: "measured", text: "Something for the stewards to consider. {text}." },

  // ── Weather ──
  { id: "rain-1", kind: "rain", speaker: "lead", tone: "anticipation", text: "Here comes the rain at {track}! This could change everything." },
  { id: "rain-2", kind: "rain", speaker: "lead", tone: "anticipation", text: "Spots of rain on the camera lens. The track is getting wetter." },
  { id: "rain-a1", kind: "rain", speaker: "analyst", tone: "measured", text: "The question now is when to go to intermediates. Too early and you lose the race. Too late and you lose the car.", technical: 1 },
  { id: "rain-a2", kind: "rain", speaker: "analyst", tone: "wry", text: "Every strategist on the pit wall just got very interested in the sky.", wit: true },
  { id: "dry-1", kind: "drying", speaker: "lead", tone: "measured", text: "The rain has stopped, and a dry line is starting to appear." },
  { id: "dry-a1", kind: "drying", speaker: "analyst", tone: "measured", text: "Drying track. The first car on slicks will either look like a genius or end up in the gravel.", technical: 1 },

  // ── The race's shape ──
  { id: "half-1", kind: "halfway", speaker: "lead", tone: "measured", text: "Halfway at {track}. {A} leads, {B} second, {gap} seconds between them." },
  { id: "half-2", kind: "halfway", speaker: "lead", tone: "measured", text: "{left} laps to go. {A} still in front, {B} watching and waiting." },
  { id: "half-a1", kind: "halfway", speaker: "analyst", tone: "measured", text: "Half distance, and the tyres start to talk now. Whoever has looked after them is about to find out it was worth it.", technical: 1 },
  { id: "half-a2", kind: "halfway", speaker: "analyst", tone: "measured", text: "{gap} seconds is a comfortable lead on paper. In a race, it's one slow stop.", technical: 0, when: (e) => (e.facts.gapS ?? 0) >= 3 },
  { id: "half-a3", kind: "halfway", speaker: "analyst", tone: "measured", text: "{gap} seconds at half distance. That's not a lead, that's an invitation.", technical: 0, when: (e) => (e.facts.gapS ?? 9) < 1.5 },
  { id: "final-1", kind: "finalLap", speaker: "lead", tone: "anticipation", text: "Final lap! {A} leads, {B} {gap} seconds behind. One more lap!" },
  { id: "final-2", kind: "finalLap", speaker: "lead", tone: "anticipation", text: "The white flag is out. {A} is one lap from victory." },
  { id: "final-3", kind: "finalLap", speaker: "lead", tone: "excited", text: "Last lap, and {B} is right there! {gap} seconds! Can {A} hold on?", when: (e) => (e.facts.gapS ?? 9) < 1.2 },
  { id: "final-a1", kind: "finalLap", speaker: "analyst", tone: "measured", text: "No mistakes now. Just bring it home.", technical: 0 },
  { id: "win-1", kind: "winner", speaker: "lead", tone: "excited", text: "{A} wins at {track}! What a drive!" },
  { id: "win-2", kind: "winner", speaker: "lead", tone: "excited", text: "Chequered flag! {A} takes the victory, {B} second, {C} completes the podium!" },
  { id: "win-3", kind: "winner", speaker: "lead", tone: "excited", text: "And {A} crosses the line to win! {B} home in second." },
  { id: "win-close", kind: "winner", speaker: "lead", tone: "excited", text: "{A} holds on and wins by {gap} seconds! What a finish!", when: (e) => (e.facts.gapS ?? 9) < 1 },
  { id: "win-a1", kind: "winner", speaker: "analyst", tone: "warm", text: "Thoroughly deserved. {A} managed the race from the moment it mattered.", technical: 0 },
  { id: "win-a2", kind: "winner", speaker: "analyst", tone: "warm", text: "That's a drive the team will be talking about for a while.", technical: 0 },
  { id: "fin-1", kind: "finished", speaker: "lead", tone: "measured", text: "{A} takes the flag in {pos}." },
  { id: "fin-2", kind: "finished", speaker: "lead", tone: "warm", text: "{A} home in {pos}, from {start} on the grid.", when: (e) => (e.facts.startPos ?? 0) > (e.facts.position ?? 0) },
  { id: "fin-3", kind: "finished", speaker: "lead", tone: "measured", text: "{pos} at the flag for {A}. Not the day they wanted, starting {start}.", when: (e) => (e.facts.startPos ?? 99) < (e.facts.position ?? 0) },

  // ── Quiet spells ──
  { id: "quiet-a1", kind: "quiet", speaker: "analyst", tone: "measured", text: "A quieter phase. {A} leads by {gap}, and the gaps are settling. This is where races are managed, not won.", technical: 1 },
  { id: "quiet-a2", kind: "quiet", speaker: "analyst", tone: "measured", text: "Everyone's looking after their tyres now. {left} laps to go, and nobody wants to be the one who runs out first.", technical: 1, when: (e) => !!e.facts.lapsLeft },
  { id: "quiet-a3", kind: "quiet", speaker: "analyst", tone: "measured", text: "{A} out front with a margin of {gap} over {B}. Controlled, but not decisive yet.", technical: 0 },
  { id: "quiet-a4", kind: "quiet", speaker: "analyst", tone: "measured", text: "Behind the leaders, {P2} and {P3} are {gap23} seconds apart. That one could come alive.", technical: 1, when: (e, s) => (s.order[2]?.intervalS ?? 9) < 2 },
  { id: "quiet-a5", kind: "quiet", speaker: "analyst", tone: "wry", text: "Quiet for a moment. Which, in my experience, is exactly when something happens.", wit: true },
  { id: "quiet-a6", kind: "quiet", speaker: "analyst", tone: "measured", text: "{stoppers} of the front runners have stopped so far. The order you see isn't quite the real order yet.", technical: 2, when: (e, s) => s.order.slice(0, 6).filter((o) => o.stops > 0).length >= 2 && s.order.slice(0, 6).some((o) => o.stops === 0) },
  { id: "quiet-l1", kind: "quiet", speaker: "lead", tone: "measured", text: "Lap {lap} of {total}. {A} leads, {B} second." },
  { id: "quiet-l2", kind: "quiet", speaker: "lead", tone: "measured", text: "Still {A} in front at {track}, with {left} laps left to run.", when: (e) => !!e.facts.lapsLeft },

  // ── The stories ──
  { id: "st-rival-1", kind: "story:rivalry", speaker: "analyst", tone: "measured", text: "That's {swaps} times these two have swapped places today. {A} and {B} have a proper rivalry going." },
  { id: "st-rival-2", kind: "story:rivalry", speaker: "analyst", tone: "wry", text: "{A} and {B} again. At this point they should share a podcast.", wit: true },
  { id: "st-recov-1", kind: "story:recovery", speaker: "analyst", tone: "warm", text: "Remember {A} dropped to P{from} earlier? P{now} now. That's a recovery." },
  { id: "st-recov-2", kind: "story:recovery", speaker: "lead", tone: "warm", text: "What a fightback from {A}: from P{from} to P{now}." },
  { id: "st-under-1", kind: "story:underdog", speaker: "lead", tone: "warm", text: "And let's not forget {A} started P{start} today. P{now} now, and fully deserving it." },
  { id: "st-under-2", kind: "story:underdog", speaker: "analyst", tone: "warm", text: "Nobody had {A} in the top three before the start. Somebody forgot to tell {A}." },
  { id: "st-pit-1", kind: "story:pitTrouble", speaker: "analyst", tone: "measured", text: "That's {lost} seconds lost in the pit box for {A}. Small margins, but they add up over a race.", technical: 1 },
  { id: "st-alt-1", kind: "story:altStrategy", speaker: "analyst", tone: "measured", text: "{A} is the odd one out on the {cmp}s while the others run the {others}s. It's either inspired or very brave.", technical: 1 },
  { id: "st-alt-2", kind: "story:altStrategy", speaker: "analyst", tone: "measured", text: "Different strategy for {A}: the {cmp} tyre against everyone else's {others}. We'll know in ten laps if it was right.", technical: 1 },
  { id: "st-press-1", kind: "story:leadPressure", speaker: "analyst", tone: "measured", text: "{A} has had {B} in the mirrors for {laps} laps now. Leading under that kind of pressure is exhausting.", technical: 0 },
  { id: "st-charge-1", kind: "story:charge", speaker: "lead", tone: "excited", text: "{A} is on a charge! {passes} cars passed in the last five laps." },
  { id: "st-charge-2", kind: "story:charge", speaker: "analyst", tone: "measured", text: "{A} is cutting through the field. {passes} passes in five laps, that's pace the cars ahead can't match.", technical: 1 },

  // ── Back to the race after the radio ──
  { id: "resume-1", kind: "resume", speaker: "lead", tone: "measured", text: "Back to the racing." },
  { id: "resume-2", kind: "resume", speaker: "lead", tone: "measured", text: "As we were saying," },
  { id: "resume-a1", kind: "resume", speaker: "analyst", tone: "measured", text: "As I was saying," },
  { id: "resume-a2", kind: "resume", speaker: "analyst", tone: "measured", text: "Where was I? Yes:" },
];

function cmpOf(s: RaceStory, code?: string): string | undefined {
  if (!code) return undefined;
  return s.order.find((o) => o.ref.code === code)?.compound ?? s.drivers[code]?.compound;
}

const ORD = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"];

/** A template filled from an event and the story, or null when a slot has nothing to fill it */
export function fill(t: LineTemplate, e: CommentaryEvent, s: RaceStory, extra: Record<string, string | number> = {}): string | null {
  const [a, b, c] = e.drivers;
  const f = e.facts;
  const lapsLeft = f.lapsLeft ?? (s.totalLaps ? Math.max(0, s.totalLaps - s.lap + 1) : undefined);
  const val: Record<string, string | number | undefined> = {
    A: a?.short,
    A_full: a?.name,
    B: b?.short,
    C: c?.short ?? s.order[2]?.ref.short,
    pos: f.position ? `P${f.position}` : undefined,
    posWord: f.position ? ORD[f.position - 1] : undefined,
    gap: f.gapS !== undefined && Number.isFinite(f.gapS) ? f.gapS.toFixed(f.gapS < 10 ? 1 : 0) : undefined,
    laps: f.lapsTogether,
    places: f.places,
    start: f.startPos ? `P${f.startPos}` : undefined,
    lap: s.lap,
    total: s.totalLaps || f.totalLaps || undefined,
    left: lapsLeft,
    cmp: f.compound,
    from: f.fromCompound,
    cmpA: cmpOf(s, a?.code),
    cmpB: cmpOf(s, b?.code),
    stop: f.stationaryS !== undefined ? f.stationaryS.toFixed(1) : undefined,
    lapTime: f.lapMs ? lapText(f.lapMs) : undefined,
    rate: f.rateS !== undefined ? f.rateS.toFixed(2) : undefined,
    catch: f.catchLaps ?? undefined,
    reason: f.reason,
    text: f.text,
    track: s.trackName || undefined,
    leader: s.leader?.short,
    field: s.order.length || undefined,
    P3: s.order[2]?.ref.short,
    gap23: s.order[2]?.intervalS !== undefined ? s.order[2].intervalS!.toFixed(1) : undefined,
    stoppers: s.order.slice(0, 6).filter((o) => o.stops > 0).length || undefined,
    P2: s.order[1]?.ref.short,
    rain: f.rainPct,
    ...extra,
  };
  let missing = false;
  const out = t.text.replace(/\{(\w+)\}/g, (_, k: string) => {
    const v = val[k];
    if (v === undefined || v === null || v === "") {
      missing = true;
      return "";
    }
    return String(v);
  });
  return missing ? null : out.replace(/\b1 laps\b/g, "1 lap").replace(/\b1 laps left\b/g, "1 lap left");
}

export function lapText(ms: number): string {
  const m = Math.floor(ms / 60000);
  const sec = (ms % 60000) / 1000;
  return m > 0 ? `${m}:${sec.toFixed(3).padStart(6, "0")}` : `${sec.toFixed(3)}`;
}
