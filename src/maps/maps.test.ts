import { describe, expect, it } from "vitest";
import { createBotPack } from "@fpvdronejs/core/autopilot";
import { createDrone } from "@fpvdronejs/core";
import { createRace } from "@fpvdronejs/core/race";
import { createAutopilot } from "@fpvdronejs/core/autopilot";
import { buildMapWorld, maps } from "./index";

describe("maps", () => {
  for (const map of maps) {
    for (const course of map.courses) {
      it(`${map.name} · ${course.name}: a good bot finishes without hitting anything`, () => {
        const { world } = buildMapWorld(map, { course });
        const drone = createDrone({ world });
        const race = createRace(drone, course);
        drone.input = createAutopilot(drone, { gates: race.gates, speed: 13, skill: 1 });
        const hits: string[] = [];
        drone.on("collision", (e) => hits.push(String(e.collider?.id)));
        drone.on("crash", (e) => hits.push(`crash:${String(e.collider?.id)}`));
        race.restart();
        for (let i = 0; i < 240_000 && race.state.status !== "finished"; i++) drone.step(0.001);
        expect(hits).toEqual([]);
        expect(race.state.missed).toBe(0);
        expect(race.state.status).toBe("finished");
      });
    }
    it(`${map.name}: spawns are clear of obstacles`, () => {
      const { world } = buildMapWorld(map);
      for (const s of map.spawns) {
        const near =
          world.query?.(s.position.map((v, k) => (k === 2 ? v + 0.3 : v)) as [number, number, number], 0.3) ?? [];
        expect(near.filter((o) => o.collider.solid !== false && o.distance < 0)).toEqual([]);
      }
    });
  }

  it("a bot pack can race every course", () => {
    for (const map of maps) {
      for (const course of map.courses) {
        const { world } = buildMapWorld(map, { course });
        const pack = createBotPack(course, 3, { skill: [0.5, 0.9], drone: { world }, seed: 2 });
        for (let t = 0; t < 120 && !pack.bots.some((b) => b.race.state.status === "finished"); t += 1 / 30)
          pack.step(1 / 30);
        expect(pack.bots.some((b) => b.race.state.status === "finished")).toBe(true);
      }
    }
  });
});
