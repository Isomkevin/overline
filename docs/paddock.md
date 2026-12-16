# The Paddock

The Paddock is Overline's motorsport-management layer. Between career rounds you run a constructor: the Factory builds the car, nine AI constructors build theirs, and the Federation's technical regulations decide what may race. On track, every car is built to its own team's spec in the full physics.

At its heart is the gap between **what a rule says and what its test can check**. It plays as an F1-style management sim first; the grey areas show themselves through events, rumours and hearings.

The Paddock is a showcase module on Overline, under the Dungeon & Games R&D mission: AI as the native intelligence of a game.
- The AI advises, argues, writes and runs rival teams.
- It never decides a verdict, a number or the car's physics.

Planning documents: the feasibility assessment ("Overline Motorsport Simulation — Feasibility Assessment") and the measurement spike, `docs/paddock-spike.md`.

## What's in it

### The car: one spec per car, in the physics

`src/lib/sim/performance-spec.ts`. A `CarPerformanceSpec` holds:
- drag area
- front and rear downforce
- engine torque
- tyre grip
- an optional **aeroelastic rear wing**, whose angle of attack falls with speed through the wing's own lift and drag tables

How it gets to the car:
- `VehiclePhysics` reads the spec in the aero (wing and map paths), the engine torque and the tyre grip.
- `SimulatorCar.setPerformanceSpec` sets it.
- The AI field builds each car to its own spec (`AiFieldOptions.specs`, `AiOpponentField.setCarSpecs`).
- The worker race carries the specs in its `start` command.
- The page's car stand-in passes the call to the worker.
- A neutral spec leaves every car exactly as before.

In a career round:
- The player's car carries the development levels and the Factory's fitted parts.
- Every rival carries its constructor's car.
- The field's skill is the career's own. The speed difference is in the cars.

Every car's **speed trap**, its highest speed of the race, is in the race standings (`RaceStandingEntry.speedTrapKmh`). The Paddock reads it back as public timing.

### The technical world: `src/lib/paddock/tech/`

| File | What it does |
| --- | --- |
| `regulations.ts` | Six clauses, each with **intent**, **test(s)** (kind, parameters, tolerance) and **clarity**. Versioned: a technical directive adds a test and raises clarity from the next season (`rulebookFor`). |
| `parts.ts` | The Factory's catalogue. Seven conventional parts and six **concepts in grey areas**, each passing its clause's published test while breaking its intent. The concepts: aeroelastic rear wing (T3.4), stepped floor exit (T3.7), cockpit stall vent (T3.15), tuned nose ballast (T4.2), overrun energy blowing (T5.9), toe-adjust steering column (T10.3). Fictional names, inspired by real cases. |
| `scrutineering.ts` | Runs a clause's tests on a part's design. Tells legal, grey and illegal apart. |
| `hearing.ts` | **Deterministic hearings.** Inputs: tests, intent, the clause's clarity, evidence, precedents, the stewards' strictness and the defence. Each factor is a signed weight; the verdict follows from the total. Possible outcomes: excluded (failed test), excluded (intent, with a precedent), banned from the next round on, legal until a directive, dismissed. Every grey-area ruling drafts a directive closing the gap next season. |
| `constructors.ts` | The player's team and nine AI teams with **personalities** (Conservative, Innovator, Political Operator, Copycat, Aggressor). Each personality is a set of numbers the utility AI reads. |
| `surrogate.ts`, `surrogate-fit.ts` | The **simulation department**: a learned model of spec → lap-time change by circuit features, fitted to the spike's physics runs. Predictions carry an error bar that the department's level narrows. When the prediction and the track disagree, that's correlation. |
| `world.ts` | The season engine. The player's actions: commission, fit, take off, hire, protest, defend. `advanceRound` handles points, money, sponsors, public timing, **rival intelligence**, the factories and season ends. Directives come into force at a season end, and parts that now fail come off every car. `simulateRound` runs background rounds for the demo and the checks; a career round always comes from the real race. |
| `summary.ts` | The facts the staff are given. |
| `store.ts` | One world per career. The career's grid is dealt to the constructors and dealt again each new career season, the cars kept. `recordTechRound` takes a raced round, once. |
| `sim-test.worker.ts`, `sim-test-host.ts` | The **simulator test**: the AI driver laps your car with and without a part on the full physics, for the true gain and trap change on the next circuit. |
| `circuit-features.ts` | How much a circuit rewards straights or corners, from its own curvature. |

**Rival intelligence** reads only public information:
- Speed-trap jumps against a team's own average, for drag tricks.
- Lap gains with an unchanged trap, for corner tricks.
- Pit-lane photographs, weighted by how visible the part is.

Each AI team protests by its eagerness and the evidence. A team running the same trick keeps quiet. A Copycat builds what survived a hearing. A Conservative never builds a concept.

### Into and out of the race

`src/lib/paddock/paddock-race.ts`, `src/components/career/useCareerDrive.ts`, `src/lib/drive-session.ts`:

- **Before a round:** `paddockBrief` gives the player's spec and every rival's by id. The career maps the ids to the codes they race under. The briefing names the Factory's parts and any grey area on the car.
- **After a round:** the classification, best laps and speed traps go to `recordTechRound`. The world advances a weekend.
- **One bank account:** the Paddock's ledger. The world's sponsor money, prize fund, fines and deposits are booked in it (`reconcile` in `Paddock.tsx`). The player's prize money per round is paid once, by the Paddock's catch-up.
- **Engineer mode** (the Race weekend card): from the lights the AI driver has the car. You watch from any camera, call stops and maps from the pit wall, and press the autopilot key to take the wheel or hand it back.

### The page

`/paddock` (`src/components/paddock/Paddock.tsx`, `TechPanel.tsx`):

- **The staff's memos** (OpenUI), now with the Factory's facts:
  - The Technical Director proposes parts by the simulation department's numbers (`Part`, `@Commission`).
  - The regulations specialist proposes grey-area concepts and protests a rival's seen part (`@ProtestPart`).
  - Without an AI, the game writes the memos from the same facts.
- **Factory:** the catalogue with predictions, legality and the simulator test; the race car with its spec in the physics; the shelf; projects; departments to hire into.
- **The grid:** the constructors' table, personalities, speed traps, what the cameras see, and protest buttons.
- **Stewards' room:** technical protests, with evidence. You can defend on the letter or withdraw. Rulings show every factor with its weight. Directives are listed with who opened the gap.
- **Technical regulations:** intent, tests, tolerance and clarity, plus amendments.
- **Paddock wire:** the world's news.

With no career under way, the page opens a demo world that has already run a few background rounds.

## Checks

```bash
npx tsx scripts/verify/verify-paddock-tech.ts   # spec in the physics, rulebook, hearings, surrogate, world, store
npx tsx scripts/verify/verify-paddock-race.ts   # development and plays into the race and back
```

## Not built yet (deliberately)

- **Multiplayer constructors and asynchronous leagues:** planned for later.
- **The Team Principal and Regulatory Specialist as separate careers.** For now you play one role at the desk: you fund the Factory, choose the concepts and run the hearings.
- **Appeals, a driver market and LLM-written rival strategies.** AI teams run on utility AI.
- **Fast-forward of a live race beyond what the game already offers.** Engineer mode uses the existing autopilot and cameras.
- **Mass changes in the spec.** The nose ballast acts through grip. Ride-height and aero-map parts, such as the floor, act through front and rear downforce.

## Known limits to check in the game

- **Mandatory stops in engineer mode.** Whether the autopilot makes the stop on its own has not been checked. Call the stop from the pit wall.
- **The simulator test** needs the circuit's data in the build. A circuit without it falls back to a generated one.
