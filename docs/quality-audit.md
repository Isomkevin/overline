# Overline: product-wide quality audit, scorecard and roadmap

Status: first audit, 16 December 2026, on branch `paddock-pitstop`. This is a living document: the scorecard is
updated when a system changes, with the evidence that moved its score.

The benchmark is the commercial quality of a current licensed F1 game. We use it as a yardstick only; we copy no
assets, designs, branding or code. Scores are internal judgements, not claims of equivalence.

## 1. How the audit was done

- The code: 1,318 TypeScript files (about 413,000 lines) under `src/`, the docs under `docs/`, the asset pipeline
  under `scripts/` and `public/`.
- The running game: a Next.js dev build driven headless (Chrome with SwiftShader, so frame rates are not
  representative), filmed through a career-style AI race on a generated circuit, with a pit stop, and through the
  Paddock page with its 3D garage, a practice stop and every garage station.
- The regression checks in `scripts/verify/` (pit stop, pit lanes, pit entry cue, object detection) and `tsc`.

Limits of this audit: no target-hardware frame-rate measurement yet (the container has no GPU), no audio listening
pass, no multiplayer session. Those are open items in section 7.

## 2. Inventory

| # | Category | What it covers |
|---|---|---|
| 1 | Exists | Driving sim (500 Hz, 6-DOF, Pacejka-style tyres, wishbone suspension, aero, weather, evolving track); 14 cars; 24 ported or built circuits plus 2 hill climbs; generated circuits (`trackgen/`) with pit lanes; AI field (MPC planner, racecraft, learning); race rules, pit stops, crews; career ladders; time trials; multiplayer over WebRTC; 15 HUD layouts; broadcast cameras; replays and clips; VR; the Paddock (staff memos, technical world, regulations, hearings, 3D garage) |
| 2 | Works correctly | Physics and handling; AI racing on ported circuits; timing, sectors, limits; pit lane entry, limiter, box, service, release (20 automated checks); crew attributes from the Paddock into the race; car development specs into the physics; career rounds back into the Paddock's world |
| 3 | Visual, functionally incomplete | 3D garage stations for Engineering, Strategy, Regulations open memos but have no hands-on interactions of their own; the car in the garage cannot be worked on; garage screens are static between Paddock events |
| 4 | Functional, visually primitive | Generated circuits' pit buildings (flat-coloured boxes) apart from the player's bay; trackside around generated circuits; the people's faces and hair (painted mask, solid hair shell); pit crew motion (pose-to-pose, no motion capture); podium and results screens |
| 5 | Disconnected from the main simulation | Two budgets (the Paddock ledger and the technical world's), reconciled on each decision rather than one source; the strategist's plan is text read out in the briefing, not a strategy the race executes; tyre allocation is not carried from Paddock to race |
| 6 | Placeholder assets | Crew equipment (guns, jacks, stands) as simple meshes; garage tool trolleys and racks; staff animation loops; crowd figures |
| 7 | Procedural, needs improvement | Generated circuit layouts (validated geometrically, not yet scored for racing flow); their scenery, grandstands and paddock buildings; their visual identity (they share one look) |
| 8 | Performance or architecture concerns | `drive-session.ts` is over 10,000 lines (one closure holding most of the race loop); the 3D garage runs its own renderer and composer beside the page; skinned crews (17 per stop, up to 5 stops) need a measured cost on mid-range hardware |
| 9 | Missing against the intended product | Front-wing changes at a stop; engineer radio voice; race introductions and grid walk; podium ceremony in 3D; team HQ, R&D and inspection areas as places; driver entry and exit; incident replays with broadcast graphics |
| 10 | Must be protected | Vehicle physics and input chain; AI navigation and pit logic; timing and results; multiplayer protocol; HUD layouts and their editor; career saves and the Paddock's saves; the `openui-pit-wall` branch (used for Burn the Chat) |

## 3. Scorecard

1 to 2 placeholder, 3 to 4 basic prototype, 5 to 6 functional but visibly unfinished, 7 good with known faults,
8 strong production quality, 9 commercially competitive, 10 exceptional. "n/a" where a dimension does not apply.

| System | Visual | Animation | Environment | Gameplay | Simulation | AI | UX | Integration | Performance | Polish |
|---|---|---|---|---|---|---|---|---|---|---|
| Vehicle physics and handling | n/a | 6 | n/a | 8 | 8 | n/a | 7 | 8 | 7 | 7 |
| Cars (models, materials) | 6 | 5 | n/a | n/a | n/a | n/a | n/a | 7 | 7 | 6 |
| Ported circuits | 6 | n/a | 6 | 7 | 8 | 7 | n/a | 8 | 6 | 6 |
| Generated circuits | 4 | n/a | 3 | 6 | 7 | 6 | n/a | 7 | 7 | 4 |
| Racing AI | n/a | 6 | n/a | 7 | 7 | 6 | n/a | 7 | 6 | 6 |
| Pit stop (race) | 5 | 4 | 4 | 7 | 7 | 7 | 6 | 7 | 5 | 5 |
| Pit crew and people | 4 | 4 | n/a | 6 | 7 | n/a | n/a | 7 | 5 | 4 |
| Paddock garage (3D) | 6 | 4 | 6 | 5 | 6 | n/a | 6 | 6 | 5 | 5 |
| Paddock management | 5 | n/a | n/a | 6 | 6 | 6 | 5 | 6 | 7 | 5 |
| HUD and race UI | 6 | 5 | n/a | 7 | 7 | n/a | 6 | 7 | 7 | 6 |
| Broadcast and cameras | 5 | 5 | n/a | 6 | n/a | n/a | 6 | 6 | 7 | 5 |
| Audio | not audited | | | | | | | | | |

Evidence, briefly:
- Physics 8: the documented model (`docs/FEATURES.md`, `docs/physics/`) and the existing handling checks.
- Generated circuits environment 3: open fields and repeated grandstands; flat-box pit buildings (filmed on
  Elderhill Raceway).
- Pit stop animation 4: crews move pose to pose and the jacks and guns are simple shapes. Gameplay 7: the stop is
  simulated (crew plan, errors, release) and the car drives the lane.
- People 4: anatomy and proportions are right (MakeHuman), but faces are painted and hair is a solid shell. Crew
  legs clip the nose at the front jack.
- Paddock garage gameplay 5: since this audit, the crew can be drilled and hired there and it changes the race (see
  section 6). The other stations still only open memos.
- Generated-circuit polish 4: correct, but anonymous.

Nothing passes the release gate yet. The gate needs 8 or more in every applicable dimension.

## 4. The five most important gaps

1. **People and their animation.** Pit crews, mechanics and staff carry the whole sense of a living team, and they
   are the furthest from the benchmark: no facial detail worth the name, no motion capture, contact faked. Every
   scene with people inherits this.
2. **Generated circuits as places.** Layouts are validated for geometry and driving, not scored for flow, and every
   generated venue looks the same: open ground, the same grandstands, box-shaped pit buildings.
3. **One source of truth between management and racing.** Two budgets reconciled after the fact; strategy as text;
   tyres not allocated. The Paddock decides things the race does not yet execute.
4. **Pit-stop presentation.** The simulation is sound, but equipment, crew choreography, camera direction and
   sound are prototype grade, and there is no front-wing change.
5. **Architecture of the race loop.** `drive-session.ts` makes every change risky. New presentation systems should
   go in modules with narrow inputs, as `race-garage.ts` and `pit-crew-visual.ts` do.

## 5. Production standards

Characters:
- Real-world proportions.
- Rigged with the 163-bone MakeHuman skeleton.
- At most 10k triangles a body, plus a helmet or hair.
- Team kit recoloured from one mask.
- No visible clipping in any camera the game cuts to.
- Hands in contact with the tool they hold.
- Every loop at least 2 poses and 3 s long, phase-shifted per person.

Environments:
- Every surface has a material with roughness set.
- Every room has a key light and a fill light, or emissive panels where it must cost nothing (race scene).
- No room is empty of the props its job needs.
- Each shot the game cuts to is composed and checked in a screenshot.

Rendering:
- Physically based materials, ACES tone mapping and soft shadows.
- Screen-space ambient occlusion where the scene stands still (garage); none in the race beyond the existing
  pipeline.
- Each added system declares its cost and is gated by distance or visibility.

UI:
- One type scale and the `lc-` palette tokens.
- Team colour carries identity, and semantic colours carry state (gain, loss, info).
- Every panel works by keyboard and controller.
- Numbers use the data face.

Simulation:
- Presentation reads state; it never owns it.
- A stop, a crew, a part, a budget each have one authoritative home.

## 6. The first vertical slice: team, garage, crew, pit stop

The garage, the vehicle, the crew and the complete pit-stop operation. They must be one team across the Paddock and
the race.

Built so far in this slice:
- **One crew.** The crew's attributes come from one function (`crewOf`), used by the Paddock's card, the practice
  stop and the race.
- **Practice stops.** A practice stop in the Paddock garage runs the race's own crew visual (`pit-crew-visual.ts`)
  on the race car, from the race's own planner (`planService`).
- **Drill.** Practice drills the crew: up to 3 a round, each adding drill, which fades by 40% a round. Drill raises
  "drilled" and consistency, so fewer fumbles and less spread in the race.
- **Hiring.** A better crew can be hired from the same card.
- **Stops come back.** The race logs every stop the player's crew makes (`paddock/pit-log.ts`). The Paddock's crew
  card and the garage monitor show them.
- **One garage.** In the race, the player's bay in a generated circuit's pit lane is the Paddock's own team garage
  (`race-garage.ts`): the same room, colours and wordmark, and the strategist and technical director at the monitors.
  Its big screen shows the live race order where the Paddock shows the championship.
- **Team colours.** The player's crew wears the Paddock team's colours in the race (it was a fixed colour before).
- **Crew strip.** The pit HUD shows each corner's job and the jacks, and names a fumbled job where it happened.

Acceptance criteria for the slice (all must hold to pass):

| Criterion | Measure | Now |
|---|---|---|
| One crew everywhere | Same attributes in card, practice and race; a hire or drill changes race stop times | Met (`crewOf` is the only source) |
| Practice is the race | Practice uses `planService` and `pit-crew-visual` unchanged | Met |
| Stops come back | Every race stop appears in the Paddock within one visit | Met for career rounds (needs a career run check) |
| One garage | Player's bay in the race is the team garage, same colour and name, on every generated circuit | Met on generated circuits; ported circuits keep their own pit buildings |
| No teleport, authoritative state | Car drives the lane; tyres, time and position update through the sim | Met (existing 20 pit-stop checks) |
| Crew visual quality | No visible clipping in any pit camera; tools in hands; 8/10 animation | Not met (clipping at the front jack; pose-to-pose motion) |
| Garage visual quality | 8/10 visual and environment in the Paddock and race views | Not met (7 and 5) |
| Front wing change | Damage to the nose can be fixed at a stop with a nose crew | Not built |
| Broadcast | Every cut composed, no camera inside geometry | Partly met (lane camera moved inside the pit wall line this pass) |
| Performance | Race frame time with the garage and 5 stops under 1 ms extra on the target GPU | Not measured |

## 7. Roadmap

Each phase ends only when its exit criteria hold.

1. **Audit and benchmark** (this document). Exit: the scorecard, the gaps, the standards and the slice are agreed.
2. **Visual production foundation.**
   - Work: art direction sheet; character pipeline v2 (better faces, strand-card hair, gloves, equipment props); a
     motion set for the crew captured or keyed properly; the UI design system written down (`docs/DESIGN.md`
     extended).
   - Exit: one person and one prop at 8/10 in a close-up review.
3. **Vertical slice** (section 6).
   - Work: fix the crew clipping; real guns, jacks and stands; front-wing change; nose-crew choreography; pit sound
     (guns, jacks, release); measured performance.
   - Exit: every criterion in the table met.
4. **Circuits and racing world.**
   - Work: a flow score for generated layouts (corner variety, braking zones, overtaking places) with rejection;
     venue themes (desert, coast, city, forest) with their own buildings, grandstands, signage and terrain; pit
     buildings from the team-garage kit for every team.
   - Exit: 8 generated circuits each pass all six validation stages and a visual review.
5. **Paddock and management.**
   - Work: one budget; the strategist's plan executed by the race (stints, compounds, stop laps); tyre allocation;
     garage stations with hands-on work (set-up on the car, parts fitted where you see them); team HQ and R&D as
     rooms.
   - Exit: every Paddock decision has a measured race effect and is visible in 3D.
6. **Race experience and presentation.**
   - Work: engineer radio voice; race intro, grid and podium sequences; incident replays with graphics; AI defending
     and overtaking reviews.
7. **Whole-game integration.** Exit: one career weekend from Paddock to podium and back with no state lost.
8. **Performance and release readiness.** Exit: target frame rates on target hardware, no critical defects, every
   gate passed.

## 8. Known limitations recorded this pass

- The race garage is placed only where the venue built bays (generated circuits). Ported circuits keep their own
  modelled pit buildings.
- The race garage has no car on its stands during the race (the car is out), and no mechanics inside (they are at
  the box).
- A practice stop runs a four-tyre stop only (no repair, no front wing).
- Drill and practice live in the technical world's save. The demo Paddock has a demo crew.
- The pit-stop log is per browser, like the rest of the Paddock's save.


## 9. Progress, second pass (16 December 2026)

Each of the five gaps, what changed, the evidence, and what is still open.

### Gap 3, one source of truth between management and racing: mostly closed

- **One budget.** The Paddock's ledger is the only account. Every save of the technical world books its earnings and
  costs into the ledger at once (`tech/store.ts`, `bookInLedger`), and every load reads the budget back from it.
  Checked in `verify-paddock-link.ts`.
- **The race runs the plan.** The strategist's plan is stints the race runs (`paddock/race-plan.ts`,
  `paddock/paddock-race-link.ts`): the engineer warns a lap before each planned stop and calls it on the lap, with the
  planned tyres.
- **Team decisions at the pit wall**, each kept in the Paddock as it is taken (`paddock/pit-wall-link.ts`):
  - move the next stop, or change its tyres;
  - order a new front wing, paid from the budget;
  - stand down a grey-area play.
  - The team's pit-wall panel shows the plan, budget, crew, plays and nose damage, and comes up by itself when the
    nose is damaged.
- **Still open:** tyre sets are not allocated per weekend.

### Gap 4, pit-stop presentation: improved, not at the bar

- **Front-wing change.** A real step in the crew's plan, with a nose crew of two and the new wing carried in. The stop
  takes longer, and the front jack stays up until the wing is on.
- **Sounds.** Guns, jacks, the nose and the release, timed from the crew's plan, in the race and in the garage practice
  (`audio/pit-stop-sounds.ts`).
- **Cameras.** The lane camera keeps inside the pit-wall line, and the turn-in shot looks into the team's own garage.
- **Clearance.** `verify-pit-crew-clearance.ts` checks every person's knees, feet, hips, shoulders and head against the
  car's shape through whole stops:
  - before this pass: 152 to 734 joint-frames inside the car (stabilisers' knees in the sidepods, a nose-crew foot in
    the wing);
  - now: 0 in all three cases. People crossing in front of the car walk round the nose.
- **Still open:** pose-to-pose motion, simple equipment shapes, no guns' air lines.

### Gap 1, people and animation: partly closed

- Clipping is fixed and checked (above), and the nose crew is added.
- **Still open:** no motion capture, painted faces, solid hair.

### Gap 2, generated circuits as places: partly closed

- **Racing-flow score** (`trackgen/flow.ts`), made of overtaking zones, corner variety, rhythm, straights, speed
  spread and elevation.
  - New circuits must score 75 or more, or the layout is drawn again. The gate is part of the spec, so the circuits made
    before it rebuild exactly (verify-generated: 8/8).
  - The listed circuits score 63 to 93.
  - Of 24 new specs, the gated ones average 93 and the lowest scores 77 (`verify-circuit-flow.ts`).
- **Five landscapes** (temperate, savanna, arid, coastal, highland), each with its own ground palette, roofs, concrete,
  seats and woods. Each circuit's landscape is set from its id (`trackgen/identity.ts`).
- **Still open:**
  - The buildings share one design.
  - No circuit-specific signage or landmarks.
  - The landscapes show more from the air than from the cockpit.

### Gap 5, the race loop's architecture: started

- `drive-session.ts` is down from 10,767 to 10,620 lines. The pit cameras (`render/pit-camera.ts`) and the Paddock link
  (`paddock/paddock-race-link.ts`) are now modules with narrow inputs, and the link has its own checks.
- New systems this pass went in as modules from the start: commentary (`lib/commentary/`), pit sounds, the race garage.
- **Still open:** the bulk of the file.

### New: race commentary

The two-person booth is described in [commentary.md](commentary.md). It follows the race from its status, works fully
without AI, offline and off, and holds for the engineer's radio.

- **`verify-commentary.ts` passes all 30 checks:**
  - the right drivers in the pass for the lead;
  - no invented numbers or drivers reach the air;
  - silent under the engineer, then back to the line in other words;
  - offline, the library carries the whole race;
  - about 0.01 ms a frame.
- **In the running game:** the intro, the analyst, lights out and a yellow flag, with one interruption and one resume.

### Scorecard changes

| System | Changed scores | Why |
|---|---|---|
| Pit stop (race) | Visual 5→6, animation 4→5, gameplay 7→8, integration 7→8 | Nose change, sounds, clearance, plan and decisions from the Paddock |
| Pit crew and people | Animation 4→6→7→8, visual 5→7→8 (gloves and boots; faces) | No clipping, measured; a spring under every pose (weight, overshoot, settle); breathing, weight shifts and a stance of its own for each; they watch the car in and out; the gun's rattle, the jack man's heave, the tyre men taking the weight; the gun in the gunner's hand |
| Pit equipment (new row) | Visual 4→6 | A modern wheel gun (grip, D-handle, collar, hex socket), its hose hanging from an air gantry over the box out to the garage front |
| Team kits and creator skin packs (new) | Gameplay 6, UX 7, integration 8, modding 8 | Six original kits, packages' kits (`kits` in mod.json), the player's own made in the Paddock, exported as a package or published for review; crew and garage, Paddock and race |
| Generated circuits | Environment 3→8, gameplay 6→7, polish 4→6 | Flow gate, landscapes; each biome's own flora (conifer forests on the highlands, mixed woods, palms by the water, boulders and scrub in the arid lands), near and far models per tile, a drawing budget, the far woods in the land's colour, snow on high ridges, nothing under the venue's buildings; villages (a church, houses along a paved and a dirt street) and farmsteads (house, barn, silo, a track out) in each biome's style, the trees clear of them; the same for a real circuit drawn without its model; towns and cities (shops, flats, glass towers, warehouses, a filling station, street grids); cars on every street and road, people on a town's pavements, street lamps, windows lit room by room at night |
| Paddock management | Gameplay 6→7, integration 6→8 | One budget, plan executed, pit-wall decisions |
| Broadcast and cameras | Polish 5→6 | Commentary, pit shots |
| Race commentary (new) | Gameplay 7, simulation 8, UX 7, integration 8, performance 8, polish 6→7, audio 5→7 (8 with a GPU or the cloud) | Kokoro voices on the player's computer, a speech server or the cloud; no repeated words; swaps called as swaps |

Nothing passes the release gate yet (8 in every dimension). Third pass, 16 December: the commentary picks its voice by
what the computer can do (Automatic: Kokoro, else Overline Cloud, else the best browser voice) and starts lines a
sentence at a time; the crew wear gloves and boots; each generated circuit's land grows its biome's own flora. The
weakest dimensions now: the people's faces and motion up close (6), the generated circuits' environments (7: no
roads joining the villages to the circuit, no crowds outside the venue), and the
browser-voice fallback on a computer with neither a GPU nor a cloud connection.

Fourth pass, 17 December: the people's heads turn on their necks, the eyes leading and the shoulders following a
little (they watch the car in and out; a waiting crew member glances aside and back; garage staff turn to look at you
as you walk up); the walk is a walk (the stride lengthens with speed, the knee bends through the swing and straightens
under the weight, the arms swing against the legs, the shoulders counter the hips, the body rises over each step) and
breaks into a run past 3 m/s. Pit crew and people: animation 6→7. Their faces up close stay at visual 7 (a painted
mask, not a sculpted, rigged face). The booth keeps every line it makes on the player's computer (the browser's Cache
Storage, 600 lines, oldest out): a line said before plays at once, and when the neural voice rests on a slow computer
its cached lines still play in it; only lines new to that computer fall back to the browser's voice.

Fifth pass, 17 December: faces up close and the garage after real ones.
- Faces: the eyes have a white, an iris and a pupil; they look at you when you come near and in front of them, and
  move in the small quick jumps eyes make; eyelids rest over the top of the iris, follow the eyes' pitch and blink
  every few seconds (sometimes twice); the jaw moves when a person talks to you (the one you went to see), the brows
  lift on a greeting. Hair and brows are drawn in the person's own hair colour (a team's colour reached them through
  a lossy texture before: a green hairline), the crop has strands, a lash line darkens each lid, skin has its own
  smoother surface with a little warmth in shadow, and engineers and mechanics wear radio headsets with a boom mic.
  The models' textures are now lossless. Checked by `verify-people-faces` and close-up stills.
- The garage (docs/garage-reference.md): the overhead gantry with light bars, coiled air lines, power panels, the
  extraction duct, the driver's monitor and the umbilical into the car; cooling fans at the sidepods; the opening
  in the back partition to the spares; the headset rack; partner boards; the tyres' compound stripes; brighter fill.
- Scores: pit crew and people visual 7→8, animation 7→8 (the face's life); Paddock garage visual 7→8.
- What still keeps faces short of a film's: a game-resolution mesh (about 9,000 triangles) with no mouth shapes for
  speech (the jaw opens, the lips do not form words) and no wrinkles that move.

Sixth pass, 17 December: the back of the garage (engine room, data room, kitchen, spares, a hall with storage bins)
through the opening in the back wall, walkable and a station of its own; the guests' viewing area under the big screen,
a station of its own; the floor's glare tamed (a little rougher, the key light softer), the gantry's bars softer.

Seventh pass, 17 December: the kit in use (guns on the air lines in the mechanics' hands, the TD's tablet on the
umbilical, the fuel rig and its technician, blankets on the car, the umbilical's link light); the composite workshop
and the oil-analysis lab, each with its technician; every screen live (`garage-screens.ts`: a drawer per kind of work)
and open full size on a click, view only; the engineering wall as a video wall; the Paddock's interface opened over
the live garage from its engineers ("Open the Paddock", or a click on a person), the garage at work faintly behind it.

Backlog noted: commentary and the engineer are English only. Other languages need their own line library, voices and
name pronunciation, not a translation.
