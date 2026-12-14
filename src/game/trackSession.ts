/** A flight session for any track: the 3D scene for maps and flat ground, the real map for real-world tracks. */
import type { Drone } from "@fpvdronejs/core";
import type { DroneSetup } from "@fpvdronejs/core/setup";
import type { Settings } from "../app/store";
import { trackLayout, type Track } from "../tracks";
import type { LoadedTrack } from "../tracks/client";
import { Session, startSpawn, type FlightSession } from "./session";
import { WorldRaceSession } from "./worldRace";

export function createTrackSession(
  host: HTMLElement,
  loaded: LoadedTrack,
  settings: Settings,
  setup: DroneSetup,
  options: { drone?: Drone; crashDisarms?: boolean } = {},
): FlightSession {
  const { track } = loaded;
  if (track.base.kind === "real") {
    if (!loaded.baked) throw new Error("This track's world couldn't be loaded");
    return new WorldRaceSession(
      host,
      track,
      loaded.baked,
      settings,
      setup,
      options.drone ? { drone: options.drone } : {},
    );
  }
  return new Session({
    host,
    map: trackLayout(track),
    course: track.course,
    settings,
    setup,
    spawn: startSpawn(track.course),
    wind: track.wind,
    ...(options.drone ? { drone: options.drone } : {}),
    ...(options.crashDisarms !== undefined ? { crashDisarms: options.crashDisarms } : {}),
  });
}

export const isRealWorld = (t: Track) => t.base.kind === "real";
