/**
 * Baking a real-world track's world: the terrain and buildings around the course, saved with the track so runs on
 * it fly (and verify) in exactly the same world on every machine.
 */
import type maplibregl from "maplibre-gl";
import type * as GeoJSON from "geojson";
import { bakeArea, encodeColliders, type ColliderData } from "@fpvdronejs/core/collide";
import type { DemTileWorld, LocalFrame } from "@fpvdronejs/core/maplibre";
import { replayHash } from "@fpvdronejs/core/race";
import { LIMITS, type Track } from "../tracks";

/** Margin around the course that's baked, metres. */
export const BAKE_MARGIN = 150;

export function courseBounds(track: Track): { min: [number, number]; max: [number, number] } {
  const pts = [
    track.course.start.position,
    ...track.course.gates.map((g) => g.position),
    ...track.props.map((p) => p.at),
  ];
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return {
    min: [Math.floor(Math.min(...xs) - BAKE_MARGIN), Math.floor(Math.min(...ys) - BAKE_MARGIN)],
    max: [Math.ceil(Math.max(...xs) + BAKE_MARGIN), Math.ceil(Math.max(...ys) + BAKE_MARGIN)],
  };
}

/** The baked world no longer covers the course (or was never made). */
export function bakeIsStale(track: Track): boolean {
  if (track.base.kind !== "real") return false;
  if (!track.base.world) return true;
  const want = courseBounds(track);
  const have = track.base.area;
  return (
    want.min[0] < have.min[0] || want.min[1] < have.min[1] || want.max[0] > have.max[0] || want.max[1] > have.max[1]
  );
}

export interface Baked {
  id: string;
  data: ColliderData;
  bytes: Uint8Array;
  area: { min: [number, number]; max: [number, number] };
  buildings: number;
}

/** Bake the area around a track from the live map: waits for its terrain and building tiles to load. */
export async function bakeTrack(
  track: Track,
  map: maplibregl.Map,
  frame: LocalFrame,
  dem: DemTileWorld,
): Promise<Baked> {
  const area = courseBounds(track);
  const w = area.max[0] - area.min[0];
  const h = area.max[1] - area.min[1];
  if (w > LIMITS.realArea || h > LIMITS.realArea) {
    throw new Error(`The track spans ${Math.round(w)} × ${Math.round(h)} m: keep it within ${LIMITS.realArea} m.`);
  }
  const cx = (area.min[0] + area.max[0]) / 2;
  const cy = (area.min[1] + area.max[1]) / 2;
  await dem.ready(cx, cy, Math.hypot(w, h) / 2 + 50);
  // Show the whole area at a zoom where building tiles exist, and wait for them.
  const sw = frame.toGeo(area.min[0], area.min[1]);
  const ne = frame.toGeo(area.max[0], area.max[1]);
  const before = { center: map.getCenter(), zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing() };
  map.jumpTo({ pitch: 0, bearing: 0 });
  map.fitBounds(
    [
      [sw[0], sw[1]],
      [ne[0], ne[1]],
    ],
    { animate: false, maxZoom: 16 },
  );
  if (map.getZoom() < 14) map.jumpTo({ zoom: 14 });
  await new Promise<void>((resolve) => {
    const t = setTimeout(resolve, 8000);
    map.once("idle", () => {
      clearTimeout(t);
      resolve();
    });
  });
  const features = map.getSource("openmaptiles")
    ? map.querySourceFeatures("openmaptiles", { sourceLayer: "building" })
    : [];
  map.jumpTo(before);
  const baked = bakeArea({
    min: area.min,
    max: area.max,
    ground: dem,
    spacing: 4,
    features: unique(features.filter((f) => f.properties?.hide_3d !== true)),
    featureOptions: {
      project: frame,
      height: (f) => Number(f.properties?.render_height ?? 6) || 6,
      base: (f) => Number(f.properties?.render_min_height ?? 0) || 0,
      material: { restitution: 0.15, damage: 1.2 },
      userData: () => undefined,
    },
  });
  const bytes = encodeColliders(baked.data);
  return { id: replayHash(bytes), data: baked.data, bytes, area, buildings: baked.buildings };
}

/** The same building piece comes back from several tiles (neighbours, parent zooms): keep one of each. */
function unique<F extends { geometry: GeoJSON.Geometry; properties: Record<string, unknown> | null }>(
  features: F[],
): F[] {
  const seen = new Set<string>();
  return features.filter((f) => {
    const g = f.geometry;
    const ring = g.type === "Polygon" ? g.coordinates[0] : g.type === "MultiPolygon" ? g.coordinates[0]?.[0] : null;
    if (!ring?.length) return false;
    let x = 0;
    let y = 0;
    for (const p of ring) {
      x += p[0]!;
      y += p[1]!;
    }
    const key = `${(x / ring.length).toFixed(6)},${(y / ring.length).toFixed(6)},${String(f.properties?.render_height)}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
