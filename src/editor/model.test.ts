import { describe, expect, it } from "vitest";
import { testCourse } from "@fpvdronejs/core/autopilot";
import { checkCourse } from "@fpvdronejs/core/race";
import { TrackEditor, bearing, obstaclePalette } from "./model";
import { buildTrackWorld, newTrack } from "../tracks";

const author = { name: "Test", pilotId: "abcdef0123456789" };

describe("track editor model", () => {
  it("places a start/finish first, then gates aimed along the line, with a start pad behind", () => {
    const ed = new TrackEditor(newTrack({ kind: "flat", size: 300, ground: "grass" }, author));
    ed.addGate(0, 0);
    expect(ed.gates[0]!.shape).toBe("finish");
    expect(ed.state.track.course.start.position).toEqual([0, -10, 0]);
    ed.addGate(0, 40);
    ed.addGate(40, 40);
    ed.addGate(40, 0);
    expect(ed.gates.map((g) => g.position[2])).toEqual([1.8, 1.8, 1.8, 1.8]);
    // Gate 2 (corner at (0, 40)) points halfway between "north" (in) and "east" (out).
    expect(ed.gates[1]!.heading).toBeCloseTo(45, 0);
    expect(bearing([0, 0, 0], [10, 0, 0])).toBe(90);
    expect(ed.state.selection).toEqual({ kind: "gate", index: 3 });
  });

  it("moves keep height above ground; undo and redo", () => {
    const hill = (x: number, y: number) => x * 0.1 + y * 0.05;
    const ed = new TrackEditor(newTrack({ kind: "flat", size: 300, ground: "grass" }, author), hill);
    ed.addGate(0, 0);
    ed.addGate(20, 20);
    ed.setGateHeight(1, 3);
    ed.moveGate(1, 50, 10);
    expect(ed.heightAboveGround(ed.gates[1]!)).toBeCloseTo(3, 5);
    ed.undo();
    expect(ed.gates[1]!.position[0]).toBe(20);
    ed.redo();
    expect(ed.gates[1]!.position[0]).toBe(50);
  });

  it("reorders (the first gate is always the start/finish), duplicates and deletes", () => {
    const ed = new TrackEditor(newTrack({ kind: "flat", size: 300, ground: "grass" }, author));
    ed.addGate(0, 0);
    ed.addGate(0, 30);
    ed.addGate(20, 30);
    ed.reorder(2, 0);
    expect(ed.gates[0]!.shape).toBe("finish");
    expect(ed.gates.filter((g) => g.shape === "finish")).toHaveLength(1);
    ed.duplicateGate(1);
    expect(ed.gates).toHaveLength(4);
    expect(new Set(ed.gates.map((g) => g.id)).size).toBe(4);
    ed.deleteGate(0);
    expect(ed.gates[0]!.shape).toBe("finish");
  });

  it("dive gates lie flat and ladders stack three gates", () => {
    const ed = new TrackEditor(newTrack({ kind: "flat", size: 300, ground: "grass" }, author));
    ed.addGate(0, 0);
    ed.addGate(0, 30, "dive");
    expect(ed.gates[1]!.tilt).toBe(-90);
    ed.addGate(0, 60, "ladder");
    expect(ed.gates).toHaveLength(5);
    expect(ed.gates[2]!.position[2]).toBeLessThan(ed.gates[3]!.position[2]);
  });

  it("obstacles from the palette all build into the world", () => {
    const ed = new TrackEditor(newTrack({ kind: "flat", size: 300, ground: "grass" }, author));
    obstaclePalette.forEach((o, i) => ed.addProp(o.make(i * 10, 50)));
    ed.addGate(0, 0);
    ed.addGate(0, 30);
    const { world } = buildTrackWorld(ed.state.track);
    expect(world.raycast!([20, 50, 1], [1, 0, 0], 20)?.collider?.id).toBe("arch");
  });

  it("a track laid out in the editor is clean and flyable", () => {
    const ed = new TrackEditor(newTrack({ kind: "map", mapId: "field" }, author));
    for (const [x, y] of [
      [15, 0],
      [15, 40],
      [45, 60],
      [70, 30],
      [45, -10],
    ] as const)
      ed.addGate(x, y);
    ed.updateTrack({ laps: 1 });
    const t = ed.state.track;
    const { world } = buildTrackWorld(t);
    expect(checkCourse(t.course, world).filter((i) => i.level === "error")).toEqual([]);
    const run = testCourse(t.course, { world, speed: 10 });
    expect(run.missed).toEqual([]);
    expect(run.finished).toBe(true);
  });
});
