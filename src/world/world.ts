/**
 * World mode: pick anywhere on a real map, spawn there and fly over the real terrain, with buildings made solid
 * and (optionally) the live wind from Open-Meteo.
 */
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { composeWorlds, createDrone, type Drone } from "@fpvdronejs/core";
import {
  attachMapLibre,
  createFloatingFrame,
  demTileWorld,
  featureColliders,
  type FeatureColliders,
  type FeatureMap,
  type MapFlight,
} from "@fpvdronejs/core/maplibre";
import { createThreeLayer, type ThreeLayer } from "@fpvdronejs/core/maplibre-three";
import { createOsd, type Osd } from "@fpvdronejs/core/osd";
import { createMotorAudio, type MotorAudio } from "@fpvdronejs/core/audio";
import { setupDroneOptions, type DroneSetup } from "@fpvdronejs/core/setup";
import { weatherWind, withWind, type WeatherOptions } from "@fpvdronejs/core/wind";
import type { Settings } from "../app/store";
import { createPilotInput, type PilotInput } from "../game/input";
import { GAME_EFFECTS } from "../game/effects";

/**
 * Map data, all free without an account: OpenFreeMap's vector style (with 3D buildings) and AWS Terrain Tiles.
 * Set VITE_MAPTILER_KEY to use MapTiler instead (free tier, needs a key), or VITE_MAP_STYLE for any MapLibre style.
 */
const MAPTILER_KEY = import.meta.env.VITE_MAPTILER_KEY;
export const STYLE_URL =
  import.meta.env.VITE_MAP_STYLE ??
  (MAPTILER_KEY
    ? `https://api.maptiler.com/maps/streets-v2/style.json?key=${MAPTILER_KEY}`
    : "https://tiles.openfreemap.org/styles/liberty");

/** Used if the main style can't be loaded: plain OpenStreetMap tiles (no 3D buildings). */
const FALLBACK_STYLE: maplibregl.StyleSpecification = {
  version: 8,
  sources: {
    osm: {
      type: "raster",
      tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
      tileSize: 256,
      maxzoom: 19,
      attribution: "© OpenStreetMap contributors",
    },
  },
  layers: [{ id: "osm", type: "raster", source: "osm" }],
};
export const DEM_URL =
  import.meta.env.VITE_DEM_TILES ?? "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";

export interface Place {
  name: string;
  lng: number;
  lat: number;
}

export const featuredPlaces: Place[] = [
  { name: "Matterhorn, Zermatt", lng: 7.7491, lat: 46.0207 },
  { name: "Manhattan, New York", lng: -73.9857, lat: 40.7484 },
  { name: "Lake District, Cumbria", lng: -3.0886, lat: 54.4609 },
  { name: "Grand Canyon, Arizona", lng: -112.1129, lat: 36.0544 },
  { name: "City of London", lng: -0.0877, lat: 51.5136 },
  { name: "Yosemite Valley", lng: -119.5383, lat: 37.7456 },
];

/** Place search with Photon (OpenStreetMap data, no key needed). */
export async function searchPlaces(query: string, signal?: AbortSignal): Promise<Place[]> {
  const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(query)}&limit=6`;
  const res = await fetch(url, { signal });
  if (!res.ok) return [];
  const data = (await res.json()) as {
    features: {
      geometry: { coordinates: [number, number] };
      properties: { name?: string; city?: string; country?: string };
    }[];
  };
  return data.features.map((f) => ({
    name: [f.properties.name, f.properties.city, f.properties.country].filter(Boolean).join(", "),
    lng: f.geometry.coordinates[0],
    lat: f.geometry.coordinates[1],
  }));
}

/** Current wind at a place from Open-Meteo (free for non-commercial use). */
export async function liveWind(lng: number, lat: number): Promise<WeatherOptions | null> {
  try {
    const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lng.toFixed(4)}&current=wind_speed_10m,wind_direction_10m,wind_gusts_10m&wind_speed_unit=ms`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const c = (
      (await res.json()) as { current: { wind_speed_10m: number; wind_direction_10m: number; wind_gusts_10m: number } }
    ).current;
    return {
      speed: c.wind_speed_10m,
      from: c.wind_direction_10m,
      gust: Math.max(0, c.wind_gusts_10m - c.wind_speed_10m),
      turbulence: c.wind_speed_10m > 8 ? "moderate" : "light",
    };
  } catch {
    return null;
  }
}

/** The map, shown full screen. Created once and reused for picking and flying. */
export function createWorldMap(container: HTMLElement, center: Place = featuredPlaces[0]!): maplibregl.Map {
  const map = new maplibregl.Map({
    container,
    style: STYLE_URL,
    center: [center.lng, center.lat],
    zoom: 13,
    pitch: 45,
    maxPitch: 85,
    attributionControl: { compact: true },
  });
  // If the vector style fails before it ever loads (blocked or down), fall back to raster tiles.
  let styled = false;
  const fallback = (e: { error?: { message?: string } }) => {
    if (styled || !/style|Failed to fetch|AJAX/i.test(e.error?.message ?? "")) return;
    styled = true;
    console.warn("Map style unavailable, using OpenStreetMap raster tiles:", e.error?.message);
    map.setStyle(FALLBACK_STYLE);
  };
  map.on("error", fallback);
  map.on("style.load", () => {
    styled = true;
    if (!map.getSource("dem")) {
      map.addSource("dem", { type: "raster-dem", tiles: [DEM_URL], tileSize: 256, maxzoom: 15, encoding: "terrarium" });
    }
    map.setTerrain({ source: "dem", exaggeration: 1 });
    map.setSky?.({
      "sky-color": "#88b7e8",
      "horizon-color": "#d6e6f5",
      "fog-color": "#d6e6f5",
      "sky-horizon-blend": 0.6,
    });
  });
  return map;
}

/** Style layers that hold 3D buildings, if the style has any. */
function buildingLayers(map: maplibregl.Map): string[] {
  return (map.getStyle()?.layers ?? []).filter((l) => l.type === "fill-extrusion").map((l) => l.id);
}

export interface WorldFlight {
  drone: Drone;
  flight: MapFlight;
  wind: WeatherOptions | null;
  frame(now: number): void;
  cycleView(): void;
  reset(): void;
  dispose(): void;
}

/** Start flying at a place on an existing map. */
export async function flyAt(
  map: maplibregl.Map,
  host: HTMLElement,
  place: Place,
  settings: Settings,
  setup: DroneSetup,
): Promise<WorldFlight> {
  const frame = createFloatingFrame(place.lng, place.lat);
  const terrain = demTileWorld({ url: DEM_URL, encoding: "terrarium", frame, zoom: 14, maxZoom: 15 });
  await terrain.ready(0, 0, 500);
  const ground = terrain.groundHeight(0, 0) ?? 0;
  const wind = settings.liveWind ? await liveWind(place.lng, place.lat) : null;
  const pilot: PilotInput = createPilotInput(settings, host);
  const drone = createDrone({
    ...setupDroneOptions(setup),
    rates: settings.rates,
    mode: settings.mode,
    input: pilot.source,
    world: terrain,
    spawn: { position: [0, 0, ground + 0.5] },
    effects: GAME_EFFECTS,
  });
  const solid: FeatureColliders = featureColliders(map as unknown as FeatureMap, frame, drone, {
    layers: buildingLayers(map),
    ground: (x, y) => terrain.groundHeight(x, y) ?? ground,
  });
  const solidWorld = composeWorlds(terrain, solid.world);
  drone.world = wind
    ? withWind(
        solidWorld,
        weatherWind({ ...wind, ground: (x: number, y: number) => terrain.groundHeight(x, y) ?? ground }),
      )
    : solidWorld;
  drone.reset({ position: [0, 0, ground + 0.5] });

  const layer: ThreeLayer = createThreeLayer({ drone, frame, droneScale: 1.5 });
  map.addLayer(layer);
  const views = ["fpv", "chase", "los"] as const;
  const flight = attachMapLibre(drone, map, { frame, view: settings.view === "los" ? "los" : settings.view });
  const osd: Osd = createOsd(host);
  const audio: MotorAudio = createMotorAudio(drone, { volume: settings.sound });
  if (settings.sound > 0) void audio.start().catch(() => undefined);
  let last = 0;
  let resetWas = false;

  return {
    drone,
    flight,
    wind,
    frame(now) {
      const dt = last ? Math.min((now - last) / 1000, 0.1) : 0;
      last = now;
      drone.step(dt);
      const r = Boolean(drone.lastInputFrame.switches.reset);
      if (r && !resetWas) drone.reset();
      resetWas = r;
      flight.update();
      layer.setDroneVisible(flight.view !== "fpv");
      audio.update();
      if (settings.osd) osd.update(drone.state, {});
    },
    cycleView() {
      flight.setView(views[(views.indexOf(flight.view as (typeof views)[number]) + 1) % views.length]!);
    },
    reset() {
      drone.reset();
    },
    dispose() {
      flight.detach();
      solid.dispose();
      if (map.getLayer(layer.id)) map.removeLayer(layer.id);
      osd.dispose();
      audio.dispose();
      pilot.dispose();
      drone.dispose();
    },
  };
}
