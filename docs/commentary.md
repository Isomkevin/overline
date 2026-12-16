# Race commentary

A two-person broadcast booth that follows the race. It speaks only from what happens on track, stops for the race
engineer's radio, and works fully without AI and without a connection. With AI on, the booth writes its own lines.
Every line is checked against the race before it is said.

Code: `src/lib/commentary/`. Settings: Settings → Audio → Race commentary. Checks:
`npx tsx scripts/verify/verify-commentary.ts`. Cloud contract: [commentary-cloud-contract.md](commentary-cloud-contract.md).

## 1. What the player gets

| Role | What the booth does |
|---|---|
| **Driver** (you have the car) | The big moments and your own race: the start, a new leader, passes involving you, incidents, the final lap, the flag. Long gaps between lines. The engineer always comes first. |
| **Engineer** (engineer mode or the autopilot: the AI drives, you run the pit wall) | The whole field: battles, stops, undercuts, tyres, stories. More analysis and shorter gaps. Still never over the engineer. |
| **Spectator** | The role exists in the director (`PlayerRole`), with the busiest pacing. The game has no spectator mode to switch it on yet. |

**Presets:**

| Preset | Voices | How often | Analysis | Announces |
|---|---|---|---|---|
| Full broadcast | Two | Busy | Deep | Everything |
| Driver focus (default) | Two | Big moments | Light | Passes, incidents, weather |
| Engineer focus | Two | Normal | Deep | Everything |
| Minimal | One | Big moments | Light | Passes, incidents, weather |
| Off | | | | Nothing |

Changing any switch makes the preset "Custom".

**Switches:**
- On or off.
- AI on or off.
- One or two voices.
- Volume.
- Intensity: calm, normal or lively.
- How often: big moments, normal or busy.
- Technical analysis: light, some or deep.
- Announcements by type: passes and battles, pits, incidents, fastest laps, strategy, weather.
- Real-world news.
- Captions.
- Language: English only for now.

The settings live in `settings.audio.commentary`. They are saved with the account and read live each frame, so a change
takes effect at once. Turning commentary off changes nothing else in the race.

## 2. The booth

**Nia Achieng**, lead commentator (speaker `lead`):
- Was a Safari Rally co-driver before the microphone.
- Quick, vivid and clear. Carries the thread of the race.
- Lifts her voice for the big moments and stays level for the small ones.

**Theo Brandt**, technical co-commentator (speaker `analyst`):
- Spent twenty years as a race engineer on the pit wall.
- Measured. Explains tyres, gaps and strategy.
- Has a dry line ready when the moment allows one.

Both are original characters. Neither is modelled on a real commentator, and no line is taken from a broadcast. With one
voice, Nia speaks alone. The speech engine gives each their own voice where the browser has two, and the analyst a lower
pitch where it has one. Rate and pitch follow each line's tone: excited, anticipation, measured, serious, warm or wry.

## 3. Architecture

```
RaceStatus (authoritative: the page's field or the sim worker's)
   │  each frame
   ▼
CommentaryDetector ──events──▶ RaceContextManager (drivers, order, stories, recent)
   │                                   │
   ▼                                   ▼
CommentaryDirector ── score, cooldowns, pacing by role, queue, stale drop
   │        ├─▶ DeterministicEngine (curated library, conditions, no repeats)  ← always
   │        └─▶ CommentaryAiProvider (local model / Overline Cloud / mock)   ← when on, in budget
   │                 └─ groundLines(): drivers, numbers, length, tone, news ids checked
   ▼
VoiceArbiter ◀── engineer radio (EngineerVoice), the player on the radio, race control
   │
   ▼
VoiceOutput: SpeechVoice (browser speech) | ClipVoice (recorded or cloud audio, ducks)  ──▶ captions
```

| Module | File | Job |
|---|---|---|
| A. Race event interface | `detector.ts` | `RaceStatus` frames in, `CommentaryEvent`s out. Pure. |
| B. Race context manager | `context.ts` | Each driver's race, the stories, recent events. `RaceStory` snapshots. |
| C. Commentary director | `director.ts` | Whether, who, when, how urgent. Interrupt and resume. Stats. |
| D. Deterministic engine | `library.ts`, `deterministic.ts` | The curated library and its selection. |
| E. AI engine | `ai.ts`, `news.ts` | Provider interface, prompt, parsing, grounding check, news cache. |
| F. Voice and audio | `voice.ts`, `captions.ts` | Priority arbiter, speech and clip voices, ducking, captions. |
| G. Configuration | `config.ts` | Settings, presets, pacing per role, remote config. |

`index.ts` puts the modules together. `drive-session.ts` makes one booth per race session and feeds it
`{ race, nowMs, names, rain, trackName }` each frame. It also connects the engineer's voice to the arbiter, and holds the
booth while the radio box is open. Nothing flows back into the simulation.

## 4. Events and context

**Events** (`types.ts`, `CommentaryEventKind`):

| Group | Events |
|---|---|
| Start | `raceIntro` (grid, laps, weather), `lightsOut`, `startGains` (biggest gain on lap 1) |
| Racing | `overtake`, `newLeader`, `battle` (within 1 s at two lap lines), `defence` (attacker within 0.4 s for 3+ laps, no pass), `closing` (0.25 s a lap or more, with the laps to catch) |
| Times | `fastestLap` (from lap 3) |
| Pits | `pitStop` (time stationary, tyres), `undercut` (stopped first, came out ahead) |
| Trouble | `retired`, `incident` (a damage jump of 0.25 or more) |
| Race control | `yellow`, `penalty`, `investigation` (from the race control feed), `vsc`, `vscEnd` |
| Weather | `rain`, `drying` |
| Milestones | `halfway`, `finalLap`, `winner`, `finished` (the player at the flag) |
| Filler | `quiet` (70 s with nothing: room for analysis) |

Each event carries:
- its drivers, each with name, code, team and whether it is the player;
- the facts a line may use, and only those;
- an importance from 0 to 1;
- a stale time, after which it is not said;
- a `serious` flag, which means no humour.

How events are read:
- A pass counts only when the new order holds for 2.5 s, and neither car is in the lane or retired.
- Two passes in one change are the most that are reported.

**Stories** (`StoryKind`), kept by the context manager:
- rivalry: two drivers have swapped places twice or more;
- recovery: back up three or more places from a low point;
- underdog: started in the back 40% of the grid, now in the top three;
- pit trouble: a stop 1.6 times the median or slower;
- alternative strategy: a top-six car on a compound the others aren't on;
- lead pressure;
- charge: three passes in five laps.

A story is told at most three times, never within six laps of the last telling, and only while it is current.

## 5. The director's rules

**Score:**
- Score = importance × field weight. The field weight is 1 for the player's own events, and for any event with an
  importance of 0.9 or more (a new leader, the start, the flag). Otherwise it is 0.55 when driving and 1 on the pit
  wall.
- Add 0.2 for the player's own event while driving, and 0.15 for a serious one.
- An event is said only if its score reaches the role's minimum.

| Role | Gap between lines | Minimum score |
|---|---|---|
| Driver | 22 s | 0.45 |
| Engineer | 10 s | 0.25 |
| Spectator | 7 s | 0.18 |

The frequency setting scales these: the gap by 1.7 / 1 / 0.65, the minimum by +0.15 / 0 / −0.08.

**Timing:**
- The gap shrinks for bigger moments: to 30% at importance 0.9, and to 55% at 0.7.
- Serious events, and events of importance 0.95 or more, need no gap at all.
- Cooldowns: by kind (overtake 6 s, battle 25 s, quiet 90 s and so on), and 15 s for the same kind about the same
  drivers.
- At most 2 events wait (3 for the engineer and spectator roles), best first. Stale ones are dropped.

**One line at a time:**
- An exchange is the lead's line, a 280 ms breath, then the analyst.
- The analyst's line is colour. A big moment waiting (serious, the start, a new leader) cuts across it or replaces it.
- The analyst follows the lead with a probability set by the technical level: 35%, 60% or 85%. A current story is
  preferred 70% of the time.

## 6. Audio priority and the engineer

| Priority | Channel | Notes |
|---|---|---|
| 1 | Race control and safety | |
| 2 | Engineer's radio | |
| 2 | The player talking (radio box open) | |
| 3 | Critical alerts | |
| 4 | Commentary | |
| 5 | Ambience | |

The priorities are configurable (`VoiceArbiter.priority`).

**When a higher channel starts:**
- **Recorded or cloud audio (`ClipVoice`):** the commentary ducks to 22% of its volume over 0.25 s, keeps playing, and
  comes back up after.
- **Browser speech synthesis:** the browser has one speech queue for the page, so the booth stops. The line is kept if
  less than 70% of it was said and it is still news.

**After the higher channel ends:**
- The kept line comes back with a way in: "As we were saying," or "As I was saying,".
- A library line is reworded so it is never repeated word for word.
- Anything that went stale meanwhile is not said.
- While the engineer or the player is on the radio, the booth waits.

**The engineer's side:** `EngineerVoice` opens the engineer channel as soon as a call is queued. That stops the booth
before the engineer speaks, and the channel closes when the engineer has nothing left to say. Commentary never delays
the engineer.

## 6a. Voices

The booth speaks through `NaturalVoice` (`src/lib/commentary/voices/`). The player picks the engine in Settings →
Audio → Commentary → Voice engine.

| Engine | Where it runs | Notes |
|---|---|---|
| **Automatic** (default) | Kokoro on the player's computer while it makes lines faster than they are said; Overline Cloud's voices when it can't and a server is connected | Measured on a typical line as the model loads (time to make ÷ length, kept under 0.8), then from every line. |
| **Kokoro** | In the browser, on the player's computer, in a Web Worker | Kokoro-82M (Apache-2.0) through `kokoro-js` and transformers.js. WebGPU (fp32) where the browser has it, otherwise WASM (q8, about 92 MB, downloaded once from Hugging Face and cached). No account, nothing leaves the computer. |
| **Local speech server** | Any OpenAI-compatible `/v1/audio/speech` server the player runs (Kokoro-FastAPI on `http://localhost:8880` by default) | For slow machines: a server on a GPU, or on another computer on the network. |
| **Overline Cloud** | `POST /v1/audio/speech` on the player's Overline Cloud connection | See the cloud contract, section 3a. |
| **Browser (basic)** | The operating system's speech | The fallback for every line the others can't make in time. It picks the best voices the computer has first: Edge's and Chrome's "Natural" and "Online" voices on Windows, Google's, Apple's Premium and Enhanced ones. |

- **Voices:** Nia defaults to `bf_emma`, Theo to `bm_george`. Each can be changed, with a Listen button.
- **Timing:** a line is made when it is chosen (`prepare`), its first sentence first, so a slow computer starts it
  sooner and makes the rest while the first is heard (the rest goes to the browser's voice if it isn't ready 2.5 s
  later). Most lines are ready by the time they are due. If it isn't
  ready within 6.5 s, that line goes to the browser's voice. After three misses in a row the engine rests and the
  browser voice carries the race; a ready line wakes it again.
- **Sound:** high-pass at 85 Hz, a small presence lift at 3.2 kHz, and a compressor, so the booth sits above the
  engine noise. Ducking under the engineer is a volume ramp to 22%, as with `ClipVoice`.
- **Speed:** a 5-second line takes about 3.5 s to make on a laptop CPU with WASM, and well under a second with WebGPU.
  A software-only GPU (as in our test machines) is too slow: there the fallback carries most lines.
- **Licences:** Kokoro-82M is Apache-2.0. Its phonemiser uses espeak-ng (GPL-3.0), which the AGPL-3.0 game can ship.
- **The demo video** was voiced with the same model and voices, made offline from the lines the race chose.

## 7. AI

- **Provider interface:** `CommentaryAiProvider { id, available(), generate(req, signal) }`. There are three:
  - the race engineer AI's provider (Ollama or an OpenAI-compatible server);
  - Overline Cloud (`/v1/chat`, purpose `commentary`, until the dedicated endpoint exists);
  - a mock: `?commentary=mock` in the address, or the verification script.
- **Request:** the event, the race story cut to what a prompt needs (top 12, stories, recent events, weather, VSC), the
  speakers allowed, the tone, the technical depth, the lines said lately, the news when allowed, and the personality
  version. The prompt is `BOOTH_PROMPT` in `ai.ts`.
- **When it is asked:**
  - only for chosen events, never for serious ones (those use the library, for speed and certainty);
  - at most 120 calls a race, and at least 4 s apart;
  - with a 2.6 s latency budget, cut short by how long the event stays news.
  - If the AI is late, fails or answers badly, the library line is said instead, and the late answer is discarded.
- **Grounding check (`groundLines`):** a line is dropped if:
  - it has more than 34 words;
  - its speaker is not in the booth;
  - it is wry, or uses joke words, in a serious moment;
  - it has any number not among the facts (places, gaps, laps, times, counts, story facts);
  - it has any three-letter code that is not a driver in the race;
  - it uses a news id it was not given.
  - If no line is left, the library's line is said.
- **News (`news.ts`):**
  - Off by default. Needs AI and a `NewsProvider`; none exists until Overline Cloud provides one.
  - Fetched outside the live path: once when a race loads, then hourly.
  - Only verified items from approved sources, published within 14 days, are used. Each keeps its source, URL and times.
  - Offered only in quiet spells, one item at a time, each item used once a race.
  - The prompt labels them as real-world news, not part of the race.

## 8. Without AI

The library (`library.ts`):
- About 150 lines over every event kind and every story. Each is a template whose slots are filled only from the facts;
  a missing slot rules the line out.
- Conditions pick the line that fits the case: a pass for the lead, for a podium place or for points, after a long
  fight, late in the race, several places at once, the player passing or passed; a slow or quick stop, a compound
  change, a close finish, a wet start.
- Lines chosen least recently first, with randomness among equals, so no template repeats until the others have been
  used.
- Wit is marked, and never used in serious moments or at calm intensity.
- The analyst's lines are gated by technical level.
- Without AI or a connection, the whole race is called this way.

## 9. Overline Cloud

See [commentary-cloud-contract.md](commentary-cloud-contract.md) for the requests, responses, configuration, sign-in,
failure handling and event payloads.

- **What exists now:** the game side (`CommentaryAiProvider`, `CommentaryRemoteConfig`, `NewsProvider`, `ClipVoice` for
  cloud audio) and a working route through Overline Services' `/v1/chat`.
- **Hard rule:** nothing in the race depends on the cloud.

## 10. Verification

`scripts/verify/verify-commentary.ts` runs a scripted 10-lap race seven ways.

**The race:** a grid, lights out, a fight for the lead ending in a pass, the player passing a car, a stop, a retirement,
a fastest lap, the final lap and the flag. The engineer's radio cuts in on the booth.

**The seven runs:**
1. Library, full broadcast.
2. Driver focus.
3. Engineer focus on the pit wall.
4. A mock AI.
5. A mock AI that invents a record every second call and fails every third.
6. AI on but unreachable.
7. Commentary off.

**What it checks:**
- The intro names the circuit and the pole sitter, and the start is called.
- The pass for the lead names the right two drivers, never reversed.
- The retirement is called, with no humour about it, and the winner is called.
- Only drivers in the race are named, and no line is repeated word for word.
- No frame has the booth speaking under the engineer. The interrupted line comes back with a way in.
- Driver focus says less than the full broadcast but still calls the lead changing hands.
- The engineer role gets the analyst's lines.
- AI lines are used. Every invented line is rejected, and outages are covered by the library.
- Offline, the library carries the whole race. Off means silent.
- The library chooses a line in under 5 ms. A frame costs under 0.3 ms on average (about 0.01 ms measured).

## 11. Known limits and next steps

- **English only.** The library, the AI prompts and the voices are English. Other languages are on the backlog:
  they need their own library (not a translation of this one), Kokoro voices or another model per language, and
  name pronunciation per language.
- Kokoro is too slow on machines without a real GPU or a fast CPU; there the browser voice carries most lines.
- No spectator or replay mode switches the spectator role on yet.
- Team names reach the booth only where the race carries them. A career round names drivers; quick races use codes.
- The championship context field is defined, but the race does not fill it yet.
- Safety car (as opposed to VSC) and red flags: the game has neither yet.
