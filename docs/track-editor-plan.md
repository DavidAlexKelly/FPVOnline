# Track creator: plan

> **Status (Dec 2026):** T0–T5 and the fpvjs 1.2 additions are implemented. Decisions taken: public listings with report auto-hide (5) and admin hide; anonymous pilot-id ownership; 2 × 2 km cap on real-world areas. Not done: decorative gate colours/banners.

Anyone can build a race track, then test-fly, share, and race it on its own leaderboard. A track can sit in one of three places:

- on one of the hand-built maps (The Field, The Yard);
- on flat ground (an empty field to fill with gates and obstacles);
- anywhere in the real world, picked on the map.

## Goals

- Placing a gate takes one click. Fixing its height, direction and size takes seconds, without typing numbers.
- Every track can be tested at once: **Test fly** (you, from the start line) and **Bot test** (the autopilot flies it and reports whether it can be finished, roughly how long it takes, and where it got stuck).
- Tracks are plain data that the leaderboard server can rebuild exactly, so every track gets verified leaderboards, real-world ones included.
- It doesn't slow the game down: the editor is its own screen, loaded only when used.

## Not in the first version

- Sculpting terrain or painting ground textures on hand-built maps.
- Several people editing one track at once.
- Moving obstacles (spinning gates, swinging hammers).
- Track scripting, checkpoints with branches, or multi-route tracks.

---

## 1. The track file

One format for every kind of track, versioned from day one.

```ts
interface Track {
  format: 1;
  id: string; // content hash once published; a local uuid before
  name: string;
  author: { name: string; pilotId: string };
  created: string; // ISO date
  description?: string;

  base:
    | { kind: "map"; mapId: string } // The Field, The Yard, future maps
    | { kind: "flat"; size: number; ground: "grass" | "tarmac" | "sand" | "snow" }
    | { kind: "real"; origin: { lng: number; lat: number }; look: "satellite" | "streets" | "light"; world: string };
  // world: id of the baked physics data (section 5)

  course: Course; // fpvjs course JSON, always in local metres around the base's origin
  props: Prop[]; // extra obstacles: the same Prop type as the hand-built maps, plus new kinds (section 3)
  wind: WeatherOptions | null;
  physics: number; // PHYSICS_VERSION it was made with (for boards)
  thumbnail?: string; // small JPEG data URL for lists
}
```

Decisions behind it:

- **Always local coordinates.** Real-world tracks store an origin, and gate positions are metres east and north of it, with heights above sea level taken from the terrain when each gate is placed. The race code, ghosts, replays and verification then work the same for every track.
- **Heights are stored as absolute z, but edited as "height above ground".** The editor samples the ground under the gate and shows and edits the gap. Moving a gate keeps its height above ground.
- **The course stays fpvjs's `Course`,** so `resolveCourse`, `createRace`, the autopilot, `passGates` and `verifyRun` all work unchanged.
- **The hand-built maps' courses become built-in tracks** (the same format), so there's one code path for "race a track".

`src/tracks/` (pure TypeScript with no three.js, shared with the server):

- `track.ts`: types, `validateTrack()` (schema, limits, sanity checks) and `normaliseTrack()` (round numbers, sort props).
- `world.ts`: `buildTrackWorld(track, bakedWorld?)`. It builds ground, base props, track props, gate frames and wind, generalising today's `buildMapWorld`.
- `codec.ts`: `encodeTrack` / `decodeTrack`, which is JSON, gzip and base64url for links, and `trackHash()` for ids.

## 2. Bases

| Base               | Rendering                                                                                                        | Physics                                                                                                                                                |
| ------------------ | ---------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Hand-built map** | Existing `buildMapScene`                                                                                         | Existing layout colliders + track props + gate frames                                                                                                  |
| **Flat ground**    | New `flatScene(size, ground)`: a ground plane with a texture tint, the sky and sun presets, and a boundary fence | `flatWorld(0)` + track props + gate frames, with a soft boundary so you can't fly off for ever                                                         |
| **Real world**     | MapLibre (satellite, streets or light) with the three.js layer for gates and props                               | **The baked world** (section 5): a terrain heightfield and building prisms saved with the track, so the server re-flies runs in exactly the same world |

## 3. Things you can place

**Gates** (the course, in race order):

- square;
- round;
- start/finish (the first gate, with a banner);
- flag (turn around a pole);
- **dive gate** (horizontal, flown through downwards: a square gate tilted 90°, which fpvjs already supports through `tilt`);
- **ladder** (2 or 3 gates stacked, entered as separate gates in order).
- Sizes are presets: 1.5 m race, 2 m standard and 3 m beginner, plus a free size.

**Obstacles** (props), on the hand-built maps and flat ground, extending `Prop`:

- cones, poles, flags;
- tyre stacks;
- inflatable arches (soft);
- nets (soft: they slow you down, see `Material.soft`);
- walls, containers, crates, scaffold towers;
- trees, bushes, rocks;
- **zones:** trigger volumes for penalty areas or "must pass under" checks, for later.

Each prop kind defines its mesh in `scene.ts` and its colliders in `layout.ts`. That's already how the maps work, so new kinds slot in.

**Start:** a start pad (where the drone spawns and which way it faces), placed separately from the start gate. It's 10 m behind the start gate by default.

## 4. The editor

A new screen, `#/editor/<local id>`, loaded on demand.

### Layout

- **Centre:** the 3D view (three.js for hand-built maps and flat ground; MapLibre plus the three.js layer for the real world).
- **Left toolbar:** select, gate (with shape and size), obstacle palette, start pad, measure, and a **path** view toggle.
- **Right panel, which changes with the selection:**
  - nothing selected: track settings (name, laps, wind preset, description);
  - one gate: its order number, shape, size, height above ground, heading, tilt, plus "point at next gate" and "point from previous";
  - an obstacle: its kind, size and rotation.
- **Bottom strip:** the gate list in race order, with drag to reorder, click to select, and a warning badge on gates with problems.
- **Top bar:** undo/redo, Bot test, Test fly, Save, Share/Publish, and back.

### Camera

- **Orbit:** around the selection or the clicked point. Right-drag orbits, scroll zooms, middle-drag pans.
- **Fly:** WASD + mouse, like a spectator drone. Shift goes faster.
- **Top-down** (T): an orthographic view for laying out a course quickly. This is the default for the first gates.
- **Gate view:** look through the selected gate along its direction, to line up the next one.
- All built from three.js cameras plus `orbitCamera` / `cinematic` from `@fpvdronejs/core/camera` where they fit.

### Placing and editing

- **Click the ground to drop a gate.**
  - Its height starts at 1.8 m above ground (racing height), and its heading points from the previous gate towards it.
  - With "auto-aim" on (the default), placing a gate also re-aims the previous gate's exit towards it. Turning auto-aim off freezes headings.
- **Move by dragging.** Gates slide along the ground and keep their height above ground. Height comes from the handle on the gate, or by holding Alt while dragging.
- **Rotate and tilt** with the ring handles, or Q/E (15°) and Shift+Q/E (1°).
- Built on three.js `TransformControls`, restricted to the moves that make sense: no roll; tilt only through the tilt handle.
- **Snapping:** a 0.5 m grid (G toggles it), 15° angle steps, and snapping to the ground and to the tops of obstacles (to put a gate on a container).
- **Multi-select** (Shift-click, or drag a box in top-down view) to move a whole section.
- **Duplicate** (Ctrl+D), delete, and "insert gate after".
- **Undo/redo** (Ctrl+Z / Ctrl+Shift+Z): every change is a command on a stack. It's the same stack the autosave uses.

### The path preview

- A line through the gates in order, using the same approach and exit points the autopilot flies (`gatePath`), coloured by expected speed from the autopilot's corner-speed estimate.
- Small arrows through each gate show which way it's flown.
- The lap length and the bot's expected lap time show at the top.

### Live checks

Re-run on every change, cheap, and shown as badges on gates plus a list in the panel:

- a gate inside an obstacle or under the ground (a collider query on the gate frame);
- gates too close together (< 4 m) or facing away from the path (an angle check);
- a turn sharper than a bot can make at 6 m/s;
- missing start/finish, or fewer than 3 gates;
- the track running outside the base's bounds (flat size, map extent, baked world area).

### Bot test

- Runs the autopilot (skill 1, then 0.6) headless in a Web Worker on the exact track world, so the editor stays responsive.
- Reports **finished or stuck at gate N**, any collisions (with where), and lap times. The bot's flight then plays as a ghost in the editor, so you can watch where it went wide.
- **Required to publish:** only tracks a bot can finish without crashing can be published. This keeps impossible tracks off the boards.

### Test fly

- One key (F5 or the button) drops you at the start pad in the normal race mode, with the countdown, timing and OSD.
- Esc returns to the editor with the camera where you were and the selection kept. Nothing is lost.
- Optional: start from the selected gate, to practise one section.

### Saving

- Autosave to IndexedDB on every change (debounced).
- **My tracks:** a list with thumbnails, duplicate, delete, export file (`.fpvtrack`) and import file.
- The thumbnail is rendered top-down when saving.

## 5. Real-world tracks: baking the world

The live map can't be used for verified runs. Its buildings come from whatever map tiles happened to load, and the server can't run MapLibre. So when a real-world track is saved, the editor **bakes** the physics world around it:

1. **Area:** the course's bounding box plus 150 m on each side (with a cap, e.g. 2 × 2 km).
2. **Terrain:** sample the DEM into an fpvjs `heightfield` at 2–4 m spacing. Store it as Int16 decimetres to halve the size, then gzip it. A 1 × 1 km area at 4 m spacing is about 125 KB before compression.
3. **Buildings:** collect building footprints from the map's vector tiles across the area (`querySourceFeatures`, as `featureColliders` does), turn them into prisms with their heights, and keep those within the area.
4. **Save** with `serializeColliders` / `encodeColliders` (already in fpvjs 1.1) as one binary file. It's referenced from the track by id and stored next to it.

When flying a real-world track:

- the drone flies in the baked world;
- the map is only drawn, and the gates and props are drawn on the three.js layer.

Small differences between what you see and what you hit (if the map updates later) are fine. What's checked is what you fly.

Free flight in World mode is unchanged: it keeps using live terrain and buildings.

The same baking is a building block for "race tracks anywhere" in the future: a tower block slalom, a dive off a real cliff.

## 6. Racing a track

- Generalise `raceMode`, ghosts, replays and results from `(map, course)` to `track`. The built-in Field and Yard courses become tracks, so nothing else changes.
- Hand-built maps and flat ground use today's `Session`. Real-world tracks get **`WorldRaceSession`**: the MapLibre view and three.js layer from World mode, plus the same `raceMode`, and physics on the baked world.
- The race screen, results, ghosts, bots, the replay viewer (with trackside cameras placed automatically beside gates) and blackbox export all work on any track.
- Replays record `info.track = <track id>`. The server finds the track, builds the same world and verifies the run.

## 7. Sharing and publishing

### Links without a server

- Hand-built-map and flat tracks are small (a 20-gate track is about 2 KB of JSON, under 1 KB gzipped), so they fit in a URL: `#/track?t=<gzipped base64url>`. You open it, fly it, and save it to My tracks.
- Real-world tracks need their baked world, so they need the server.

### Published tracks (server)

- **`POST /api/tracks`**, with the track JSON plus the baked world (gzipped):
  - checked against the schema and size limits (JSON ≤ 200 KB; world ≤ 3 MB);
  - name and description filtered;
  - rate-limited per IP;
  - **re-runs the bot test on the server.** Unflyable tracks are refused.
  - Stored in **R2** (track JSON and world file, keyed by content hash), with metadata in D1.
  - Published tracks are **immutable**: editing makes a new version with a new id, linked to the old one, so leaderboards stay fair.
- **`GET /api/tracks/:id`**, `GET /api/tracks/:id/world`.
- **`GET /api/tracks?sort=new|popular|top&base=map|flat|real&near=lng,lat`**: browse and search. "Near me" uses the real-world origin.
- **Leaderboards per track:** board key `track/<id>`. The existing runs table works as it is, because the board is just a string. `checkRun` loads the track and the baked world instead of a built-in map.
- **Counters:** plays (a finished run, or a test fly over 30 s) and likes (one per pilot id).
- **Moderation:** a report button, and an admin flag that hides a track from listings (with links still working for its author). Names go through the same filter as pilot names.

### In the app

- **Race → Community tracks:** new, popular, top rated and near me, with thumbnails, gate count, lap length, best time and author.
- A **track page** with its leaderboard, Race / Race ghost / Watch, and "Open in editor" (makes your own copy).
- Friends boards work for tracks too (`?group=`).

## 8. fpvjs additions

Small, general and useful beyond this app:

- **`gateColliders(gate, options)`** in `@fpvdronejs/core/collide`: frame (and optional legs) colliders matching `createGateMesh`. It moves the code that's in FPVOnline's `layout.ts` today into the library, so any app's gates are solid.
- **`coursePath(gates, speed)`** and **`estimateLapTime(course, model)`** in `@fpvdronejs/core/autopilot`: the planned line (the autopilot's approach and exit points) and a quick time estimate, for editors and previews.
- **Dive and ladder gates** in `createGateMesh`, and the matching colliders (the shapes are already allowed by the course format through tilt).
- **`checkCourse(course, world)`** in `@fpvdronejs/core/race`: the live checks from section 4 (gates in solids, under ground, too close, facing away), reusable by any editor.
- **`bakeArea(world, bounds, options)`** in `@fpvdronejs/core/maplibre`: sample terrain into a heightfield and collect building prisms into serialised colliders (section 5).

Each gets tests, docs and API reports, as in 1.1, and ships as **fpvjs 1.2**.

## 9. Phases

| Phase                                  | What                                                                                                                                                                                                                                      | Rough size  |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| **T0: Track format**                   | `Track` type, validation, codec, `buildTrackWorld`; built-in courses become tracks; race, ghosts, replays and the server switch from `(map, course)` to `track`. No visible change: all current tests and the end-to-end race still pass. | 3–4 days    |
| **T1: Editor on maps and flat ground** | Editor screen; orbit, fly and top-down cameras; place, move, rotate and tilt gates; gate list and reorder; undo/redo; autosave; My tracks; path preview; live checks; Test fly; flat ground base.                                         | 1.5–2 weeks |
| **T2: Obstacles and bot test**         | Obstacle palette (cones to containers, soft nets); snapping onto obstacles; bot test in a worker with ghost playback; thumbnails; `.fpvtrack` export and import; share links for small tracks.                                            | 1 week      |
| **T3: Real-world tracks**              | Real-world base in the editor (MapLibre, click to place, height above terrain); `bakeArea` (fpvjs 1.2); `WorldRaceSession` racing on the baked world.                                                                                     | 1.5 weeks   |
| **T4: Publishing and community**       | Tracks API (R2 + D1), server-side bot check, per-track boards and verification on any base, Community tracks browser, track pages, likes, plays, reports, versioning.                                                                     | 1.5 weeks   |
| **T5: Polish**                         | Templates ("figure 8", "drag race", "bando line"); touch-friendly editing on tablets; keyboard shortcut sheet; a short interactive editor tutorial; gate decorations (colours, sponsor-free banners with the track name).                 | 1 week      |

The weeks are elapsed time at a steady pace, as in the main plan. T0 has to come first; T1 and T2 are where most of the value is. T3 and T4 can swap if publishing hand-built and flat tracks matters sooner than real-world ones.

## 10. Tests

- **Format:** validation (good, bad and edge cases), codec round trip, stable hashes, and old track versions still loading.
- **World:** every built-in track flyable by a bot without collisions (as now); `buildTrackWorld` identical on client and server; a baked real-world area rebuilds bit for bit from its file.
- **Editor logic** (no DOM): commands, undo/redo, auto-aim, height above ground, snapping, live checks.
- **Server:**
  - a run on a published track (one per base kind) verifies;
  - tampered runs, unflyable tracks and oversized uploads are refused;
  - a new version gets a new board.
- **End-to-end** (Playwright), in this order:
  1. Create a flat track by clicking.
  2. Bot test it.
  3. Test fly it.
  4. Share it.
  5. Open the link in a new browser and race it.

## 11. Risks

- **3D editing is fiddly.** Mitigations: top-down placement first, constrained handles, auto-aim, and good defaults, so most tracks never need the 3D handles.
- **Real-world data:** building heights in OpenStreetMap are often guesses, and some areas have no 3D buildings. The baked world makes that consistent, if not always realistic. Show "no building data here" when an area has none.
- **Size and cost of baked worlds:** cap the area, quantise heights, and serve them with long cache headers from R2. A few hundred KB per real-world track is fine.
- **Abuse** (rude names, spam tracks): the name filter, rate limits, the bot-flyable requirement, reports and the admin hide flag. Upload volume is small.
- **Map changes after publishing:** physics uses the baked world, so boards stay fair; only the look can drift.

## 12. Decisions for you

- **Publishing:** public listings for everyone, or link-only at first (simpler, less moderation)? Suggested: link-only in T4, public listing once reporting is in place.
- **Accounts:** tracks are tied to the anonymous pilot id (like leaderboards). If you clear your browser, you can't edit your published tracks any more, though you can still copy them. Fine for now, or should T4 add a simple sign-in?
- **Real-world size cap:** 2 × 2 km is suggested. Bigger means larger downloads and slower baking.
