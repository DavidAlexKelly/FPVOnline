/**
 * Roof colours for the satellite map. MapLibre can't drape a photo over 3D buildings, so instead each nearby
 * building gets the colour of its own roof, read from the satellite imagery under its middle: slate grey, red
 * tiles, white flat tops. The work happens only when the view has moved somewhere new (a few tiles fetched and a
 * few thousand pixels read), never per frame.
 *
 * The colours go on a thin roof cap (a GeoJSON layer, `roofs-3d`) laid on top of the plain buildings, so every
 * building is always drawn (walls in the plain colour) even before or without its roof colour.
 */
import type maplibregl from "maplibre-gl";
import type { Feature, Geometry } from "geojson";

export const ROOFS_SOURCE = "roofs";
export const ROOFS_LAYER = "roofs-3d";
const BUILDINGS_LAYER = "building-3d";

/** Sample imagery at this zoom (about 1 m per pixel at UK latitudes). */
const ZOOM = 17;
/** Most buildings coloured at once, nearest first. */
const MAX_BUILDINGS = 8000;
/** While flying: roof caps only close by (far roofs are a few pixels; each cap is another extruded building). */
export const FLYING_ROOFS = { radius: 250, max: 2500 };
/** Roof cap thickness, metres. */
const CAP = 0.25;
/** Colour buildings within this distance of the view's centre, metres. */
const RADIUS = 900;

type Pixels = { data: Uint8ClampedArray; size: number } | null;

export interface RoofPainter {
  /** Paint roofs within `radius` metres, at most `max` buildings (defaults: 900 m, 8000). Repaints. */
  setRange(radius?: number, max?: number): void;
  /** Recolour around the map's centre if it has moved far enough (cheap to call often). */
  refresh(force?: boolean): void;
  dispose(): void;
}

const DEG = Math.PI / 180;

function tileFor(lng: number, lat: number, z: number): { x: number; y: number; px: number; py: number } {
  const n = 2 ** z;
  const fx = ((lng + 180) / 360) * n;
  const s = Math.sin(lat * DEG);
  const fy = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n;
  const x = Math.floor(fx);
  const y = Math.floor(fy);
  return { x, y, px: fx - x, py: fy - y };
}

/** Centre of a polygon's outer ring (average of its corners: good enough for a roof sample). */
function centreOf(geometry: Geometry): [number, number] | null {
  const ring =
    geometry.type === "Polygon"
      ? geometry.coordinates[0]
      : geometry.type === "MultiPolygon"
        ? geometry.coordinates[0]?.[0]
        : null;
  if (!ring || ring.length === 0) return null;
  let x = 0;
  let y = 0;
  const n =
    ring.length > 1 && ring[0]![0] === ring.at(-1)![0] && ring[0]![1] === ring.at(-1)![1]
      ? ring.length - 1
      : ring.length;
  for (let i = 0; i < n; i++) {
    x += ring[i]![0]!;
    y += ring[i]![1]!;
  }
  return [x / n, y / n];
}

/** A roof colour from imagery pixels: a 3×3 average, nudged towards mid grey so shadows and glare don't dominate. */
export function roofColour(pixels: Pixels, px: number, py: number): string {
  if (!pixels) return "#b3aea6";
  const { data, size } = pixels;
  const cx = Math.min(size - 2, Math.max(1, Math.round(px * size)));
  const cy = Math.min(size - 2, Math.max(1, Math.round(py * size)));
  let r = 0;
  let g = 0;
  let b = 0;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const i = ((cy + dy) * size + (cx + dx)) * 4;
      r += data[i]!;
      g += data[i + 1]!;
      b += data[i + 2]!;
    }
  }
  const mix = (v: number) => Math.round((v / 9) * 0.8 + 150 * 0.2);
  return `#${[mix(r), mix(g), mix(b)].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

/** Fetch an imagery tile and read its pixels (null if it can't be loaded or read). */
async function loadPixels(url: string): Promise<Pixels> {
  try {
    const res = await fetch(url, { mode: "cors" });
    if (!res.ok) return null;
    const bitmap = await createImageBitmap(await res.blob());
    const size = bitmap.width;
    const canvas =
      typeof OffscreenCanvas !== "undefined"
        ? new OffscreenCanvas(size, size)
        : Object.assign(document.createElement("canvas"), { width: size, height: size });
    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
    if (!ctx) return null;
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    return { data: ctx.getImageData(0, 0, size, size).data, size };
  } catch {
    return null;
  }
}

/** Paint roofs on a map whose style has the `roofs` source (the satellite look). */
export function createRoofPainter(
  map: maplibregl.Map,
  imageryTemplate: string,
  /** Where buildings come from (default: the style's OpenFreeMap vector tiles). */
  query: () => { geometry: Geometry; properties: Record<string, unknown> | null }[] = () =>
    map.querySourceFeatures("openmaptiles", { sourceLayer: "building" }),
): RoofPainter {
  const tiles = new Map<string, Promise<Pixels>>();
  let radius = RADIUS;
  let maxBuildings = MAX_BUILDINGS;
  let centre: [number, number] | null = null;
  let running = false;
  let pending = false;
  let lastRun = 0;
  let disposed = false;

  const tile = (x: number, y: number) => {
    const key = `${x}/${y}`;
    let p = tiles.get(key);
    if (!p) {
      p = loadPixels(imageryTemplate.replace("{z}", String(ZOOM)).replace("{x}", String(x)).replace("{y}", String(y)));
      tiles.set(key, p);
      // Keep the cache bounded (a few hundred tiles of 256² RGBA is ~60 MB at most).
      if (tiles.size > 300) tiles.delete(tiles.keys().next().value!);
    }
    return p;
  };

  async function paint(at: [number, number]) {
    const source = map.getSource(ROOFS_SOURCE) as maplibregl.GeoJSONSource | undefined;
    if (!source || !map.getLayer(BUILDINGS_LAYER)) return;
    const features = query();
    const kx = 111_320 * Math.cos(at[1] * DEG);
    const ky = 110_540;
    const near: { f: (typeof features)[number]; c: [number, number]; d: number }[] = [];
    // The same building comes back from several tiles (neighbours, parent zoom levels): keep one of each piece.
    const seen = new Set<string>();
    for (const f of features) {
      if (f.properties?.hide_3d === true) continue;
      const c = centreOf(f.geometry);
      if (!c) continue;
      const key = `${c[0].toFixed(5)},${c[1].toFixed(5)},${String(f.properties?.render_height ?? "")}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const d = Math.hypot((c[0] - at[0]) * kx, (c[1] - at[1]) * ky);
      if (d <= radius) near.push({ f, c, d });
    }
    near.sort((a, b) => a.d - b.d);
    near.length = Math.min(near.length, maxBuildings);
    const out: Feature[] = [];
    // Group by imagery tile so each tile is fetched once.
    const byTile = new Map<string, typeof near>();
    for (const n of near) {
      const t = tileFor(n.c[0], n.c[1], ZOOM);
      const key = `${t.x}/${t.y}`;
      (byTile.get(key) ?? byTile.set(key, []).get(key)!).push(n);
    }
    await Promise.all(
      [...byTile.entries()].map(async ([key, list]) => {
        const [x, y] = key.split("/").map(Number) as [number, number];
        const pixels = await tile(x, y);
        for (const n of list) {
          const t = tileFor(n.c[0], n.c[1], ZOOM);
          const top = Number(n.f.properties?.render_height ?? 6);
          out.push({
            type: "Feature",
            geometry: n.f.geometry,
            // A thin cap sitting just on the roof (above the plain building, so they never fight for the same pixels).
            properties: { roof: roofColour(pixels, t.px, t.py), base: top, top: top + CAP },
          });
        }
      }),
    );
    if (disposed || !map.getSource(ROOFS_SOURCE)) return;
    source.setData({ type: "FeatureCollection", features: out });
  }

  const refresh = (force = false) => {
    if (disposed || !map.getSource(ROOFS_SOURCE)) return;
    const c = map.getCenter();
    const now = performance.now();
    if (!force && centre) {
      const moved = Math.hypot((c.lng - centre[0]) * 111_320 * Math.cos(c.lat * DEG), (c.lat - centre[1]) * 110_540);
      if (moved < radius / 3 || now - lastRun < 1500) return;
    }
    if (running) {
      pending = true;
      return;
    }
    running = true;
    lastRun = now;
    centre = [c.lng, c.lat];
    void paint(centre).finally(() => {
      running = false;
      if (pending) {
        pending = false;
        refresh(true);
      }
    });
  };

  // New tiles arriving (the first view, or zooming in) also need painting.
  let settle: ReturnType<typeof setTimeout> | undefined;
  const onData = (e: maplibregl.MapSourceDataEvent) => {
    if (e.sourceId !== "openmaptiles" || !e.isSourceLoaded) return;
    clearTimeout(settle);
    settle = setTimeout(() => refresh(true), 300);
  };
  const onMove = () => refresh();
  const onStyle = () => {
    centre = null;
    tiles.clear();
  };
  map.on("sourcedata", onData);
  map.on("moveend", onMove);
  map.on("style.load", onStyle);

  return {
    refresh,
    setRange(r = RADIUS, max = MAX_BUILDINGS) {
      radius = r;
      maxBuildings = max;
      refresh(true);
    },
    dispose() {
      disposed = true;
      clearTimeout(settle);
      map.off("sourcedata", onData);
      map.off("moveend", onMove);
      map.off("style.load", onStyle);
    },
  };
}
