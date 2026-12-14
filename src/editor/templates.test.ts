import { describe, expect, it } from "vitest";
import { testCourse } from "@fpvdronejs/core/autopilot";
import { checkCourse } from "@fpvdronejs/core/race";
import { templates } from "./templates";
import { buildTrackWorld, validateTrack } from "../tracks";

describe("track templates", () => {
  for (const tpl of templates) {
    it(`${tpl.name} is valid, clean and a bot can fly it`, () => {
      const t = tpl.make({ name: "Test", pilotId: "abcdef0123456789" });
      expect(validateTrack(t)).toEqual([]);
      const { world } = buildTrackWorld(t);
      expect(checkCourse(t.course, world).filter((i) => i.level === "error")).toEqual([]);
      const run = testCourse(t.course, { world, speed: 12, laps: 1 });
      expect([run.finished, run.missed, run.collisions.filter((c) => c.crash).length]).toEqual([true, [], 0]);
    });
  }
});
