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
import { buildMapWorld, getMap, type MapLayout } from "../maps";

export interface ReplayContext {
  replay: Replay;
  map: MapLayout;
  course: MapLayout["courses"][number];
}

/** Find the map and course a replay was flown on (from its info). */
export function replayContext(bytes: Uint8Array, fallback?: MapLayout): ReplayContext | null {
  const replay = decodeReplay(bytes);
  const map = getMap(String(replay.meta.info?.map ?? "")) ?? fallback;
  const course = map?.courses.find((c) => c.name === replay.meta.info?.course);
  if (!map || !course) return null;
  return { replay, map, course };
}

/** A drone that plays the replay back in its own world. */
export function replayDrone(ctx: ReplayContext): Drone {
  return createReplayDrone(ctx.replay, { world: buildMapWorld(ctx.map, { course: ctx.course }).world });
}

/** Re-fly a run headless, calling `each` every physics step, until it finishes (or the inputs run out). */
export function reflyRun(ctx: ReplayContext, each?: (drone: Drone) => void): { drone: Drone; duration: number } {
  const drone = replayDrone(ctx);
  const race = createRace(drone, ctx.course);
  let done = false;
  race.on("finish", () => (done = true));
  const end = (ctx.replay.frames.at(-1)?.time ?? 0) + 2;
  const dt = 1 / drone.stepHz;
  while (!done && drone.state.time < end) {
    drone.step(dt);
    each?.(drone);
  }
  race.dispose();
  return { drone, duration: drone.state.time };
}

/** The ghost of a run (from the race start), for racing against someone's replay. */
export function ghostFromReplay(bytes: Uint8Array, fallback?: MapLayout): Ghost | null {
  const ctx = replayContext(bytes, fallback);
  if (!ctx) return null;
  const drone = replayDrone(ctx);
  const race = createRace(drone, ctx.course);
  let rec: ReturnType<typeof recordGhost> | null = null;
  let ghost: Ghost | null = null;
  race.on("start", () => (rec = recordGhost(drone, 30)));
  race.on("finish", () => (ghost = rec?.stop() ?? null));
  const end = (ctx.replay.frames.at(-1)?.time ?? 0) + 2;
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
  const end = (ctx.replay.frames.at(-1)?.time ?? 0) + 1;
  const dt = 1 / drone.stepHz;
  while (drone.state.time < end) drone.step(dt);
  const bytes = recorder.bytes();
  drone.dispose();
  return bytes;
}
