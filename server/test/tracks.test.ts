import { describe, expect, it } from "vitest";
import { createDrone, presets } from "@fpvdronejs/core";
import { createAutopilot } from "@fpvdronejs/core/autopilot";
import { bakeArea, encodeColliders } from "@fpvdronejs/core/collide";
import { createRace, encodeReplay, recordReplay } from "@fpvdronejs/core/race";
import { createApp } from "../src/app";
import { memoryBlobs } from "../src/storage";
import { sqliteDb } from "./sqlite";
import { startSpawnOf } from "./helpers";
import { gzip } from "../../src/online/compress";
import { buildTrackWorld, bytesToBase64, newTrack, type Track } from "../../src/tracks";
import { templates } from "../../src/editor/templates";
import { GAME_EFFECTS } from "../../src/game/effects";

const author = { name: "Builder", pilotId: "abcdef0123456789" };

async function upload(
  app: ReturnType<typeof createApp>,
  track: Track,
  world: Uint8Array | null = null,
  ip = "1.1.1.1",
) {
  const body = JSON.stringify({ track, world: world ? bytesToBase64(await gzip(world)) : null });
  const res = await app(
    new Request("https://api.test/api/tracks", {
      method: "POST",
      body: (await gzip(new TextEncoder().encode(body))) as BodyInit,
      headers: { "cf-connecting-ip": ip },
    }),
  );
  return (await res.json()) as { ok: boolean; id?: string; reason?: string };
}

function flyRun(track: Track, baked?: Parameters<typeof buildTrackWorld>[1]) {
  const { world } = buildTrackWorld(track, baked);
  const drone = createDrone({ world, model: presets.fiveInch, effects: GAME_EFFECTS });
  const race = createRace(drone, track.course);
  drone.input = createAutopilot(drone, { gates: race.gates, speed: 12 });
  const rec = recordReplay(
    drone,
    { track: track.id, class: "fiveInch", pilot: "Racer", pilotId: "1234567890abcdef" },
    { restart: startSpawnOf(track.course) },
  );
  let total = 0;
  race.on("finish", (e) => (total = e.totalTime));
  for (let i = 0; i < 200_000 && !total; i++) drone.step(0.001);
  return { bytes: encodeReplay(rec.stop()), total };
}

const postRun = async (app: ReturnType<typeof createApp>, bytes: Uint8Array, time: number) =>
  (await (
    await app(
      new Request(`https://api.test/api/runs?time=${time}`, { method: "POST", body: (await gzip(bytes)) as BodyInit }),
    )
  ).json()) as { ok: boolean; reason?: string };

describe("published tracks", () => {
  it("publishes a flyable track once, lists it, serves it, and verifies runs on its own board", async () => {
    const app = createApp({ db: sqliteDb(), blobs: memoryBlobs(), rateLimit: 100 });
    const track = templates[0]!.make(author);
    const res = await upload(app, track);
    expect(res.reason).toBeUndefined();
    expect(res.id).toMatch(/^[0-9a-f]{16}$/);
    expect((await upload(app, { ...track, id: "draft-other" })).id).toBe(res.id);
    const list = (await (await app(new Request("https://api.test/api/tracks?sort=new"))).json()) as {
      tracks: { id: string; name: string }[];
    };
    expect(list.tracks.map((t) => t.id)).toEqual([res.id]);
    const stored = (await (await app(new Request(`https://api.test/api/tracks/${res.id}`))).json()) as Track;
    expect(stored.id).toBe(res.id);
    const run = flyRun(stored);
    expect(run.total).toBeGreaterThan(5);
    expect(await postRun(app, run.bytes, run.total)).toEqual(expect.objectContaining({ ok: true }));
    const board = (await (await app(new Request(`https://api.test/api/boards/track/${res.id}`))).json()) as {
      rows: unknown[];
    };
    expect(board.rows).toHaveLength(1);
    const listed = (await (await app(new Request("https://api.test/api/tracks"))).json()) as {
      tracks: { best: number }[];
    };
    expect(listed.tracks[0]!.best).toBeCloseTo(run.total, 6);
  });

  it("refuses unflyable, rude and malformed tracks", async () => {
    const app = createApp({ db: sqliteDb(), blobs: memoryBlobs(), rateLimit: 100 });
    const blocked = templates[0]!.make(author);
    blocked.props.push({ kind: "box", at: [30, 20, 0], size: [20, 20, 10], color: 1 });
    expect((await upload(app, blocked)).reason).toMatch(/bot/);
    expect((await upload(app, { ...templates[0]!.make(author), name: "nazi track" })).reason).toMatch(/name/);
    expect((await upload(app, newTrack({ kind: "flat", size: 300, ground: "grass" }, author))).ok).toBe(false);
    const res = await app(new Request("https://api.test/api/tracks", { method: "POST", body: "nope" }));
    expect(res.status).toBe(422);
  });

  it("real-world tracks travel with their baked world and verify on it", async () => {
    const blobs = memoryBlobs();
    const app = createApp({ db: sqliteDb(), blobs, rateLimit: 100 });
    const ground = { groundHeight: (x: number) => 40 + x * 0.03 };
    const baked = bakeArea({ min: [-200, -200], max: [200, 200], ground, spacing: 4 });
    const bytes = encodeColliders(baked.data);
    const g = (x: number) => ground.groundHeight(x);
    const track: Track = {
      ...newTrack(
        {
          kind: "real",
          origin: { lng: -3.1, lat: 54.46 },
          look: "satellite",
          world: "",
          area: { min: [-200, -200], max: [200, 200] },
        },
        author,
        "Lakes",
      ),
      course: {
        version: 1,
        name: "Lakes",
        space: "local",
        laps: 1,
        start: { position: [0, -10, g(0)], heading: 0 },
        gates: [
          { id: "start", shape: "finish", position: [0, 0, g(0) + 2], heading: 0, size: [4, 2.6] },
          { id: "g1", position: [0, 60, g(0) + 3], heading: 0, size: [2, 2] },
          { id: "g2", position: [50, 70, g(50) + 3], heading: 135, size: [2, 2] },
          { id: "g3", position: [40, 10, g(40) + 3], heading: 225, size: [2, 2] },
        ],
      },
    };
    expect((await upload(app, track)).reason).toMatch(/baked world/);
    const res = await upload(app, track, bytes);
    expect(res.reason).toBeUndefined();
    expect(blobs.size).toBe(1);
    const stored = (await (await app(new Request(`https://api.test/api/tracks/${res.id}`))).json()) as Track;
    expect(stored.base.kind === "real" && stored.base.world).toMatch(/^[0-9a-f]{16}$/);
    const world = await app(new Request(`https://api.test/api/worlds/${(stored.base as { world: string }).world}`));
    expect(world.status).toBe(200);
    const run = flyRun(stored, baked.data);
    expect(await postRun(app, run.bytes, run.total)).toEqual(expect.objectContaining({ ok: true }));
    const near = (await (await app(new Request("https://api.test/api/tracks?near=-3,54.4"))).json()) as {
      tracks: { origin: unknown }[];
    };
    expect(near.tracks[0]!.origin).toEqual({ lng: -3.1, lat: 54.46 });
  });

  it("likes, plays, reports (auto-hide) and admin hide", async () => {
    const app = createApp({ db: sqliteDb(), blobs: memoryBlobs(), rateLimit: 100, adminToken: "secret" });
    const { id } = await upload(app, templates[1]!.make(author));
    const act = async (action: string, pilotId: string, extra: object = {}) =>
      (await (
        await app(
          new Request(`https://api.test/api/tracks/${id}/${action}`, {
            method: "POST",
            body: JSON.stringify({ pilotId, ...extra }),
          }),
        )
      ).json()) as { likes: number; plays: number };
    expect((await act("like", "aaaaaaaaaaaaaaaa")).likes).toBe(1);
    expect((await act("like", "aaaaaaaaaaaaaaaa")).likes).toBe(1);
    expect((await act("like", "bbbbbbbbbbbbbbbb")).likes).toBe(2);
    expect((await act("unlike", "aaaaaaaaaaaaaaaa")).likes).toBe(1);
    expect((await act("play", "aaaaaaaaaaaaaaaa")).plays).toBe(1);
    for (let i = 0; i < 5; i++) await act("report", `${i}`.repeat(16), { reason: "spam" });
    const list = (await (await app(new Request("https://api.test/api/tracks"))).json()) as { tracks: unknown[] };
    expect(list.tracks).toHaveLength(0);
    expect((await app(new Request(`https://api.test/api/tracks/${id}`))).status).toBe(200);
    expect((await app(new Request(`https://api.test/api/admin/tracks/${id}/show`, { method: "POST" }))).status).toBe(
      403,
    );
    expect(
      (
        await app(
          new Request(`https://api.test/api/admin/tracks/${id}/show`, {
            method: "POST",
            headers: { authorization: "Bearer secret" },
          }),
        )
      ).status,
    ).toBe(200);
    expect(
      ((await (await app(new Request("https://api.test/api/tracks"))).json()) as { tracks: unknown[] }).tracks,
    ).toHaveLength(1);
  });
});
