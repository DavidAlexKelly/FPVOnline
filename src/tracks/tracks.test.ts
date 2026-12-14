import { describe, expect, it } from "vitest";
import {
  builtinTracks,
  buildTrackWorld,
  decodeTrack,
  encodeTrack,
  newTrack,
  trackHash,
  validateTrack,
  type Track,
} from "./index";
import { bakeArea, createColliderWorld, encodeColliders, decodeColliders } from "@fpvdronejs/core/collide";
import { testCourse } from "@fpvdronejs/core/autopilot";

describe("tracks", () => {
  it("built-in courses are valid tracks with their old leaderboard ids", () => {
    expect(builtinTracks.map((t) => t.id)).toEqual(["field/meadow-loop", "field/tree-slalom", "yard/yard-loop"]);
    for (const t of builtinTracks) expect(validateTrack(t)).toEqual([]);
  });

  it("validation catches bad tracks", () => {
    const t = newTrack({ kind: "flat", size: 50, ground: "lava" as never }, { name: "x", pilotId: "y" });
    const paths = validateTrack(t).map((p) => p.path);
    expect(paths).toContain("base.size");
    expect(paths).toContain("base.ground");
    expect(validateTrack(null)).toHaveLength(1);
  });

  it("round-trips through a link and hashes by content", async () => {
    const t = builtinTracks[0]!;
    const code = await encodeTrack(t);
    expect(code).toMatch(/^[\w-]+$/);
    expect(code.length).toBeLessThan(1200);
    expect(await decodeTrack(code)).toEqual(t);
    const renamed: Track = { ...t, author: { name: "Someone", pilotId: "z" }, created: "2030-01-01" };
    expect(trackHash(renamed)).toBe(trackHash(t));
    expect(trackHash({ ...t, name: "Other" })).not.toBe(trackHash(t));
  });

  it("a real-world track flies in its baked world", () => {
    const ground = { groundHeight: (x: number, _y: number) => 30 + x * 0.05 };
    const building = {
      properties: { render_height: 20 },
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [60, -40],
            [80, -40],
            [80, -20],
            [60, -20],
            [60, -40],
          ],
        ],
      },
    };
    const baked = bakeArea({ min: [-150, -150], max: [150, 150], ground, spacing: 4, features: [building] });
    const data = decodeColliders(encodeColliders(baked.data));
    const g = (x: number, y: number) => ground.groundHeight(x, y);
    const track: Track = {
      ...newTrack(
        {
          kind: "real",
          origin: { lng: -0.1, lat: 51.5 },
          look: "satellite",
          world: "w1",
          area: { min: [-150, -150], max: [150, 150] },
        },
        { name: "t", pilotId: "p" },
      ),
      course: {
        version: 1,
        name: "Real",
        space: "local",
        laps: 1,
        start: { position: [0, -10, g(0, -10)], heading: 0 },
        gates: [
          { id: "start", shape: "finish", position: [0, 0, g(0, 0) + 2], heading: 0, size: [4, 2.6] },
          { id: "g1", position: [0, 50, g(0, 50) + 3], heading: 0, size: [2, 2] },
          { id: "g2", position: [40, 60, g(40, 60) + 3], heading: 135, size: [2, 2] },
          { id: "g3", position: [30, 10, g(30, 10) + 3], heading: 225, size: [2, 2] },
        ],
      },
    };
    const { world } = buildTrackWorld(track, data);
    expect(world.groundHeight(0, 0)).toBeCloseTo(30, 1);
    expect(world.raycast!([70, -30, 100], [0, 0, -1], 200)!.point[2]).toBeCloseTo(g(70, -30) + 20, 0);
    expect(() => buildTrackWorld(track)).toThrow();
    const run = testCourse(track.course, { world, speed: 10 });
    expect(run.finished).toBe(true);
    void createColliderWorld;
  });
});
