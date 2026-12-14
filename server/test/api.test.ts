import { beforeAll, describe, expect, it } from "vitest";
import { createDrone, presets } from "@fpvdronejs/core";
import { createAutopilot } from "@fpvdronejs/core/autopilot";
import { createRace, decodeReplay, encodeReplay, recordReplay } from "@fpvdronejs/core/race";
import { buildMapWorld, getMap } from "../../src/maps/index";
import { GAME_EFFECTS } from "../../src/game/effects";
import { startSpawnOf } from "./helpers";
import { createApp } from "../src/app";
import { cleanName } from "../src/rules";
import { sqliteDb } from "./sqlite";
import { gunzip, gzip } from "../../src/online/compress";

const map = getMap("field")!;
const course = map.courses.find((c) => c.name === "Tree Slalom")!;

/** Fly the course with a bot, recorded exactly as the game records a run. */
function flyRun(
  options: { pilot?: string; pilotId?: string; speed?: number; model?: typeof presets.fiveInch; seed?: number } = {},
) {
  const { world } = buildMapWorld(map, { course });
  const drone = createDrone({
    world,
    model: options.model ?? presets.fiveInch,
    effects: GAME_EFFECTS,
    seed: options.seed ?? 1,
  });
  const race = createRace(drone, course);
  drone.input = createAutopilot(drone, { gates: race.gates, speed: options.speed ?? 13 });
  const rec = recordReplay(
    drone,
    {
      map: "field",
      course: course.name,
      class: "fiveInch",
      pilot: options.pilot ?? "Tester",
      pilotId: options.pilotId ?? "abcdef0123456789",
    },
    { restart: startSpawnOf(course) },
  );
  let total = 0;
  race.on("finish", (e) => (total = e.totalTime));
  for (let i = 0; i < 120_000 && !total; i++) drone.step(0.001);
  return { bytes: encodeReplay(rec.stop()), total };
}

const post = async (app: ReturnType<typeof createApp>, bytes: Uint8Array, time: number, ip = "1.2.3.4") =>
  app(
    new Request(`https://api.test/api/runs?time=${time}`, {
      method: "POST",
      body: (await gzip(bytes)) as BodyInit,
      headers: { "cf-connecting-ip": ip },
    }),
  );

describe("leaderboard API", () => {
  let good: { bytes: Uint8Array; total: number };
  beforeAll(() => {
    good = flyRun();
  });

  it("accepts a real run, ranks it and serves it back", async () => {
    const app = createApp({ db: sqliteDb() });
    expect(good.total).toBeGreaterThan(10);
    const res = await post(app, good.bytes, good.total);
    const body = (await res.json()) as { ok: boolean; rank: number; id: string; reason?: string };
    expect(body.reason).toBeUndefined();
    expect(body.ok).toBe(true);
    expect(body.rank).toBe(1);
    const board = (await (
      await app(new Request("https://api.test/api/boards/field/tree-slalom?class=fiveInch"))
    ).json()) as {
      rows: { pilot: string; time: number; id: string }[];
    };
    expect(board.rows).toHaveLength(1);
    expect(board.rows[0]!.time).toBe(good.total);
    const back = await gunzip(
      new Uint8Array(await (await app(new Request(`https://api.test/api/runs/${body.id}`))).arrayBuffer()),
    );
    expect(back).toEqual(good.bytes);
  });

  it("rejects a false time, tampered inputs and a modified quad", async () => {
    const app = createApp({ db: sqliteDb(), rateLimit: 100 });
    const lie = await post(app, good.bytes, good.total - 1);
    expect(lie.status).toBe(422);
    const tampered = decodeReplay(good.bytes);
    for (const f of tampered.frames) f.frame.throttle = Math.min(1, f.frame.throttle * 1.02);
    expect((await post(app, encodeReplay(tampered), good.total)).status).toBe(422);
    const hacked = decodeReplay(good.bytes);
    hacked.meta.model = { ...hacked.meta.model, mass: hacked.meta.model.mass * 0.8 };
    const res = await post(app, encodeReplay(hacked), good.total);
    expect(((await res.json()) as { reason: string }).reason).toMatch(/stock model/);
    const effects = decodeReplay(good.bytes);
    effects.meta.config!.effects.battery = false;
    expect(((await (await post(app, encodeReplay(effects), good.total)).json()) as { reason: string }).reason).toMatch(
      /effects/,
    );
    expect((await post(app, new Uint8Array([1, 2, 3]), 10)).status).toBe(422);
  });

  it("keeps each pilot's best, filters by week and group, and rate-limits", async () => {
    let clock = Date.UTC(2026, 0, 1);
    const app = createApp({ db: sqliteDb(), now: () => clock, rateLimit: 3 });
    const slow = flyRun({ speed: 9, pilot: "Slow Sam", pilotId: "1111111111111111" });
    expect((await post(app, good.bytes, good.total)).status).toBe(200);
    expect((await post(app, slow.bytes, slow.total)).status).toBe(200);
    const slower = flyRun({ speed: 8, pilotId: "abcdef0123456789" });
    expect((await post(app, slower.bytes, slower.total)).status).toBe(200);
    expect((await post(app, slower.bytes, slower.total)).status).toBe(429);
    const all = (await (await app(new Request("https://api.test/api/boards/field/tree-slalom"))).json()) as {
      rows: { pilot: string; time: number }[];
    };
    expect(all.rows.map((r) => r.pilot)).toEqual(["Tester", "Slow Sam"]);
    clock += 8 * 24 * 3600 * 1000;
    const week = (await (
      await app(new Request("https://api.test/api/boards/field/tree-slalom?period=week"))
    ).json()) as { rows: unknown[] };
    expect(week.rows).toHaveLength(0);
  });

  it("counts anonymous events per day", async () => {
    const app = createApp({ db: sqliteDb(), now: () => Date.UTC(2026, 11, 14) });
    for (const e of ["load", "load", "race:start:field/meadow-loop", "<bad>"]) {
      expect((await app(new Request("https://api.test/api/events", { method: "POST", body: e }))).status).toBe(204);
    }
    const { rows } = (await (await app(new Request("https://api.test/api/stats"))).json()) as {
      rows: { name: string; count: number }[];
    };
    expect(rows).toEqual([
      { day: "2026-12-14", name: "load", count: 2 },
      { day: "2026-12-14", name: "race:start:field/meadow-loop", count: 1 },
    ]);
  });

  it("filters display names", () => {
    expect(cleanName("  Dave   K ")).toBe("Dave K");
    expect(cleanName("<script>")).toBeNull();
    expect(cleanName("")).toBeNull();
    expect(cleanName("x".repeat(30))).toBeNull();
  });
});

describe("verification in sheltered, gusty wind", () => {
  it("a Yard run verifies even when other code samples the wind (particles) during the flight", async () => {
    const yard = getMap("yard")!;
    const loop = yard.courses[0]!;
    const { world } = buildMapWorld(yard, { course: loop });
    const drone = createDrone({ world, effects: GAME_EFFECTS });
    const race = createRace(drone, loop);
    drone.input = createAutopilot(drone, { gates: race.gates, speed: 12 });
    const rec = recordReplay(
      drone,
      { map: "yard", course: loop.name, class: "fiveInch", pilot: "Wind", pilotId: "abababababababab" },
      { restart: startSpawnOf(loop) },
    );
    let total = 0;
    race.on("finish", (e) => (total = e.totalTime));
    let k = 0;
    for (let i = 0; i < 150_000 && !total; i++) {
      drone.step(0.001);
      // Like the wind particles: unrelated wind queries all over the map.
      if (i % 16 === 0)
        for (let j = 0; j < 5; j++) world.wind!([((k * 37) % 120) - 60, ((k++ * 53) % 120) - 20, 3], drone.state.time);
    }
    expect(total).toBeGreaterThan(0);
    const app = createApp({ db: sqliteDb() });
    const res = await post(app, encodeReplay(rec.stop()), total);
    expect((await res.json()) as { ok: boolean; reason?: string }).toEqual(expect.objectContaining({ ok: true }));
  });
});
