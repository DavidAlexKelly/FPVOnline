/**
 * World mode: pick anywhere on a real map, spawn there and fly over the real terrain, with buildings made solid
 * and (optionally) the live wind from Open-Meteo.
 */
import maplibregl from "maplibre-gl";
import { convertFilter } from "@maplibre/maplibre-gl-style-spec";
import { createRoofPainter, FLYING_ROOFS, ROOFS_LAYER, ROOFS_SOURCE, type RoofPainter } from "./roofs";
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
import { createPerfMeter } from "../game/perf";

/**
 * Map looks, all free without an account: Esri World Imagery for satellite (with OpenFreeMap's buildings on top,
 * so they're still 3D and solid), and OpenFreeMap's vector styles. Elevation from AWS Terrain Tiles.
 * Set VITE_MAPTILER_KEY to use MapTiler's satellite and streets instead (free tier, needs a key), or
 * VITE_MAP_STYLE to replace the streets style with any MapLibre style.
 */
const MAPTILER_KEY = import.meta.env.VITE_MAPTILER_KEY;

export type MapLook = "satellite" | "streets" | "light";
export const mapLooks: { id: MapLook; label: string }[] = [
  { id: "satellite", label: "Satellite" },
  { id: "streets", label: "Streets" },
  { id: "light", label: "Light" },
];

const OPENFREEMAP = "https://tiles.openfreemap.org";

/** Satellite imagery with OpenFreeMap buildings extruded over it (roofs coloured from the imagery) and place names. */
function satelliteStyle(): maplibregl.StyleSpecification {
  const imagery = satelliteImagery();
  return {
    version: 8,
    glyphs: `${OPENFREEMAP}/fonts/{fontstack}/{range}.pbf`,
    sources: {
      imagery: { type: "raster", maxzoom: 19, ...imagery },
      openmaptiles: { type: "vector", url: `${OPENFREEMAP}/planet`, attribution: "© OpenStreetMap contributors" },
      [ROOFS_SOURCE]: { type: "geojson", data: { type: "FeatureCollection", features: [] } },
    },
    layers: [
      { id: "imagery", type: "raster", source: "imagery" },
      {
        // Plain buildings (walls, and roofs until their colour is known); also what collisions use.
        id: "building-3d",
        type: "fill-extrusion",
        source: "openmaptiles",
        "source-layer": "building",
        minzoom: 14,
        filter: ["!=", ["get", "hide_3d"], true],
        paint: {
          "fill-extrusion-color": "#b3aea6",
          "fill-extrusion-height": ["coalesce", ["get", "render_height"], 6],
          "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
          "fill-extrusion-opacity": 1,
        },
      },
      {
        id: ROOFS_LAYER,
        type: "fill-extrusion",
        source: ROOFS_SOURCE,
        minzoom: 14,
        paint: {
          "fill-extrusion-color": ["get", "roof"],
          "fill-extrusion-height": ["get", "top"],
          "fill-extrusion-base": ["get", "base"],
          "fill-extrusion-opacity": 1,
          "fill-extrusion-vertical-gradient": false,
        },
      },
      {
        id: "place-labels",
        type: "symbol",
        source: "openmaptiles",
        "source-layer": "place",
        layout: { "text-field": ["get", "name"], "text-font": ["Noto Sans Regular"], "text-size": 13 },
        paint: { "text-color": "#ffffff", "text-halo-color": "rgba(0,0,0,0.7)", "text-halo-width": 1.2 },
      },
    ],
  };
}

function satelliteImagery(): { tiles: string[]; attribution: string; tileSize: number } {
  return MAPTILER_KEY
    ? {
        tileSize: 512,
        tiles: [`https://api.maptiler.com/tiles/satellite-v2/{z}/{x}/{y}.jpg?key=${MAPTILER_KEY}`],
        attribution: "© MapTiler © Maxar",
      }
    : {
        tileSize: 256,
        tiles: ["https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}"],
        attribution: "Imagery © Esri, Maxar, Earthstar Geographics, and the GIS User Community",
      };
}

export function styleFor(look: MapLook): string | maplibregl.StyleSpecification {
  if (look === "satellite") return satelliteStyle();
  if (look === "light")
    return MAPTILER_KEY
      ? `https://api.maptiler.com/maps/dataviz/style.json?key=${MAPTILER_KEY}`
      : `${OPENFREEMAP}/styles/positron`;
  return (
    import.meta.env.VITE_MAP_STYLE ??
    (MAPTILER_KEY
      ? `https://api.maptiler.com/maps/streets-v2/style.json?key=${MAPTILER_KEY}`
      : `${OPENFREEMAP}/styles/liberty`)
  );
}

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

import { liveWind } from "./weather";
export { liveWind };

/** The map, shown full screen. Created once and reused for picking and flying. */
export function createWorldMap(
  container: HTMLElement,
  center: Place = featuredPlaces[0]!,
  options: { lowQuality?: boolean; look?: MapLook } = {},
): maplibregl.Map {
  const map = new maplibregl.Map({
    container,
    // Full Retina resolution costs 4× the pixels: cap it (the FPV picture is soft anyway).
    pixelRatio: Math.min(devicePixelRatio, options.lowQuality ? 1 : 1.5),
    style: styleFor(options.look ?? "satellite"),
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
    enableTerrain(map);
  });
  // Roof colours from the imagery (does nothing on the other looks).
  painters.set(map, createRoofPainter(map, satelliteImagery().tiles[0]!));
  return map;
}

const painters = new WeakMap<maplibregl.Map, RoofPainter>();

/**
 * Real terrain (and a sky) on a map: call after each style load. Drawn from the same zoom-14 tiles the physics
 * uses, so what you see is what you hit, and half the terrain detail of zoom 15 to draw.
 */
export function enableTerrain(map: maplibregl.Map) {
  if (!map.getSource("dem")) {
    map.addSource("dem", { type: "raster-dem", tiles: [DEM_URL], tileSize: 256, maxzoom: 14, encoding: "terrarium" });
  }
  map.setTerrain({ source: "dem", exaggeration: 1 });
  map.setSky?.({
    "sky-color": "#88b7e8",
    "horizon-color": "#d6e6f5",
    "fog-color": "#d6e6f5",
    "sky-horizon-blend": 0.6,
  });
}

/** Roof colours for any satellite map. */
export const paintRoofs = (map: maplibregl.Map) => {
  const p = createRoofPainter(map, satelliteImagery().tiles[0]!);
  painters.set(map, p);
  return p;
};

/** Style layers that hold 3D buildings, if the style has any. */
function buildingLayers(map: maplibregl.Map): string[] {
  // The coloured roofs are a copy of the same buildings: collide with the originals only.
  return (map.getStyle()?.layers ?? [])
    .filter((l) => l.type === "fill-extrusion" && l.id !== ROOFS_LAYER)
    .map((l) => l.id);
}

/**
 * Lighten the map for flying: every 3D building within `radius` metres, only tall ones (20 m+) out to 2.5× that,
 * roof caps only close by, and labels hidden (they're re-placed every frame as the camera moves). Returns an
 * update function to call with the drone's position, and a restore function.
 */
export function lightenMap(map: maplibregl.Map, radius: number | null) {
  const layers = map.getStyle()?.layers ?? [];
  const extrusions = layers
    .filter((l) => l.type === "fill-extrusion")
    .map((l) => {
      const filter = map.getFilter(l.id);
      // Styles may use legacy filter syntax, which can't be mixed with expressions: convert it first.
      return { id: l.id, filter, expression: filter ? (convertFilter(filter) as unknown[]) : null };
    });
  const symbols = layers
    .filter((l) => l.type === "symbol" && map.getLayoutProperty(l.id, "visibility") !== "none")
    .map((l) => l.id);
  for (const id of symbols) map.setLayoutProperty(id, "visibility", "none");
  let centre: [number, number] | null = null;
  let supported = radius !== null;
  const update = (lng: number, lat: number) => {
    if (!supported || radius === null) return;
    // Re-filter only after moving a quarter of the radius (re-filtering re-lays out the building tiles).
    if (centre) {
      const dx = (lng - centre[0]) * 111_320 * Math.cos((lat * Math.PI) / 180);
      const dy = (lat - centre[1]) * 110_540;
      if (Math.hypot(dx, dy) < radius / 4) return;
    }
    centre = [lng, lat];
    // Every building nearby; further out (to 2.5× the distance) only tall ones, which make the skyline.
    const distance = ["distance", { type: "Point", coordinates: centre }];
    const height = ["coalesce", ["get", "render_height"], ["get", "height"], 0];
    const near = ["any", ["<", distance, radius], ["all", ["<", distance, radius * 2.5], [">=", height, 20]]];
    try {
      for (const e of extrusions)
        map.setFilter(e.id, (e.expression ? ["all", e.expression, near] : near) as maplibregl.FilterSpecification);
    } catch (err) {
      // An older map library without the `distance` expression: draw everything.
      console.warn("Building distance filter unsupported", err);
      supported = false;
      for (const e of extrusions) map.setFilter(e.id, e.filter ?? null);
    }
  };
  // Roof caps only close by while flying.
  const painter = painters.get(map);
  painter?.setRange(FLYING_ROOFS.radius, FLYING_ROOFS.max);
  const restore = () => {
    for (const e of extrusions) if (map.getLayer(e.id)) map.setFilter(e.id, e.filter ?? null);
    for (const id of symbols) if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", "visible");
    painter?.setRange();
  };
  return { update, restore };
}

/** Building draw distance choices (metres; null = everything the map loads). */
export const buildingDistances = { near: 350, medium: 700, far: null } as const;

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
    // Only nearby buildings need to be solid.
    radius: 400,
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

  const lighter = lightenMap(map, buildingDistances[settings.buildingDistance]);
  lighter.update(place.lng, place.lat);
  const layer: ThreeLayer = createThreeLayer({ drone, frame, droneScale: 1.5 });
  map.addLayer(layer);
  const views = ["fpv", "chase", "los"] as const;
  const flight = attachMapLibre(drone, map, { frame, view: settings.view === "los" ? "los" : settings.view });
  const osd: Osd = createOsd(host);
  const perf = createPerfMeter(host);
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
      perf.begin("physics");
      drone.step(dt);
      perf.end("physics");
      const r = Boolean(drone.lastInputFrame.switches.reset);
      if (r && !resetWas) drone.reset();
      resetWas = r;
      perf.begin("camera");
      flight.update();
      const [lng, lat] = flight.geoPosition();
      lighter.update(lng, lat);
      perf.end("camera");
      layer.setDroneVisible(flight.view !== "fpv");
      audio.update();
      if (settings.osd) osd.update(drone.state, {});
      perf.frame(now);
    },
    cycleView() {
      flight.setView(views[(views.indexOf(flight.view as (typeof views)[number]) + 1) % views.length]!);
    },
    reset() {
      drone.reset();
    },
    dispose() {
      flight.detach();
      lighter.restore();
      solid.dispose();
      if (map.getLayer(layer.id)) map.removeLayer(layer.id);
      osd.dispose();
      perf.dispose();
      audio.dispose();
      pilot.dispose();
      drone.dispose();
    },
  };
}
