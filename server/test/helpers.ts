import { resolveCourse, type Course } from "@fpvdronejs/core/race";

export function startSpawnOf(course: Course) {
  const r = resolveCourse(course);
  return { position: r.start.position, yaw: r.start.yaw };
}
