/** A flight session for any track: the 3D scene for maps and flat ground, the real map for real-world tracks. */
import type { Drone } from "@fpvdronejs/core";
import type { DroneSetup } from "@fpvdronejs/core/setup";
import type { Settings } from "../app/store";
import { trackLayout, type Track } from "../tracks";
import type { LoadedTrack } from "../tracks/client";
import { Session, startSpawn, type FlightSession } from "./session";
import type { WorldRaceSession } from "./worldRace";

/** The real-world race code (and MapLibre with it), loaded only when a real-world track needs it. */
let WorldRace: typeof WorldRaceSession | null = null;

/**
 * Load what a track needs before `createTrackSession` (sessions are created synchronously). Real-world tracks need
 * the map library; nothing else does, so ordinary races never download it.
 */
export async function prepareTrackSession(loaded: LoadedTrack | null | undefined): Promise<void> {
  if (loaded?.track.base.kind === "real" && !WorldRace) WorldRace = (await import("./worldRace")).WorldRaceSession;
}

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
    if (!WorldRace) throw new Error("Call prepareTrackSession() before flying a real-world track");
    return new WorldRace(host, track, loaded.baked, settings, setup, options.drone ? { drone: options.drone } : {});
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
