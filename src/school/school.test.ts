import { describe, expect, it } from "vitest";
import { createDrone } from "@fpvdronejs/core";
import { createAutopilot } from "@fpvdronejs/core/autopilot";
import { createAssist } from "@fpvdronejs/core/assist";
import { createChallenge } from "@fpvdronejs/core/challenge";
import { resolveCourse } from "@fpvdronejs/core/race";
import { allChallenges, nextChallenge, school, stageUnlocked } from "./school";
import { buildMapWorld } from "../maps";
import { field } from "../maps/field";

describe("flight school", () => {
  it("every challenge builds, with unique ids, and spawns on clear ground", () => {
    const ids = new Set(allChallenges.map((c) => c.id));
    expect(ids.size).toBe(allChallenges.length);
    for (const c of allChallenges) {
      expect(c.objectives().length).toBeGreaterThan(0);
      const { world } = buildMapWorld(field, c.course ? { course: c.course } : {});
      const near = world.query!([c.spawn.position[0], c.spawn.position[1], 0.3], 0.4);
      expect(near.filter((o) => o.collider.solid !== false && o.distance < 0)).toEqual([]);
    }
  });

  it("progress unlocks stages in order and suggests the next challenge", () => {
    expect(stageUnlocked(0, {})).toBe(true);
    expect(stageUnlocked(1, {})).toBe(false);
    const stage1 = Object.fromEntries(school[0]!.challenges.map((c) => [c.id, 1]));
    expect(stageUnlocked(1, stage1)).toBe(true);
    expect(nextChallenge(stage1)?.id).toBe(school[1]!.challenges[0]!.id);
  });

  it("the velocity-mode stage can be flown with assisted waypoints", () => {
    const v1 = allChallenges.find((c) => c.id === "v1")!;
    const d = createDrone({ world: buildMapWorld(field, { wind: null }).world, spawn: v1.spawn });
    const assist = createAssist(d, { sensors: "ideal" });
    const c = createChallenge(d, v1.objectives());
    let input = { roll: 0, pitch: 0, yaw: 0, throttle: 0, switches: { arm: true } };
    d.input = { read: () => input };
    for (let i = 0; i < 50; i++) d.step(0.001);
    input = { ...input, throttle: 0.5 };
    assist.setWaypoints([
      { position: [10, 18, 3] },
      { position: [10, 30, 3] },
      { position: [20, 22, 4] },
      { position: [10, 18, 1.5], hold: 3 },
    ]);
    let reached = -1;
    assist.on("waypoint", (e) => (reached = e.index));
    d.setMode("waypoints");
    for (let i = 0; i < 40_000 && reached < 3; i++) d.step(0.001);
    for (let i = 0; i < 2500; i++) d.step(0.001);
    expect(c.state.objectives[0]!.status).toBe("done");
    expect(c.state.objectives[1]!.status).toBe("done");
    d.setMode("land");
    for (let i = 0; i < 30_000 && c.state.status === "running"; i++) d.step(0.001);
    expect(c.state.status).toBe("passed");
  });

  it("the gate challenges and the graduation lap can be flown by a careful bot", () => {
    for (const id of ["g1", "r5"]) {
      const ch = allChallenges.find((c) => c.id === id)!;
      const course = ch.course!;
      const d = createDrone({ world: buildMapWorld(field, { course, wind: null }).world, spawn: ch.spawn });
      const objectives = ch.objectives();
      const c = createChallenge(d, objectives, { startOn: ch.startOn ?? "arm" });
      d.setMode(ch.flightMode === "angle" ? "acro" : ch.flightMode);
      const gates = resolveCourse(course).gates;
      d.input = createAutopilot(d, {
        gates: id === "r5" ? [...gates, gates[0]!] : gates,
        speed: id === "r5" ? 10 : 6,
        ...(id === "r5" ? {} : { maxTilt: 40 }),
        loop: false,
      });
      for (let i = 0; i < 120_000 && c.state.status !== "passed" && c.state.status !== "failed"; i++) d.step(0.001);
      expect([id, c.state.status, c.state.reason]).toEqual([id, "passed", undefined]);
    }
  });
});
