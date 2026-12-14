/**
 * Tracks: a course (gates), extra obstacles and the wind, on a base (a hand-built map, flat ground or a real-world
 * spot). One format for the built-in courses and for tracks players make. Pure data: shared with the server.
 */
import { PHYSICS_VERSION } from "@fpvdronejs/core";
import { validateCourse, type Course } from "@fpvdronejs/core/race";
import type { WeatherOptions } from "@fpvdronejs/core/wind";
import { getMap, maps, type Prop } from "../maps";
import { slugify } from "./slug";

export type FlatGround = "grass" | "tarmac" | "sand" | "snow";

export type TrackBase =
  | { kind: "map"; mapId: string }
  | { kind: "flat"; size: number; ground: FlatGround }
  | {
      kind: "real";
      origin: { lng: number; lat: number };
      look: "satellite" | "streets" | "light";
      world: string;
      area: { min: [number, number]; max: [number, number] };
    };

export interface Track {
  format: 1;
  /** Built-in: "<map>/<course-slug>". Local drafts: "draft-<random>". Published: the content hash. */
  id: string;
  name: string;
  author: { name: string; pilotId: string };
  created: string;
  description?: string;
  base: TrackBase;
  /** fpvjs course, in local metres around the base's origin. */
  course: Course;
  /** Extra obstacles. On real-world tracks their `at` heights are absolute (ground included). */
  props: Prop[];
  /** null: still air. */
  wind: WeatherOptions | null;
  physics: number;
  thumbnail?: string;
  /** Published tracks made by editing another: its id. */
  parent?: string;
}

export const LIMITS = {
  gates: 60,
  props: 400,
  nameLength: 40,
  descriptionLength: 280,
  flatSize: [100, 1000] as [number, number],
  /** Real-world area edge, m. */
  realArea: 2000,
};

/** The built-in courses, as tracks. Their ids are the leaderboard keys they always had. */
export const builtinTracks: Track[] = maps.flatMap((m) =>
  m.courses.map((course): Track => ({
    format: 1,
    id: `${m.id}/${slugify(course.name)}`,
    name: course.name,
    author: { name: "FPVOnline", pilotId: "builtin" },
    created: "2026-12-14",
    ...(course.description ? { description: course.description } : {}),
    base: { kind: "map", mapId: m.id },
    course,
    props: [],
    wind: m.wind,
    physics: PHYSICS_VERSION,
  })),
);

export const getBuiltinTrack = (id: string) => builtinTracks.find((t) => t.id === id);

export interface TrackProblem {
  path: string;
  message: string;
}

const finite = (v: unknown) => typeof v === "number" && Number.isFinite(v);
const vec3 = (v: unknown) => Array.isArray(v) && v.length === 3 && v.every(finite);

/** Structural checks and limits (not "is it flyable": that's `checkCourse` / `testCourse`). */
export function validateTrack(t: unknown): TrackProblem[] {
  const out: TrackProblem[] = [];
  const add = (path: string, message: string) => out.push({ path, message });
  if (!t || typeof t !== "object") return [{ path: "", message: "not a track" }];
  const track = t as Partial<Track>;
  if (track.format !== 1) add("format", "unsupported track format");
  if (typeof track.name !== "string" || !track.name.trim() || track.name.length > LIMITS.nameLength)
    add("name", `name must be 1–${LIMITS.nameLength} characters`);
  if (
    track.description !== undefined &&
    (typeof track.description !== "string" || track.description.length > LIMITS.descriptionLength)
  )
    add("description", "description too long");
  const base = track.base;
  if (!base || typeof base !== "object") add("base", "missing base");
  else if (base.kind === "map") {
    if (!getMap(base.mapId)) add("base.mapId", "unknown map");
  } else if (base.kind === "flat") {
    if (!finite(base.size) || base.size < LIMITS.flatSize[0] || base.size > LIMITS.flatSize[1])
      add("base.size", "bad flat size");
    if (!["grass", "tarmac", "sand", "snow"].includes(base.ground)) add("base.ground", "bad ground");
  } else if (base.kind === "real") {
    if (!finite(base.origin?.lng) || !finite(base.origin?.lat) || Math.abs(base.origin.lat) > 85)
      add("base.origin", "bad origin");
    if (typeof base.world !== "string" || !base.world) add("base.world", "missing baked world");
    const a = base.area;
    if (
      !a ||
      !Array.isArray(a.min) ||
      !Array.isArray(a.max) ||
      a.max[0] - a.min[0] > LIMITS.realArea ||
      a.max[1] - a.min[1] > LIMITS.realArea
    )
      add("base.area", "area too large");
  } else add("base.kind", "unknown base");
  const course = track.course;
  if (!course) add("course", "missing course");
  else {
    if (course.space !== "local") add("course.space", "tracks use local coordinates");
    if (!Array.isArray(course.gates) || course.gates.length > LIMITS.gates)
      add("course.gates", `at most ${LIMITS.gates} gates`);
    else course.gates.forEach((g, i) => !vec3(g.position) && add(`course.gates.${i}`, "bad gate position"));
    if (!Number.isInteger(course.laps) || course.laps < 1 || course.laps > 10) add("course.laps", "laps must be 1–10");
    try {
      const v = validateCourse(course);
      for (const e of v) add("course", e);
    } catch (e) {
      add("course", (e as Error).message);
    }
  }
  if (!Array.isArray(track.props) || track.props.length > LIMITS.props)
    add("props", `at most ${LIMITS.props} obstacles`);
  else track.props.forEach((p, i) => !vec3(p?.at) && add(`props.${i}`, "bad obstacle position"));
  if (
    track.wind !== null &&
    track.wind !== undefined &&
    (!finite(track.wind.speed) || track.wind.speed < 0 || track.wind.speed > 20)
  )
    add("wind", "wind 0–20 m/s");
  return out;
}

/** A fresh, empty track on a base. */
export function newTrack(base: TrackBase, author: Track["author"], name = "New track"): Track {
  const start: [number, number, number] = [0, -10, 0];
  return {
    format: 1,
    id: `draft-${Math.random().toString(36).slice(2, 10)}`,
    name,
    author,
    created: new Date().toISOString(),
    base,
    course: { version: 1, name, space: "local", laps: 3, start: { position: start, heading: 0 }, gates: [] },
    props: [],
    wind: base.kind === "map" ? getMap(base.mapId)!.wind : null,
    physics: PHYSICS_VERSION,
  };
}

/** Leaderboard key for a track. */
export const trackBoardKey = (t: Pick<Track, "id">) => (t.id.includes("/") ? t.id : `track/${t.id}`);
