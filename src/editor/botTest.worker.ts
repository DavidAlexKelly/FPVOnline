/// <reference lib="webworker" />
/** Bot test off the main thread: fly the track with the autopilot (a fast, clean bot and a club-level one). */
import { testCourse, type CourseTest } from "@fpvdronejs/core/autopilot";
import type { ColliderData } from "@fpvdronejs/core/collide";
import { buildTrackWorld, type Track } from "../tracks";

export interface BotTestRequest {
  track: Track;
  baked?: ColliderData;
}

export interface BotTestResult {
  fast: CourseTest;
  club: CourseTest;
  error?: string;
}

self.onmessage = (e: MessageEvent<BotTestRequest>) => {
  try {
    const { track, baked } = e.data;
    const { world } = buildTrackWorld(track, baked);
    const fast = testCourse(track.course, { world, speed: 15, skill: 1, laps: 1 });
    const club = testCourse(track.course, { world, speed: 15, skill: 0.6, laps: 1, ghostRate: 0 });
    (self as unknown as Worker).postMessage({ fast, club } satisfies BotTestResult);
  } catch (err) {
    (self as unknown as Worker).postMessage({ error: (err as Error).message });
  }
};
