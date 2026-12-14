/** The physics world (and, for maps and flat ground, the scene layout) of a track. Shared with the server. */
import { composeWorlds, flatWorld, type WorldProvider } from "@fpvdronejs/core";
import {
  createColliderWorld,
  deserializeColliders,
  gateColliders,
  type ColliderData,
  type ColliderWorld,
} from "@fpvdronejs/core/collide";
import { resolveCourse } from "@fpvdronejs/core/race";
import { weatherWind, withWind } from "@fpvdronejs/core/wind";
import { buildMapWorld, getMap, layoutColliders, type MapLayout } from "../maps";
import type { FlatGround, Track } from "./track";

const groundColours: Record<FlatGround, number> = { grass: 0x5c8a3e, tarmac: 0x4a4b4d, sand: 0xc9b27c, snow: 0xe8eef2 };

/** A map layout for a track on a hand-built map or flat ground (for the scene and the physics). */
export function trackLayout(track: Track): MapLayout {
  const base = track.base;
  if (base.kind === "map") {
    const map = getMap(base.mapId)!;
    return { ...map, props: [...map.props, ...track.props], ...(track.wind ? { wind: track.wind } : {}) };
  }
  if (base.kind === "flat") {
    const half = base.size / 2;
    // Corner flags mark the edge of the area.
    const corners = [
      [-half, -half],
      [half, -half],
      [half, half],
      [-half, half],
    ].map(([x, y]) => ({
      kind: "pole" as const,
      at: [x!, y!, 0] as [number, number, number],
      height: 3,
      color: 0xff7a3a,
    }));
    return {
      id: "flat",
      name: "Flat ground",
      blurb: "",
      extent: half,
      groundColor: groundColours[base.ground],
      sky: {
        top: 0x5d9be0,
        horizon: 0xcfe3f5,
        ground: groundColours[base.ground],
        fog: [base.size * 0.6, base.size * 3],
        sun: { elevation: 50, bearing: 210, intensity: 2.2 },
      },
      wind: track.wind ?? { speed: 0, from: 0, turbulence: "none" },
      props: [...corners, ...track.props],
      spawns: [{ name: "Start", position: track.course.start.position, yaw: 0 }],
      courses: [],
    };
  }
  throw new Error("Real-world tracks have no map layout");
}

export interface TrackWorld {
  world: WorldProvider;
  colliders: ColliderWorld;
}

/**
 * The world a track is flown in. Real-world tracks need their baked world (terrain and buildings saved when the
 * track was made): pass its collider data.
 */
export function buildTrackWorld(track: Track, baked?: ColliderData): TrackWorld {
  if (track.base.kind !== "real") {
    return buildMapWorld(trackLayout(track), { course: track.course, wind: track.wind });
  }
  if (!baked) throw new Error("This track needs its baked world");
  const colliders = deserializeColliders(baked, createColliderWorld());
  const ground = (x: number, y: number) => colliders.groundHeight(x, y) ?? 0;
  // Obstacles (heights already absolute) and solid gates standing on the terrain.
  layoutColliders({ props: track.props } as MapLayout, undefined, colliders);
  for (const g of resolveCourse(track.course).gates)
    gateColliders(colliders, g, { legs: true, ground: ground(g.position[0], g.position[1]) });
  // Below the baked area's lowest point, flat ground, so nothing falls for ever outside it.
  const heights = baked.colliders.find((c) => c.shape.type === "heightfield")?.shape;
  let lowest = 0;
  if (heights && heights.type === "heightfield") {
    lowest = Infinity;
    for (let i = 0; i < heights.heights.length; i++) lowest = Math.min(lowest, heights.heights[i]!);
  }
  const solid = composeWorlds(colliders, flatWorld(lowest - 1));
  if (!track.wind) return { world: solid, colliders };
  return { world: withWind(solid, weatherWind({ ...track.wind, ground })), colliders };
}
