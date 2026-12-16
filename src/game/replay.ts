/** Replays: re-fly a recorded run to watch it, turn it into a ghost, or export a blackbox log. */
import type { Drone } from "@fpvdronejs/core";
import { createBlackboxRecorder } from "@fpvdronejs/core/blackbox";
import {
  createReplayDrone,
  createRace,
  decodeReplay,
  recordGhost,
  type Ghost,
  type Replay,
} from "@fpvdronejs/core/race";
import { buildTrackWorld, slugify } from "../tracks";
import { prepareTrackSession } from "./trackSession";
import { loadTrack, type LoadedTrack } from "../tracks/client";

export interface ReplayContext {
  replay: Replay;
  loaded: LoadedTrack;
}

/** The track a replay was flown on (from its info). */
export async function replayContext(bytes: Uint8Array): Promise<ReplayContext | null> {
  const replay = decodeReplay(bytes);
  const info = replay.meta.info ?? {};
  const id =
    typeof info.track === "string"
      ? info.track
      : typeof info.map === "string" && typeof info.course === "string"
        ? `${info.map}/${slugify(info.course)}`
        : "";
  const loaded = id ? await loadTrack(id) : null;
  await prepareTrackSession(loaded);
  return loaded ? { replay, loaded } : null;
}

/** A drone that plays the replay back in its track's world. */
export function replayDrone(ctx: ReplayContext): Drone {
  return createReplayDrone(ctx.replay, { world: buildTrackWorld(ctx.loaded.track, ctx.loaded.baked).world });
}

const lastInput = (ctx: ReplayContext) => ctx.replay.frames.at(-1)?.time ?? 0;

/** The ghost of a run (from the race start), for racing against someone's replay. */
export async function ghostFromReplay(bytes: Uint8Array): Promise<Ghost | null> {
  const ctx = await replayContext(bytes);
  if (!ctx) return null;
  const drone = replayDrone(ctx);
  const race = createRace(drone, ctx.loaded.track.course);
  let rec: ReturnType<typeof recordGhost> | null = null;
  let ghost: Ghost | null = null;
  race.on("start", () => (rec = recordGhost(drone, 30)));
  race.on("finish", () => (ghost = rec?.stop() ?? null));
  const end = lastInput(ctx) + 2;
  const dt = 1 / drone.stepHz;
  while (!ghost && drone.state.time < end) drone.step(dt);
  drone.dispose();
  return ghost;
}

/** A Betaflight blackbox log of a run (open it in Blackbox Explorer or PIDtoolbox). */
export function blackboxFromReplay(ctx: ReplayContext): Uint8Array {
  const drone = replayDrone(ctx);
  const recorder = createBlackboxRecorder(drone, { rateHz: 500 });
  recorder.start();
  const end = lastInput(ctx) + 1;
  const dt = 1 / drone.stepHz;
  while (drone.state.time < end) drone.step(dt);
  const bytes = recorder.bytes();
  drone.dispose();
  return bytes;
}
