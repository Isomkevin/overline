# Overline × OpenUI: the pit wall, the broadcast and the Paddock

Overline's entry for **Burn the Chat** (the OpenUI buildathon), Wildcard track: generative UI inside a running racing game, written by the race engineer AI in OpenUI Lang and drawn as it streams.

## 1. The pit wall (in the race)

Ask the engineer on the radio and, besides the spoken answer, a **pit wall panel** builds itself on the HUD. Its buttons are real orders to the car, sent through the same functions as the MFD: **Box** for a compound (with repairs), **Stay out**, **Engine map 1–5**, **Brake balance** (within 3% of yours). The engineer confirms on the radio.

| Ask | Panel |
| --- | --- |
| "How are my tyres?" | Four tyres coloured cold, in the window or hot, with wear; a smooth map when they're hot |
| "Should I box?" | Pit window, wear, the mandatory stop, two options with their buttons |
| "Gap behind?" | Gap bars with trend; "defend" and a quali map when a car is closing |
| "Fuel?" | Fuel against what the laps left need (measured per lap); lift-and-coast target, lean map |
| "Damage?" | Damage meter, box-and-repair |
| "Track limits?" | Strikes of the allowance, what a penalty costs against the car behind |
| "It's raining, inters?" | Rain, water on the line, track temperature; box for inters or wets |
| "Can I get him?" | Battery, the gap ahead, when to deploy; quali map |
| "Any flags?" | Yellow, blue or VSC banner; box under the VSC |
| "Brief me" / "How did I do?" | The broadcast graphics below |

It also **speaks up unasked** when something needs a decision: tyres hot or cold, a place lost, the final lap, a track-limits strike, a penalty, damage, rain on slicks, a drying track, a new flag, a fuel shortfall, a flat battery, a car to attack. That's at most one panel every 30 seconds.

**Cinematic look:** panels wipe in like a broadcast graphic, with a scanline sweep, rows cascading in and a radio chirp. Urgent panels pulse red with an RGB glitch and a triple beep.

## 2. The broadcast: briefing and debrief

- **Before the lights:** a full-screen **race briefing** with letterbox bars and film grain. It shows the conditions, your grid slot and laps, the rivals the Overlord remembers (your nemesis, your record against each), and the plan adopted in the Paddock. It holds the start like the career's pre-race show; Enter goes racing.
- **In an Overlord trial**, the Overlord itself speaks. It brings its decree, its marked corners, the weather it chose and a low sting, and its voice reads the decree.
- **After the flag:** the **debrief**. It shows your result, **where the time went** (the average loss per lap in each sector against your own best, measured at the sector lines), the lap chart, best lap against the field's, and in a trial the Overlord's **verdict stamp** with its mood moving.

## 3. The Paddock (between races)

`/paddock`, or **The Paddock** on the career screen. You're the team principal, and your AI staff write you memos in OpenUI Lang:

- **Ines Varga, Technical Director:** turns the Overlord's model of your driving (where you lose time, by kind of corner) into development packages you fund from the budget.
- **Tomás Reyes, Race Strategist:** plans the next round from its real laps and mandatory stops. The plan you adopt is read out in that circuit's race briefing.
- **Odile Marchetti, Regulations & Grey Areas:** reads **the rulebook generated from the game's own code** (`src/lib/paddock/rulebook.ts`) and finds what it allows. Examples: the pit-lane speeding margin (3 km/h for 0.4 s), the jump-start threshold (0.5 m), and the weighted track-limits formula, which scores any gain under 0.16 s as zero when you lift and cut under 1.5 m. Each play carries its protest risk. She'll also protest a rival for you.
- **The Stewards:** rule on your protests, rivals' protests against your plays, and the penalties from your career rounds. Fines and the stewards' trust move with each ruling.

The Paddock reads the career save (standings, next round, last result and its penalties) and the Overlord's memory. With no career under way it opens on a demo season.

The Paddock now has a technical side too: the Factory, nine AI constructors, the Federation's technical regulations, deterministic hearings, and every car built to its own team's spec in the physics. It is documented in [paddock.md](paddock.md).

## Run

```bash
npm install
npm run dev
```

- **The race:** start a race, press the radio key, and ask.
- **Recording:** add `?pitwall=showcase` to the play URL (`/play?pitwall=showcase`). The pit wall then runs through every panel during the race, one every 14 seconds.
- **Paddock:** open `/paddock`.
- **AI:** Settings → Audio → Race engineer AI (Ollama, LM Studio or any OpenAI-compatible server, or Overline Cloud). Without one, the game writes every panel, graphic and memo itself in OpenUI Lang from the same facts. The caption under each says who drew it.

## Files

| | |
| --- | --- |
| `src/lib/ai/pit-wall/pit-wall-library.tsx` | Pit wall components and orders |
| `src/lib/ai/pit-wall/pit-wall.ts` | Race state, streaming, the game's own panels, the unasked-panel watcher |
| `src/lib/ai/pit-wall/broadcast-library.tsx`, `broadcast.ts`, `broadcast-ui.tsx` | Briefing and debrief |
| `src/lib/ai/pit-wall/cinema.ts` | Animations and sounds (Web Audio, no files) |
| `src/lib/paddock/*` | Rulebook, Paddock state, staff, memo library |
| `src/components/paddock/*`, `src/app/paddock/page.tsx` | The Paddock page |
| `src/lib/drive-session.ts` | Wiring (search "pit wall", "briefing", "showcase") |

## 75-second video (cinematic cut)

1. *(0–8 s)* Black, then the Overlord's sting. The briefing wipes in, letterboxed: *"You leave nine percent of the car on the table in the slow corners… I brought the rain."* Press Enter; the lights go out.
2. *(8–25 s)* Onboard, full speed. "How are my tyres?" The panel slams in with rears red. "Should I box?" Click **Box mediums**: "Box this lap, box this lap." Cut to the car peeling into the pit lane.
3. *(25–40 s)* Rain starts. The pit wall speaks up unasked: **Wet track: box for inters**, pulsing red. Then a VSC: **Box under VSC**.
4. *(40–52 s)* NOR closes in. **NOR closing, defend** glitches in. Quali map. Hold the place to the flag.
5. *(52–65 s)* The debrief: P3 punches in, sector 2 glows red, and the **TRIUMPH** stamp slams down as the mood moves.
6. *(65–75 s)* Hard cut to the Paddock. Odile's memo streams in, the clause cited straight from the code: *"race control's own formula scores any gain under 0.16 s as zero."* Click **Protest ROU**. The Stewards' stamp: **DISMISSED**.
