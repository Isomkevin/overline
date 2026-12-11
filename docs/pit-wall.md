# Pit wall: the race engineer answers with UI (OpenUI)

Overline's entry for **Burn the Chat** (OpenUI buildathon, Wildcard track): generative UI inside a running racing game.

Ask the engineer on the radio ("should I box?", "how are my tyres?", "gap behind?") and, besides the spoken answer, a **pit wall panel** builds itself on the HUD as the model writes it in OpenUI Lang. Its buttons are real orders to the car: **box this lap** for a compound, **stay out**, an **engine map**, **brake balance**. The engineer confirms on the radio, and the panel shows ✓. Follow-up buttons ask the engineer again.

The pit wall also speaks up unasked when a call needs a decision (tyres hot or cold, a place lost, the final lap), at most once every 30 seconds.

## How it works

| Piece | File |
| --- | --- |
| The pit wall's component library (Wall, Headline, Stats, Tyres, Gap, Laps, Plan, Option, Call) and its actions (Box, StayOut, EngineMap, BrakeBias) | `src/lib/ai/pit-wall/pit-wall-library.tsx` |
| Race state, streaming from the engineer AI, the game's own panels | `src/lib/ai/pit-wall/pit-wall.ts` |
| The panel on the HUD (its own React root) | `src/lib/ai/pit-wall/pit-wall-ui.tsx` |
| Wiring: radio questions, unasked calls, orders to the car | `src/lib/drive-session.ts` (search "pit wall") |

- **Any engineer AI**: the same setting as the radio (Settings → Audio → Race engineer AI): Ollama, an OpenAI-compatible server (LM Studio, llama.cpp, vLLM), or Overline Cloud. Ollama and OpenAI-compatible servers stream; the panel draws statement by statement.
- **Small prompt**: a custom library of 12 motorsport components and 4 actions, about 6 KB of prompt, so a small local model can write it.
- **Facts only**: the model gets the race as the HUD shows it (`raceContext`) plus the crew's plan, compounds, engine map and brake balance, and is told to use only those numbers.
- **Safe orders**: buttons go through the same functions as the MFD (`pitStop.setStrategy`, `setLiveTuner`). A Box needs a compound the crew has and pit stops in the session; brake balance stays within 3% of the driver's setting.
- **Works offline**: with no AI, or when it's slow or fails, the game writes the panel itself in OpenUI Lang (`gamePanel`) from the same facts. The caption under the panel says who drew it.

## Run

```bash
npm install
npm run dev
```

Start a race, press the radio key, ask "should I box?".

## 60-second demo

1. *(0–10 s)* Mid-race, full speed. Press the radio key: "How are my tyres?" The panel builds on the right: rears red, 112°.
2. *(10–25 s)* "Should I box?" A strategy panel with two options. Click **Box mediums**: the engineer says "Box this lap, box this lap", and the car peels into the pit lane.
3. *(25–40 s)* Back out; NOR closes in. The pit wall pops up unasked: "NOR closing, defend", **Quali map**. Click it.
4. *(40–60 s)* Show the same panel drawn by the game with the AI off, then the OpenUI Lang it came from. "The engineer doesn't talk at you. It draws the pit wall."
