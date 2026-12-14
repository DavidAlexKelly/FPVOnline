# FPVOnline: plan

A browser FPV simulator in the spirit of Liftoff, built entirely on [fpvjs](https://github.com/DavidAlexKelly/fpvjs) (`@fpvdronejs/core`). Free flight, racing, training and flying over the real world, with nothing to install: open a link, plug in a radio, fly.

The plan has two parts:

- **Part A: fpvjs additions.** What the package needs first. Each item is a general building block that any app could use, not an FPVOnline feature.
- **Part B: the app.** Built in phases, each one shippable.

The app also tests the library's API. Whenever FPVOnline needs a workaround, the fix goes into fpvjs as a building block, not into the app.

---

## Ground rules

- **The app uses only the public package.** No copies of fpvjs internals and no forks of its physics. If something feels wrong in the air, it's fixed in fpvjs, so every user gets the fix.
- **The library decides nothing about the game.** Menus, maps, scoring, progression and art direction live here. Anything reusable (a scoring primitive, a camera rig) goes to fpvjs.
- **The web first.** It has to load fast on a mid-range laptop over normal broadband and run at 60 fps. It's playable with a radio, a gamepad or a keyboard, and works on touch as a fallback.
- **No accounts to play.** A local profile; a display name only to post to leaderboards.
- **Free to run.** Static hosting plus a small serverless backend, sized to stay inside free tiers until it's popular.

---

## Part A: fpvjs additions

Five additions, released together as fpvjs **1.1** before app phase 2 needs them.

### A1. Verifiable runs

Leaderboards need to know a lap time is real. fpvjs is deterministic, so a server can replay the recorded inputs and get the same time, and anything else is rejected.

- Replays record everything that affects the flight: the tune (`BetaflightTune`), the effects settings, the failsafe config, and a **physics version** (`PHYSICS_VERSION`). The version changes whenever the flight model changes, so old runs are never compared with new physics.
- **`verifyRun(replay, { course, world })`** re-simulates headless and returns the race result (lap times, gates, penalties) with a pass/fail per claim. It runs in Node, workers and edge runtimes (no DOM).
- **`replayHash(replay)`**: a stable hash for deduplicating submissions.
- **Acceptance:** a recorded run verifies bit-for-bit in Node and in the browser; tampering with one input frame or one header field fails verification; verifying 2 minutes of flight takes under 1 s.

### A2. Challenges (scored objectives)

The building blocks for training drills and game modes.

- **`createChallenge(drone, objectives)`**: progress events, a score and pass/fail.
- **Objectives, combinable:**
  - `stayInside(volume, seconds)`: hover in a box;
  - `reach(point, radius)`;
  - `passGates(gates)`;
  - `land(pad, maxSpeed)`;
  - `holdAltitude(band, seconds)`;
  - `maxTilt(degrees)`;
  - `noCrash()`;
  - `within(seconds)`;
  - `smoothness()`: stick and gyro jerk, from the analysis module.
- Built on trigger colliders and contact events, so challenge volumes are ordinary colliders.
- **Acceptance:** each objective has tests with scripted inputs; the scores are deterministic.

### A3. Bot skill

Autopilot bots that race like people of different skill, not perfect lines.

- An autopilot `skill` option (0–1): speed scaling, reaction delay, line wander, a late or early turn-in, an occasional clipped gate or crash (seeded).
- **`createBotPack(course, count, { skill: [min, max], seed })`**: a field of bots with staggered starts.
- **Acceptance:** lap-time spread grows as skill drops; the same seed gives the same race.

### A4. Camera rigs

Replays and spectating need more than FPV, chase and line-of-sight.

- Camera poses as plain functions over state:
  - `orbitCamera`;
  - `followCamera` (with lag and damping);
  - `trackside(points)`: picks the nearest viewpoint, like TV coverage;
  - `cinematic(path)`: a camera path with keyframes.
- They return `CameraPose`, like `drone.camera()`, so every adapter can use them.

### A5. Portable setups and colliders

- **`encodeSetup` / `decodeSetup`**: model or parts, rates, tune, camera angle and FOV, and calibration as one short string. "Share my quad" links.
- **`serializeColliders` / `deserializeColliders`**: send a collider world to a worker, or ship it precomputed with a map so maps load without rebuilding.
- **Worker support** for colliders, wind and assist, so the app can run physics off the main thread.

---

## Status (December 2026)

Everything in parts A and B is built, except actually deploying to Cloudflare (it needs your account; see the README).

- **fpvjs 1.1** (A1–A5): verifiable runs (`verifyRun`, `replayHash`, `PHYSICS_VERSION`, replay format v2), `@fpvdronejs/core/challenge`, bot `skill` and `createBotPack`, `@fpvdronejs/core/camera`, `@fpvdronejs/core/setup`, collider serialisation and worker `init`/`commands`. Released as a changeset; publish it to switch this app from `link:../fpvjs` to `^1.1.0`.
- **Maps** are built from code as clean low-poly scenes (no Blender step yet): The Field and The Yard, defined as data in `src/maps`, so the server rebuilds exactly the same physics world. The glTF naming convention stays the plan for hand-modelled maps later.
- **Verified end to end:** a race flown in the browser (variable frame rate, gusts, wind shelter, wind particles sampling the same field) was submitted to the Worker running locally in the real Workers runtime, re-flown in 1.1 s and accepted; tampered runs, false times and modified quads are rejected in tests.
- **Not done yet / later:** deployment, a Quest goggles test pass on real hardware, testing with a real radio, the out-of-scope list below.

## Part B: the app

### Stack

| Piece             | Choice                                                                                          | Why                                                                                                   |
| ----------------- | ----------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Build             | Vite + TypeScript                                                                               | Same as fpvjs; fast dev loop                                                                          |
| 3D                | Three.js (plain, not React Three Fiber)                                                         | fpvjs's most complete adapter (lens, video link, goggles, colliders); full control of the render loop |
| UI                | React for menus and overlays, on top of the canvas                                              | Menus, settings and leaderboards are normal UI work                                                   |
| Maps (real world) | MapLibre GL + fpvjs MapLibre adapter                                                            | Already proven in fpvjs                                                                               |
| Real-world data   | Protomaps basemap (PMTiles with buildings), Terrarium elevation tiles, Open-Meteo for live wind | Open data; PMTiles can be self-hosted cheaply                                                         |
| Hosting           | Cloudflare Pages (app), R2 (map files, PMTiles), Workers + D1 (leaderboards)                    | Free tiers are generous, and the fpvjs verifier runs in a Worker                                      |
| Tests             | Vitest, Playwright for end-to-end smoke tests                                                   |                                                                                                       |

### Map format

Hand-built maps are glTF scenes made in Blender from CC0 kits (Kenney, Quaternius, Poly Haven), loaded with naming conventions so no editor is needed yet:

- `COL_*` meshes become colliders (`threeColliders`); `TRIG_*` become trigger volumes; `SOFT_*` become soft colliders (bushes, nets).
- `SPAWN_*` empties are spawn points; `GATE_*` empties become race gates (their scale gives the gate size).
- `map.json` holds the name, preview, sun and fog, wind preset, courses (fpvjs course JSON), spawn list and challenges.
- Precomputed colliders (A5) are shipped next to the `.glb`.

### Phase 0: shell (about 1 week)

- Repo setup: Vite, TypeScript, ESLint and Prettier, Vitest, CI (typecheck, lint, test, build), Cloudflare Pages preview per pull request.
- App shell:
  - main menu (Free flight, Race, Training, World);
  - pause menu;
  - settings: radio setup with fpvjs profiles and calibration, rates, camera angle and FOV, OSD, sound, video link look, keyboard/gamepad/touch;
  - local profile in `localStorage`.
- Drone select: the eight classes, parts builder, Betaflight dump import, and "share my quad" links once A5 lands.
- Loading screen and asset loader.
- **Done when** you can open the site, set up a radio, pick a drone and fly on a blank field at 60 fps.

### Phase 1: free flight and maps (2–3 weeks)

- **Two hand-built maps:**
  - **The Field:** an open park, a few trees, a practice course (light and quick to load);
  - **The Yard:** an industrial "bando" with structures to dive and gaps to thread, showing off colliders and wind shelter.
- **World mode:** search a place or click a map, spawn there, fly over real terrain with solid buildings and live wind. Esc returns to the map.
- Per-map wind presets plus a live-weather toggle. Day settings (sun angle) only; no weather visuals yet.
- Crash, turtle and reset flows; prop damage on the OSD.
- **Done when** all three environments fly smoothly, crashes feel right and reset is instant.

### Phase 2: racing (2 weeks; needs A1)

- Time trials on each map's courses: countdown, gates, splits, penalties, results screen.
- Local best-lap ghost, plus a downloadable `.ghost` file and "race my ghost" links.
- Run recording on every attempt (A1 replays), for verification later.
- **Done when** a full race loop (select course → fly → results → retry) feels fast and fair.

### Phase 3: training (2 weeks; needs A2)

- **Flight school ladder**, each stage a set of challenges:
  1. Velocity mode: fly to markers.
  2. Altitude hold: hover box, land on pad.
  3. Angle mode: slalom, gates.
  4. Acro: hover, orbit, split-S, power loop.
- Stars per challenge, unlocks, a "next step" suggestion, and a smoothness score.
- **Done when** a newcomer can go from never having flown to finishing an acro gate run without reading anything.

### Phase 4: online (2 weeks; needs A1)

- **Leaderboards:** per course and per drone class; global, weekly and friends-by-link.
- **Server-side verification:** a Worker re-simulates the run with `verifyRun` before accepting the time, and records the physics version; on a physics change, old boards are archived.
- Shareable runs: a link opens the run and its ghost.
- Light anti-abuse: rate limits, a display-name filter, a size cap on runs.
- **Done when** a submitted run with any tampering is rejected, and real runs show up within seconds.

### Phase 5: bots and replays (2 weeks; needs A3, A4)

- **Race against bots** of chosen skill, using drone-to-drone contact.
- **Replay viewer:** scrub through, change cameras (FPV, chase, orbit, trackside, cinematic), export a video-friendly view and a blackbox log.
- **"Tune lab lite":** compare your Betaflight tune with the stock one on the step-response panel.
- **Done when** a replay of any run plays back exactly and looks good enough to share.

### Phase 6: polish (2–3 weeks)

- **Performance:** physics in a worker (A5), level-of-detail, texture budgets; profile on a mid-range laptop and a 2020-era integrated GPU.
- **Goggles mode,** with a Quest test pass.
- Mobile and touch: a playable fallback, not the focus.
- **Audio pass:** motor sound, wind, crashes, UI.
- **Onboarding:** first-run flow ("plug in your radio" → calibrate → flight school stage 1).
- Accessibility: remappable keys, colour-blind-safe UI, subtitles for audio cues.
- Analytics without personal data: page loads, mode usage and drop-off points, to see where people stop.

### Later, deliberately out of scope for now

- **A track editor** (in-app gate placement saved as course JSON).
- **Live multiplayer races** on the fpvjs net module (lockstep for races, snapshots for spectating).
- **More maps,** community maps (the map format is already file-based), seasonal events.
- **Native builds,** or a Steam release, if the web version earns it.
- Accounts, cosmetics, monetisation.

---

## Order and timing

| When        | fpvjs                         | FPVOnline                     |
| ----------- | ----------------------------- | ----------------------------- |
| Weeks 1–2   | A1 verifiable runs, A5 setups | Phase 0 shell                 |
| Weeks 3–5   | A2 challenges                 | Phase 1 maps and world mode   |
| Weeks 6–7   | A3 bot skill, A4 camera rigs  | Phase 2 racing                |
| Weeks 8–9   | 1.1 release                   | Phase 3 training              |
| Weeks 10–11 | Fixes from app feedback       | Phase 4 online                |
| Weeks 12–13 |                               | Phase 5 bots and replays      |
| Weeks 14–16 |                               | Phase 6 polish, public launch |

The week counts are elapsed time at a steady pace, not effort estimates. Map art is the part most likely to run long.

## Risks

- **Map art takes longer than code.** Keep maps stylised and small, start from CC0 kits, and treat the real-world mode as the showpiece environment.
- **Performance on weak GPUs.** Budget draw calls and textures per map from day one; physics goes into a worker in phase 6 (or earlier if needed).
- **Leaderboard cheating.** Server-side re-simulation covers it, as long as the physics version is pinned. Input bots (a script driving the gamepad) can't be fully prevented; flag inhuman stick traces later if it matters.
- **Third-party data terms.** OpenStreetMap attribution is required. Open-Meteo is free for non-commercial use: check the terms before any monetisation. Self-host PMTiles to avoid hitting tile servers.
- **Browser gamepad quirks.** The fpvjs radio profiles and calibration handle most of them; collect radio reports from early users.

## What I need from you

- **A Cloudflare account** (Pages, R2, Workers, D1), and a domain if you want one.
- **Art direction** for the hand-built maps: realistic, low-poly or stylised. I'd go for clean low-poly with good lighting.
- **The name:** FPVOnline as the product name, or just the repo name?
- **Early testing** with your Pocket: radio setup, feel, and the flight school difficulty curve.
