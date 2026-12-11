# Overline: game audit (Stage 1 reconnaissance)

Date: 10 Dec 2026. Read-only inspection. Nothing in the game was changed.

## 1. Game overview

Overline is a browser racing simulator (Next.js 16, React 19, three.js 0.187, WebGL with an optional WebGPU path).
It is a renamed fork of LibreCorsa (AGPL-3.0) and a Dungeon & Games R&D project. It runs LibreCorsa's 500 Hz
vehicle physics, AI field, HUDs and replay system. Overline adds its own AI systems on top: a race engineer, ghost
clones, the Overlord, generated circuits, generated cars, and a research environment.

It is not a motorsport management sim. The Team Principal / Technical Director / loophole concept has no code yet.
It must not appear in any video as gameplay. In the investor video it can only appear as a future direction.

Sources checked: repository at `C:\Users\Administrator\Desktop\project_N_Ideas\librecorsa` (branch `main`, HEAD
`35155661`, with 8 uncommitted modified files), its README, PRODUCT.md, docs/VISION.md, docs/race-ai.md,
docs/FEATURES.md, the source tree, and a live test run of the packaged build (`overline-play.zip`) in headless Chrome.

## 2. What a player can do today (verified in code and docs)

- Title menu: Drive (quick setup), Race AI, Career, Multiplayer, Circuit, Garage, Conditions, Lap times, Settings,
  Showroom, Mods, What's new, Credits. Confirmed on screen in the test run.
- Drive on keyboard, gamepad, touch or force-feedback wheel. Autopilot on `P`, racing line on `R`.
- Race an AI field: racecraft (slipstream passes, corner ownership, one defensive move per straight, blue flags),
  contact and damage, penalties, pit stops, wet-weather tyre calls, Virtual Safety Car.
- 8 generated circuits (CC0) with procedural venues: pit building, grandstands, woods, TV cameras.
- Overline-owned cars: OR-26, OR-25 (open-wheel), Overline GT (GT3 class), with synthesised V6/V8 engine sounds.
- Race engineer radio (browser speech synthesis), with typed or spoken questions. A local model (Ollama/LM Studio)
  answers them when one is set up; otherwise the game answers common questions with its own rules.
- Ghost clone: fitted from the player's own clean laps (3 laps, autopilot laps excluded), then raced as an AI car.
- The Overlord: builds and tests a trial race aimed at the player's weakest corner type. It has mood, a nemesis,
  omens (crimson beacons, HUD sigil, voice lines).
- Instant replay up to 20 minutes, 12 camera views (chase close/normal/far/low, TV pod, TV side, helicopter, cockpit,
  shoulder, dash, nose, free camera), car focus switching, replay speed control.
- Replay clip export to MP4 (H.264 + AAC) or WebM, inside the game. Timestamps come from the frame index, so
  clips play smoothly even if the machine rendered them slowly.
- Pre-race show, podium shot, lap telemetry analysis, ghosts, flashback rewind, career, P2P multiplayer, 12 languages.
- Research environment: reset/step API, dataset recorder, `overline-tt-v1` benchmark, a trained policy.
- MCP bridge for Claude Desktop (reads races, sets up the next one, speaks on the radio; never drives).

See `feature_inventory.md` for the implemented / partial / planned split.

## 3. Available visual assets

- Logo and wordmark (OVERLINE, lime/black), brand fonts (Chakra Petch, Geist, Geist Mono, Orbitron), `docs/DESIGN.md`.
- `docs/media/`: banner.png, on-track.jpg, title-menu.jpg, race-grid-rise.jpg, loading-rise.jpg, trailer-poster.jpg,
  controller diagrams. Some show RISE Motordrome (LibreCorsa content). Check each before reuse.
- Brand and press-kit generators: `npm run brand`, `press-kit`, `car-thumbs`, `venue-heroes`, `launcher-art`.
- Cars: overline-or26, overline-or25, overline-gt, overline-f1 (C-26/C-25, CC BY 4.0 from LibreCorsa, credit needed).
- Soundtrack: LibreCorsa's public-domain soundtrack (fetched by `npm run fetch-open-content`).

## 4. Best scenarios to film

1. Overline GT field (GT3 AI, 12+ cars) on Goldlake Autodrome or Elderhill Raceway at golden hour. Use the TV side,
   helicopter and chase low views from replay. This is the strongest content Overline owns.
2. OR-26 cockpit onboard with the live steering-wheel display and 15 shift lights. This is the "machine" shot.
3. A real AI overtake under braking, filmed in replay from TV side, then again from the attacking car's onboard.
4. Rolling start or grid launch from the pre-race show, then turn 1.
5. An Overlord trial: decree screen, crimson beacons at marked corners, sigil on HUD, a darkening sky.
6. Clone race: "your clone" on the grid, then the player passing it.
7. Engineer radio exchange with captions on screen (type the question, show the answer).
8. Track generator: `npm run tracks:generate` building a circuit, then driving it. Good for investor and walkthrough.
9. Rain race with AI pit stops for intermediates. Only if it looks good on the capture machine (to test).

## 5. Visual weaknesses

- Generated circuits use procedural stand-in venues (no hand-made track mesh). They are clean but plainer than
  photoscanned tracks. Wide establishing shots will show that. Favour tight, low, fast shots, golden-hour light and
  helicopter shots that show the track's shape.
- The capture PC has an Intel UHD 620. It will not reach High/Ultra in real time. The frame-exact clip export makes
  smooth slow-rendered clips possible, but this needs testing.
- In software rendering (cloud), the game drops to Minimum graphics. The car looked low-detail and the scene flat
  (see `cloud_render_test_title_menu.png`). Not usable for final footage.
- The title-menu car default is the Overline C-26 (LibreCorsa model). For identity shots use the OR-26 or the GT.

## 6. Bugs and issues that could damage footage

- `Play-Overline.cmd` serves `play-build-3\`, which does not exist in the folder. The launcher will fail as is.
- `overline-play.zip` (9 Dec, 22:20) predates the latest commits. Footage should come from a fresh build of the
  current code.
- The working copy on `main` has 8 uncommitted modified files (drive-session, F12026CarSim, object-walls, venue,
  radio UI, settings…). I need to know whether footage should reflect them.
- A CPU-render warning dialog covers the top right of the screen in software mode. It must be dismissed in captures.
- Not yet seen on a GPU: pop-in, shadow flicker, AI wall contacts. To check during test capture.

## 7. Capture methods available

| Method | Where | Quality | Verdict |
| --- | --- | --- | --- |
| In-game replay clip export (MP4, frame-exact, 12 cameras, game audio) | Kevin's PC, built-in browser or Chrome | Best available; smooth even if slow to render | Primary |
| Headless Chrome + Playwright, software WebGL | Cloud workspace | Minimum graphics, slow | UI/menu B-roll and fallback only |
| Playwright screenshots of menus and HUD | Cloud or PC | Sharp stills | Walkthrough UI close-ups |
| Headless sim (`race:headless`, research env) | Cloud | Data, not pictures | Diagrams, investor figures |
| Track generator CLI output | Cloud | Terminal / data | Investor and walkthrough inserts |

No OBS, DaVinci Resolve, Premiere or Blender were found on the machines I can check. I could not check the
Windows desktop's installed apps without asking for screen access.

## 8. Recommended production tools

- Capture: the game's own replay clip exporter on Kevin's PC, driven by me in the built-in browser.
- Edit and grade: FFmpeg 6.1 (cloud), with scripted edit lists so every cut is repeatable. LUT-based grade.
- Motion graphics and titles: HTML/CSS + Playwright rendered to frames, using the brand fonts and palette.
- Narration: open-source local TTS (Piper or Kokoro, installed with pip, no paid service). Kevin's own voice is
  an option for the investor video.
- Music: the public-domain soundtrack, or an original score synthesised in Python (numpy/scipy are present).
- Sound design: the game's own engine and tyre audio, plus synthesised risers and impacts.

## 9. Production limitations

- No dedicated GPU anywhere. AAA-level image quality is not reachable on this hardware. The aim is the best
  honest footage this engine can give on a UHD 620, using slow, frame-exact replay renders.
- Clone and Overlord shots need real player laps (3 clean laps per circuit and car, autopilot excluded). Kevin
  should drive those. I can't drive well enough through browser tool calls at a low frame rate.
- The local AI radio needs Ollama or LM Studio running on the PC. Without it, the answers come from the game's
  rules, and the video must not show them as AI answers.
- The built-in browser can open a server Kevin starts on his PC (localhost:3100), but not one I start.
- Exported clips land in the browser's downloads. I'll need folder access to collect them.
