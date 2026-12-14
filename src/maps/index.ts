import { field } from "./field";
import { yard } from "./yard";
import type { MapLayout } from "./layout";

export const maps: MapLayout[] = [field, yard];

export function getMap(id: string): MapLayout | undefined {
  return maps.find((m) => m.id === id);
}

export function getCourse(mapId: string, courseName: string) {
  return getMap(mapId)?.courses.find((c) => c.name === courseName);
}

/** A stable id for a course's leaderboard. */
export const courseKey = (mapId: string, courseName: string) =>
  `${mapId}/${courseName.toLowerCase().replace(/\s+/g, "-")}`;

export * from "./layout";

/** Find a course by its URL slug ("meadow-loop"). */
export function findCourse(mapId: string, slug: string) {
  return getMap(mapId)?.courses.find((c) => c.name.toLowerCase().replace(/\s+/g, "-") === slug);
}
