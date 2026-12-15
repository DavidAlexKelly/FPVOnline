# FPVOnline

Fly an FPV quad in your browser with your own radio: free flight, time trials against your ghost and bots, a flight school that takes you from never-flown to acro, real-world flying anywhere on Earth, and verified leaderboards.

Built on [@fpvdronejs/core](https://www.npmjs.com/package/@fpvdronejs/core) (the physics, flight controller, input, race timing, replays and run verification all come from there).

## What's in it

| Mode              | What you do                                                                                                                                                                                                              |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Free flight**   | The Field (an open park) and The Yard (an industrial bando, container canyon and crane). Spawn points, turtle mode, optional live wind.                                                                                  |
| **Race**          | Time trials with a countdown, splits and penalties; race your best ghost or anyone's from the leaderboard; race 1–8 bots of chosen skill.                                                                                |
| **Flight school** | Four stages, 12 challenges: velocity mode → altitude hold → angle → acro (hover, orbit, split-S, power loop, graduation lap), with stars and unlocks.                                                                    |
| **Track creator** | Build a course on The Field, The Yard, flat ground or any real place (up to 2 × 2 km): gates (square, round, flag, dive, ladder), obstacles, start pad, wind. Live checks, a bot test, test fly, then publish and share. |
| **Community**     | Browse, like and race everyone's tracks (sort by new, popular or liked; filter by base or near you). Each published track gets its own leaderboard.                                                                      |
| **World**         | Search a place or click the map, then fly over the real terrain with solid 3D buildings and the live wind (Open-Meteo).                                                                                                  |
| **Leaderboards**  | Per course and drone class; all-time, weekly and friends boards. Every run is re-flown on the server before it's accepted.                                                                                               |
| **Replays**       | Scrub, change speed, seven cameras (FPV, chase, follow, orbit, trackside, cinematic, line of sight), export a Betaflight blackbox log.                                                                                   |
| **Your quad**     | Eight classes, a parts builder, Betaflight `diff all` import, camera angle and FOV, and "share my quad" links. **Tune lab** compares your tune with stock.                                                               |

Also: radio setup with a live stick diagram and calibration, keyboard and touch controls, analog/digital video-link looks, FPV lens, goggles (WebXR), captions for sound cues, colour-blind-safe colours, physics in a worker, and anonymous usage counts (no personal data, can be turned off).

## Run it

```sh
pnpm install
pnpm dev            # http://localhost:5173
```

The app uses `@fpvdronejs/core` from npm. If a checkout of fpvjs sits next to it (`../fpvjs`), it builds against that source instead, so library changes show up instantly; set `FPVJS=npm` to use the package anyway.

### Leaderboard server (optional)

```sh
pnpm db:migrate:local
pnpm server:dev                              # http://localhost:8787
VITE_API_URL=http://localhost:8787 pnpm dev
```

Without `VITE_API_URL` the app works fully offline-first; leaderboard buttons just don't appear.

## Checks

```sh
pnpm typecheck && pnpm lint && pnpm format:check
pnpm test          # maps are flyable, school challenges pass, the server verifies real runs and rejects tampered ones
pnpm build && CHROME_PATH=/usr/bin/google-chrome pnpm e2e   # browser smoke tests, including a full race
```

## Deploying

The app is served at **davidzarragakelly.com/fpvonline/**: it's its own Vercel project, built under `/fpvonline/` (`vite.config.ts`), and the personal site's `vercel.json` passes that path on to it. The leaderboard server is a Cloudflare Worker.

1. Worker: `npx wrangler login`, then `npx wrangler d1 create fpvonline` and put the `database_id` in `server/wrangler.toml`. `pnpm db:migrate` and `pnpm server:deploy`, and note the Worker's URL. Re-flying a run takes 0.2–1 s of CPU, which needs the Workers Paid plan (the free plan allows 10 ms per request). To redeploy it on every push to main, add repository secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` and variable `CLOUDFLARE_ENABLED=true` (`.github/workflows/deploy.yml`).
2. App: import this repo as a Vercel project named `fpvonline` (framework preset: Other; `vercel.json` sets the build) and add the environment variable `VITE_API_URL=<worker url>`. It answers at `fpvonline.vercel.app/fpvonline/`.
3. Personal site: its `vercel.json` sends `/fpvonline/*` to `https://fpvonline.vercel.app/fpvonline/*`. If Vercel gave the project a different address, change it there.
4. Optional: set `APP_ORIGIN` in `server/wrangler.toml` to `https://davidzarragakelly.com` so only the site can call the API.
5. Track creator storage: `npx wrangler r2 bucket create fpvonline-storage` (published real-world tracks keep their baked terrain and buildings there), and `npx wrangler secret put ADMIN_TOKEN --config server/wrangler.toml` to be able to hide tracks (`POST /api/admin/tracks/<id>/hide` with `Authorization: Bearer <token>`). Tracks hide themselves after 5 reports.

**Until @fpvdronejs/core 1.2 is on npm** the app and Worker build against a sibling `../fpvjs` checkout (CI checks it out; `server/wrangler.toml` has an `[alias]` block). After publishing 1.2: bump the dependency to `^1.2.0`, delete the `[alias]` block and the fpvjs checkout steps in `.github/workflows/`.

Physics version 2 (from fpvjs 1.2) means runs recorded on version 1 no longer verify; boards start fresh.

## Layout

```
src/
  maps/        map layouts as data (props, spawns, courses, wind) → physics world (layout.ts) and 3D scene (scene.ts)
  game/        Session (renderer, drone, controls, OSD, sound, cameras), modes (free, race, bots, training, replay), worker physics
  school/      flight-school challenges
  tracks/      track format, validation, share codes, built-in tracks, drafts (IndexedDB), track → physics world
  editor/      track editor: model (undo/redo), 3D and map views, real-world baking, bot test worker, templates
  world/       World mode on MapLibre
  online/      leaderboard client
  ui/          React screens
server/        Cloudflare Worker + D1: run verification, boards, replays, usage counts
tests/e2e/     Playwright smoke tests
docs/plan.md   the plan this was built from
docs/track-editor-plan.md  the track creator plan
```

World mode's map needs no account. It opens on satellite imagery (Esri World Imagery, with OpenFreeMap's buildings extruded over it so they're 3D and solid); Streets and Light use OpenFreeMap's styles, falling back to OpenStreetMap raster tiles if they can't load. Set `VITE_MAPTILER_KEY` to use MapTiler's satellite and styles instead (free tier, needs a key), or `VITE_MAP_STYLE` to replace the Streets style.

Map data © OpenStreetMap contributors (OpenFreeMap tiles), elevation from AWS Terrain Tiles, place search by Photon, weather by Open-Meteo (free for non-commercial use).
