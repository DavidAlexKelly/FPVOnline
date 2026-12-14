/// <reference lib="webworker" />
/** Physics in a background thread (free flight): the same drone and world, stepped off the main thread. */
import { createDrone } from "@fpvdronejs/core";
import { exposeDroneAsync, type Endpoint } from "@fpvdronejs/core/worker";
import { setupDroneOptions } from "@fpvdronejs/core/setup";
import type { Course } from "@fpvdronejs/core/race";
import type { Rates, Spawn } from "@fpvdronejs/core";
import type { DroneSetup } from "@fpvdronejs/core/setup";
import type { WeatherOptions } from "@fpvdronejs/core/wind";
import { buildMapWorld, getMap } from "../maps";
import { GAME_EFFECTS } from "./effects";

export interface PhysicsInit {
  mapId: string;
  course?: Course;
  setup: DroneSetup;
  rates: Rates;
  mode: "acro" | "angle" | "horizon";
  spawn: Spawn;
  wind?: WeatherOptions | null;
  crashDisarms: boolean;
}

let current: PhysicsInit | null = null;

const worldFor = (init: PhysicsInit, wind: WeatherOptions | null | undefined) =>
  buildMapWorld(getMap(init.mapId)!, {
    ...(init.course ? { course: init.course } : {}),
    ...(wind !== undefined ? { wind } : {}),
  }).world;

void exposeDroneAsync<PhysicsInit>(
  self as unknown as Endpoint,
  (init) => {
    current = init;
    return createDrone({
      ...setupDroneOptions(init.setup),
      rates: init.rates,
      mode: init.mode,
      world: worldFor(init, init.wind),
      spawn: init.spawn,
      effects: GAME_EFFECTS,
      crash: { disarm: init.crashDisarms },
    });
  },
  {
    commands: {
      /** Live weather arrived on the page. */
      setWind(drone, wind) {
        if (current) drone.world = worldFor(current, wind as WeatherOptions | null);
      },
    },
  },
);
