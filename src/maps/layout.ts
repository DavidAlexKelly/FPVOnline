/**
 * Maps as plain data. A layout lists props (trees, buildings, containers…), spawn points, courses and the wind.
 * The same layout builds the physics world (here, with no rendering, so the leaderboard server can re-fly runs in
 * exactly the world they were flown in) and the 3D scene (see `scene.ts`).
 */
import { composeWorlds, flatWorld, quat as Q } from "@fpvdronejs/core";
import type { Material, Spawn, Vec3, WorldProvider } from "@fpvdronejs/core";
import { box, createColliderWorld, cylinder, sphere, type ColliderWorld } from "@fpvdronejs/core/collide";
import { resolveCourse, type Course, type Gate } from "@fpvdronejs/core/race";
import { shelter, weatherWind, withWind, type WeatherOptions } from "@fpvdronejs/core/wind";

export type Prop =
  /** A broadleaf tree: trunk and a round crown. */
  | { kind: "tree"; at: Vec3; height: number; crown: number }
  /** A conifer: trunk and a cone. */
  | { kind: "pine"; at: Vec3; height: number; radius: number }
  /** A bush: soft, slows the drone but doesn't stop it. */
  | { kind: "bush"; at: Vec3; radius: number }
  | { kind: "rock"; at: Vec3; radius: number }
  /** A box: buildings, walls, crates, containers, slabs. `at` is the centre of its base. */
  | { kind: "box"; at: Vec3; size: Vec3; yaw?: number; color: number; material?: Material; look?: BoxLook }
  /** An upright cylinder: tanks, pillars, silos. `at` is the centre of its base. */
  | { kind: "cylinder"; at: Vec3; radius: number; height: number; color: number }
  /** A landing pad (flat marker, not solid). */
  | { kind: "pad"; at: Vec3; radius: number; color?: number }
  /** A flat patch of colour on the ground: paths, water, concrete. Not solid. */
  | { kind: "patch"; at: Vec3; size: [number, number]; yaw?: number; color: number; shine?: boolean };

export type BoxLook = "plain" | "container" | "building" | "concrete" | "crate";

export interface SkyLook {
  top: number;
  horizon: number;
  ground: number;
  fog: [near: number, far: number];
  /** Sun direction: elevation and bearing (from north, clockwise), degrees. */
  sun: { elevation: number; bearing: number; intensity: number };
}

export interface MapLayout {
  id: string;
  name: string;
  blurb: string;
  /** Half-size of the playable area, m (the ground extends further). */
  extent: number;
  groundColor: number;
  sky: SkyLook;
  /** Default wind (always used for leaderboard runs). */
  wind: WeatherOptions;
  /** Sheltering of wind by solid props (costs a little performance). */
  windShelter?: boolean;
  props: Prop[];
  spawns: (Spawn & { name: string })[];
  courses: Course[];
}

const deg = Math.PI / 180;

/** Material per prop kind: wood and leaves are softer than concrete. */
const materials = {
  bark: { restitution: 0.15, friction: 0.5, damage: 1 },
  leaves: { restitution: 0.05, friction: 0.8, damage: 0.4 },
  rock: { restitution: 0.25, friction: 0.4, damage: 1.3 },
  gate: { restitution: 0.3, friction: 0.3, damage: 0.6 },
  foliage: { soft: 0.6, damage: 0 },
} satisfies Record<string, Material>;

/** Gates that aren't tilted stand on legs. */
export const isUpright = (gate: Gate) => Q.rotate([0, 0, 0], gate.rotation, [0, 0, 1])[2] > 0.999;

/** Colliders for a gate's frame, matching the meshes `createGateMesh` draws. */
function addGateFrame(world: ColliderWorld, gate: Gate) {
  const [w, h] = gate.size;
  const t = 0.12;
  const part = (shape: Parameters<ColliderWorld["add"]>[0], local: Vec3) => {
    const p = Q.rotate([0, 0, 0], gate.rotation, local);
    world.add(shape, {
      position: [gate.position[0] + p[0], gate.position[1] + p[1], gate.position[2] + p[2]],
      quaternion: gate.rotation,
      id: `gate:${gate.id}`,
      material: materials.gate,
    });
  };
  if (gate.shape === "flag") {
    // A pole at the gate position.
    world.add(cylinder(0.05, h / 2), {
      position: [gate.position[0], gate.position[1], gate.position[2] + h / 2],
      id: `gate:${gate.id}`,
      material: materials.gate,
    });
    return;
  }
  if (gate.shape === "round") {
    // A ring of short bars around the opening.
    const n = 16;
    const r = w / 2;
    const seg = (2 * Math.PI * r) / n;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 2 * Math.PI;
      const local: Vec3 = [Math.cos(a) * r, 0, Math.sin(a) * r];
      const p = Q.rotate([0, 0, 0], gate.rotation, local);
      const spin = Q.multiply(Q.quat(), gate.rotation, Q.fromAxisAngle(Q.quat(), [0, 1, 0], -a));
      world.add(box([t, t, seg / 2 + 0.02]), {
        position: [gate.position[0] + p[0], gate.position[1] + p[1], gate.position[2] + p[2]],
        quaternion: spin,
        id: `gate:${gate.id}`,
        material: materials.gate,
      });
    }
    return;
  }
  part(box([w / 2 + t, t / 2, t / 2]), [0, 0, h / 2 + t / 2]);
  part(box([w / 2 + t, t / 2, t / 2]), [0, 0, -h / 2 - t / 2]);
  part(box([t / 2, t / 2, h / 2]), [w / 2 + t / 2, 0, 0]);
  part(box([t / 2, t / 2, h / 2]), [-w / 2 - t / 2, 0, 0]);
  // Legs down to the ground, so gates stand on something.
  const bottom = gate.position[2] - h / 2 - t;
  if (bottom > 0.05 && isUpright(gate)) {
    for (const side of [-1, 1]) {
      const local: Vec3 = [side * (w / 2 + t / 2), 0, 0];
      const p = Q.rotate([0, 0, 0], gate.rotation, local);
      world.add(cylinder(0.04, bottom / 2), {
        position: [gate.position[0] + p[0], gate.position[1] + p[1], bottom / 2],
        id: `gate:${gate.id}`,
        material: materials.gate,
      });
    }
  }
}

/** Solid and soft colliders for a layout's props (and, optionally, a course's gate frames). */
export function layoutColliders(layout: MapLayout, course?: Course): ColliderWorld {
  const world = createColliderWorld();
  for (const p of layout.props) {
    switch (p.kind) {
      case "tree": {
        const trunk = p.height * 0.45;
        world.add(cylinder(0.18, trunk / 2), {
          position: [p.at[0], p.at[1], p.at[2] + trunk / 2],
          material: materials.bark,
          id: "tree",
        });
        world.add(sphere(p.crown), {
          position: [p.at[0], p.at[1], p.at[2] + p.height - p.crown],
          material: materials.leaves,
          id: "tree",
        });
        break;
      }
      case "pine": {
        // A cone, as a stack of shrinking cylinders.
        world.add(cylinder(0.15, p.height * 0.15), {
          position: [p.at[0], p.at[1], p.at[2] + p.height * 0.15],
          material: materials.bark,
          id: "tree",
        });
        const steps = 3;
        for (let i = 0; i < steps; i++) {
          const z0 = p.height * (0.25 + (0.75 * i) / steps);
          const hh = (p.height * 0.75) / steps / 2;
          const r = p.radius * (1 - (i + 0.5) / steps) + 0.15;
          world.add(cylinder(r, hh), {
            position: [p.at[0], p.at[1], p.at[2] + z0 + hh],
            material: materials.leaves,
            id: "tree",
          });
        }
        break;
      }
      case "bush":
        world.add(sphere(p.radius), {
          position: [p.at[0], p.at[1], p.at[2] + p.radius * 0.6],
          solid: false,
          material: materials.foliage,
          id: "bush",
        });
        break;
      case "rock":
        world.add(sphere(p.radius), {
          position: [p.at[0], p.at[1], p.at[2] + p.radius * 0.35],
          material: materials.rock,
          id: "rock",
        });
        break;
      case "box":
        world.add(box([p.size[0] / 2, p.size[1] / 2, p.size[2] / 2]), {
          position: [p.at[0], p.at[1], p.at[2] + p.size[2] / 2],
          quaternion: Q.fromYaw(Q.quat(), (p.yaw ?? 0) * deg),
          ...(p.material ? { material: p.material } : {}),
          id: p.look ?? "box",
        });
        break;
      case "cylinder":
        world.add(cylinder(p.radius, p.height / 2), {
          position: [p.at[0], p.at[1], p.at[2] + p.height / 2],
          id: "cylinder",
        });
        break;
      case "pad":
      case "patch":
        break;
    }
  }
  if (course) for (const g of resolveCourse(course).gates) addGateFrame(world, g);
  return world;
}

export interface MapWorld {
  world: WorldProvider;
  colliders: ColliderWorld;
}

/**
 * The physics world for a layout: flat ground, its props, the course's gate frames, and wind. Pass `wind` to
 * override the map's default (live weather); leaderboard runs always use the default.
 */
export function buildMapWorld(
  layout: MapLayout,
  options: { course?: Course; wind?: WeatherOptions | null } = {},
): MapWorld {
  const colliders = layoutColliders(layout, options.course);
  const solid = composeWorlds(flatWorld(0), colliders);
  const weather = options.wind === undefined ? layout.wind : options.wind;
  if (!weather) return { world: solid, colliders };
  let field = weatherWind(weather);
  if (layout.windShelter) field = shelter(field, solid, { reach: 25 });
  return { world: withWind(solid, field), colliders };
}

export const yawFromHeading = (heading: number) => -heading * deg;
