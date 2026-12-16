# The Paddock, immersive: living checklist

The master plan (single player for now): a garage, a team headquarters, an engineering department, a regulatory
committee and a living paddock round the race, with a fully interactive pit stop as its critical feature. Built in
stages, each verified before the next. This page is kept up to date as each item lands: what is done, how it is
checked, and what is still to come.

Legend: **done** (built and checked), **partial** (built, a known gap noted), **next** (not started).

## Stage 1: the pit stop (done)

| Item | State | Where | How it is checked |
| --- | --- | --- | --- |
| Pit lanes on generated circuits: along the main straight, off the road, at least ten boxes, the garages' wall behind them | done | `src/lib/trackgen/generate.ts` (`pitLanePlan`), `scripts/tracks/regenerate-generated.ts` | `verify-pit-lanes` (every generated circuit checked as a real one), `verify-pit-stop` §3 |
| The stop as an explicit state machine, the same for every car: racing → called → entry → lane → boxing → service → release → exit → racing; illegal moves throw | done | `src/lib/sim/pit/pit-machine.ts` | `verify-pit-stop` §1 |
| Pit crews per team (wheels, jacks, consistency, release, drill), a plan per stop (jacks, four jobs per corner, repairs, release) and its mistakes (sticky nut, cross-thread, jack slip, unsafe release: +5 s) | done | `src/lib/sim/pit/pit-crew.ts` | `verify-pit-stop` §2: a better crew is faster and makes fewer mistakes; an average clean stop is 2.2–3.0 s |
| The AI field's stops timed by their crews' plans | done | `src/lib/sim/pit/ai-pit.ts`, `ai-opponents.ts` | `verify-pit-stop` §4: every car through every state in order, standing for exactly its plan; top crews stand less than poor ones |
| The player's stop timed by the team's crew, its state on the HUD's telemetry | done | `src/lib/sim/pit/pit-stop.ts` | `verify-pit-stop` §5 |
| Engineer Radio → pit entry → box → service → release → exit for the player's car on its autopilot (engineer mode): the field drives it in the way it drives its own, the page's crew does the work | done | `ai-opponents.ts` (`setPlayerPitCall`, `playerCrewDone`), `drive-session.ts`, worker plumbing | `verify-pit-stop` §5 headless; filmed in the game (a radio call, the stop, out on mediums) |
| Crews from the Paddock: a pit-crew department per constructor (hire it up in the Factory), each team's crew in its round | done | `paddock/tech/constructors.ts` (`crewOf`), `world.ts` (`raceCrews`), `paddock-race.ts`, `useCareerDrive.ts` | `verify-paddock-tech`, `verify-paddock-race` |
| Crews drawn at the boxes, acting out the plan as it is timed (no canned animation) | partial | `src/lib/render/pit-crew-visual.ts` | filmed in the game; home-made figures, swappable for rigged ones (`PitCrewEntry` says what happens, not how it is drawn) |
| Pit cameras: the box's front camera, the gantry over the box, the crew's low side shot, the release from behind | done | `drive-session.ts` (`placePitCamera`) | filmed in the game; a driver at the wheel keeps their own camera |
| The generated circuits' pit scenery: pit wall (solid), lane lines, limit lines, every box painted, the pit building behind the boxes | done | `src/lib/render/procedural-venue.ts` (`pitLaneScenery`) | filmed in the game; `verify-object-detection` |
| A manual stop (the player driving) uses the same crew plan and machine | done | `pit-stop.ts` | `verify-pit-stop` §1 (`advanceTo` for a drive-through), in-game HUD |

### Stage 1b: realistic placeholders (done; the AAA gate not yet passed)

The engine has no human assets and no skeletal animation for people (only the cars are models), so the crew is built in
the engine, licence-clean: `src/lib/render/pit-crew-rig.ts` is a jointed figure of an adult's proportions in a two-tone
race suit (chest patch, back panel, belt, collar, knee pads), helmet with visor, gloves and boots, posed by forward
kinematics; `pit-crew-visual.ts` gives each of a crew's seventeen people a job (four gunners, four carriers off, four
on, front and rear jack, two stabilisers, the release controller) whose poses follow the crew's plan to the hundredth:
gunners kneel with the gun on the nut, raise a hand when their corner is done; carriers take the old wheel away and
bring the new one on the stop's compound; the jacks' levers go down at jack-up; the release light turns green at the
release. People walk between places. Kit: wheel guns, tyres on rims with the compound's band, jacks, the light stand.

The generated circuits' garages: an open bay per box with the team's colour, epoxy floor, light strips, tyres in
blankets, trolleys, a timing screen; pit-wall stands every third box; no barrier between boxes and garages
(`f1-trackside.ts` `openWall`, the boards in `scene-builder.ts`). Pit cameras: tracking down the lane, the box's wide
shot, the wheel, the gantry, the rear, the exit, with eased cuts. A look at one box outside the game:
`scripts/preview/pit-crew-preview.ts`.

Visual gate (§8 of the art directive), honestly: the people read as a professional crew doing coordinated work, but
as stylised mannequins (no faces, cloth, or skinning), not AAA characters; the HUD has not been redesigned; the car is
not drawn lifted on its jacks, and the old wheel is carried away while the car's own wheel stays drawn. Rigged,
licensed character models and a HUD design system are the next steps to pass it. Performance: one instanced draw per
part for every crew (≈26 draws for five crews), garages two meshes.

## Stage 2: the 3D garage and paddock (next)

- A click-stations camera hub (garage, pit wall, motorhome, paddock walkway) and a free walk between them.
- Home-made figures for the people (engineers, mechanics, the regulatory specialist, rivals' principals), their lines
  from the Paddock's own state; swappable, and drivable by a local AI or Overline Cloud when one is set up, working
  without either.

## Stage 3: HQ, engineering and the regulatory committee (next)

- The Factory's commissioning, simulator tests and staff in the engineering department's room.
- The stewards' hearings and the technical directives in the regulatory committee's room.

## Stage 4: careers and the market (next)

- Separate Team Principal and Regulatory Specialist careers.
- Appeals against the stewards' verdicts.
- A driver market.

## Acceptance tests

1. **Pit-stop test**: `npx tsx scripts/verify/verify-pit-stop.ts` (20 checks) and the filmed stop. Passing.
2. **Paddock test**: the 3D paddock's stations reachable by click and on foot, every station showing the live state. Stage 2.
3. **Continuity test**: a decision in one place (a part fitted, a crew hired, a protest lodged) seen everywhere it
   matters (the car, the stop, the hearing, the paddock's talk). Partly passing: a crew hired in the Factory times the
   next round's stops; the rest with stages 2-4.

## The garage (Paddock)

The Paddock opens on the team's own 3D garage (`src/lib/render/garage-scene.ts`, `src/components/paddock/GarageView.tsx`):
the car on stands with a wheel off and a mechanic under the nose, the pit crew at work, the technical director, the
strategist at the monitors and the regulations lead at the desk. The big screen shows the live championship, the
monitors the budget and the parts fitted. Stations (Overview, The car, Engineering, Strategy, Regulations, Tyre bay)
fly the camera there; Walk turns on WASD with drag-to-look, kept inside the room. Clicking a person opens their page.
The floor reflects (blurred, Fresnel-weighted `Reflector`), lit by area lights with GTAO and a little bloom.

People (`scripts/crew-models/build_crew.py`, MakeHuman CC0) now carry cloth modelled on the body (suits and shirts
standing off the skin, with folds and joint creases), a modelled hair shell (with a bun on the women) and painted skin
detail: pores, mottling, eye sockets, lips, nostrils and stubble, carried in the mask's alpha so teams still recolour
the kit. The pit HUD's servicing panel shows each corner's wheel job and the jacks as the crew works, and names a
fumbled job where it happened.

## One team, Paddock to pit lane

The Paddock and the race share the team. The crew's numbers come from `crewOf` alone: the Paddock's Pit crew card, a
practice stop in the 3D garage (the race's own `planService` and `pit-crew-visual`, on the race car) and every race
stop use them. Practice drills the crew (`practiceStop` in tech/world.ts: up to three a round, fading 40 % a round),
which the race feels as fewer fumbles and a tighter spread. The race logs each of the player's stops
(`paddock/pit-log.ts`) for the garage's monitor and the crew card. In a generated circuit's pit lane the player's bay is
the Paddock's own garage (`render/race-garage.ts`, the venue's bay taken out with `hideGarageBay`), its big screen on
the live order, the strategist and technical director at the monitors; the crew wears the team's colours. See
`docs/quality-audit.md` for the audit, scorecard and roadmap.
