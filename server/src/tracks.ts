/**
 * Published tracks: checked (format, limits, names, and a bot must be able to fly it), stored by content hash,
 * listed, liked, played and reported.
 */
import { PHYSICS_VERSION } from "@fpvdronejs/core";
import { testCourse } from "@fpvdronejs/core/autopilot";
import { decodeColliders, type ColliderData } from "@fpvdronejs/core/collide";
import { replayHash } from "@fpvdronejs/core/race";
import {
  base64ToBytes,
  buildTrackWorld,
  getBuiltinTrack,
  trackHash,
  validateTrack,
  type Track,
} from "../../src/tracks";
import { gunzip } from "../../src/online/compress";
import type { Db } from "./db";
import type { Blobs } from "./storage";
import { cleanName, type TrackLoader } from "./rules";

export const MAX_TRACK_JSON = 200_000;
export const MAX_WORLD_BYTES = 3_000_000;
export const MAX_THUMBNAIL = 60_000;
/** Reports from different pilots that hide a track from listings until someone looks. */
export const AUTO_HIDE_REPORTS = 5;

const BLOCKED = ["fuck", "shit", "cunt", "nigg", "fag", "rape", "nazi", "hitler"];

/** Track names and descriptions: printable, no slurs. */
export function cleanText(text: string, max: number): string | null {
  const t = text.trim().replace(/\s+/g, " ");
  if (!t || t.length > max || /[<>]/.test(t)) return null;
  const lower = t.toLowerCase().replace(/[^a-z]/g, "");
  if (BLOCKED.some((b) => lower.includes(b))) return null;
  return t;
}

const lapLength = (t: Track) => {
  const g = t.course.gates;
  let d = 0;
  for (let i = 0; i < g.length; i++) {
    const a = g[i]!.position;
    const b = g[(i + 1) % g.length]!.position;
    d += Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  }
  return d;
};

export interface PublishResult {
  ok: boolean;
  id?: string;
  reason?: string;
}

/** Check and store a track (and its baked world). Idempotent: the same track gets the same id. */
export async function publish(db: Db, blobs: Blobs, upload: Uint8Array, now: number): Promise<PublishResult> {
  let body: { track: Track; world: string | null };
  try {
    const json = new TextDecoder().decode(await gunzip(upload));
    if (json.length > MAX_TRACK_JSON + MAX_WORLD_BYTES * 1.4) return { ok: false, reason: "track too large" };
    body = JSON.parse(json) as typeof body;
  } catch {
    return { ok: false, reason: "unreadable upload" };
  }
  const track = body.track;
  if (!track || typeof track !== "object" || !track.base) return { ok: false, reason: "not a track" };
  // Real-world tracks bring their baked world.
  let baked: ColliderData | undefined;
  let worldBytes: Uint8Array | null = null;
  let worldGz: Uint8Array | null = null;
  if (track.base.kind === "real") {
    if (!body.world) return { ok: false, reason: "real-world tracks need their baked world" };
    try {
      worldGz = base64ToBytes(body.world);
      worldBytes = await gunzip(worldGz);
      if (worldBytes.byteLength > MAX_WORLD_BYTES) return { ok: false, reason: "baked world too large" };
      baked = decodeColliders(worldBytes);
    } catch {
      return { ok: false, reason: "unreadable baked world" };
    }
    if (!baked.colliders.some((c) => c.shape.type === "heightfield"))
      return { ok: false, reason: "baked world has no terrain" };
    track.base.world = replayHash(worldBytes);
  }

  const problems = validateTrack(track);
  if (problems.length) return { ok: false, reason: `${problems[0]!.path}: ${problems[0]!.message}` };
  if (JSON.stringify(track).length > MAX_TRACK_JSON) return { ok: false, reason: "track too large" };
  if (track.physics !== PHYSICS_VERSION) return { ok: false, reason: "track made with an older version of the game" };
  if (track.course.gates.length < 2) return { ok: false, reason: "a track needs at least two gates" };
  const name = cleanText(track.name, 40);
  if (!name) return { ok: false, reason: "track name not allowed" };
  const description = track.description ? cleanText(track.description, 280) : undefined;
  if (track.description && !description) return { ok: false, reason: "description not allowed" };
  const author = cleanName(track.author?.name ?? "");
  if (!author) return { ok: false, reason: "author name not allowed" };
  if (!/^[0-9a-f]{8,64}$/.test(track.author.pilotId)) return { ok: false, reason: "bad pilot id" };
  if (
    track.thumbnail &&
    (track.thumbnail.length > MAX_THUMBNAIL || !track.thumbnail.startsWith("data:image/jpeg;base64,"))
  ) {
    return { ok: false, reason: "bad thumbnail" };
  }

  const clean: Track = {
    ...track,
    name,
    ...(description ? { description } : {}),
    author: { name: author, pilotId: track.author.pilotId },
    created: new Date(now).toISOString(),
  };
  const id = trackHash(clean, track.base.kind === "real" ? track.base.world : "");
  clean.id = id;
  const existing = await db.first<{ id: string }>("SELECT id FROM tracks WHERE id = ?", id);
  if (existing) return { ok: true, id };

  // A bot has to be able to finish it (keeps impossible tracks off the boards).
  let world;
  try {
    world = buildTrackWorld(clean, baked).world;
  } catch {
    return { ok: false, reason: "couldn't build the track's world" };
  }
  const test = testCourse(clean.course, { world, laps: 1, speed: 14, ghostRate: 0, maxTime: 180 });
  if (!test.finished)
    return {
      ok: false,
      reason: `a bot couldn't finish it (stuck at gate ${test.stuckAt ?? "?"}): try the Bot test in the editor`,
    };
  if (test.collisions.some((c) => c.crash))
    return { ok: false, reason: "a bot crashed on it: try the Bot test in the editor" };

  if (worldGz && track.base.kind === "real") await blobs.put(`worlds/${track.base.world}`, worldGz);
  await db.run(
    `INSERT INTO tracks (id, name, author, pilot_id, base, gates, laps, length, thumbnail, origin_lng, origin_lat, world, parent, physics, data, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    clean.name,
    clean.author.name,
    clean.author.pilotId,
    clean.base.kind,
    clean.course.gates.length,
    clean.course.laps,
    lapLength(clean),
    clean.thumbnail ?? null,
    clean.base.kind === "real" ? clean.base.origin.lng : null,
    clean.base.kind === "real" ? clean.base.origin.lat : null,
    clean.base.kind === "real" ? clean.base.world : null,
    clean.parent ?? null,
    PHYSICS_VERSION,
    JSON.stringify(clean),
    now,
  );
  return { ok: true, id };
}

/** Finds built-in and published tracks (with baked worlds) for run verification. */
export function trackLoader(db: Db, blobs: Blobs): TrackLoader {
  return async (id) => {
    const builtin = getBuiltinTrack(id);
    if (builtin) return { track: builtin };
    const row = await db.first<{ data: string; world: string | null }>(
      "SELECT data, world FROM tracks WHERE id = ?",
      id,
    );
    if (!row) return null;
    const track = JSON.parse(row.data) as Track;
    if (!row.world) return { track };
    const gz = await blobs.get(`worlds/${row.world}`);
    if (!gz) return null;
    return { track, baked: decodeColliders(await gunzip(gz)) };
  };
}

export interface TrackRow {
  id: string;
  name: string;
  author: string;
  base: "map" | "flat" | "real";
  gates: number;
  laps: number;
  length: number;
  thumbnail: string | null;
  origin_lng: number | null;
  origin_lat: number | null;
  plays: number;
  likes: number;
  created_at: number;
  best: number | null;
}

export async function listTracks(
  db: Db,
  options: { sort: string; base?: string | null; near?: [number, number] | null; author?: string | null },
): Promise<TrackRow[]> {
  const where = ["t.hidden = 0"];
  const params: unknown[] = [PHYSICS_VERSION];
  if (options.base && ["map", "flat", "real"].includes(options.base)) {
    where.push("t.base = ?");
    params.push(options.base);
  }
  if (options.author) {
    where.push("t.pilot_id = ?");
    params.push(options.author);
  }
  let order =
    options.sort === "new"
      ? "t.created_at DESC"
      : options.sort === "top"
        ? "t.likes DESC, t.plays DESC"
        : "t.plays DESC, t.likes DESC";
  if (options.near) {
    where.push("t.origin_lng IS NOT NULL");
    // Rough distance (degrees, longitude shrunk by latitude): fine for "near me".
    order = `((t.origin_lng - ?) * (t.origin_lng - ?) * ? + (t.origin_lat - ?) * (t.origin_lat - ?)) ASC`;
    const k = Math.cos((options.near[1] * Math.PI) / 180) ** 2;
    params.push(options.near[0], options.near[0], k, options.near[1], options.near[1]);
  }
  return db.all<TrackRow>(
    `SELECT t.id, t.name, t.author, t.base, t.gates, t.laps, t.length, t.thumbnail, t.origin_lng, t.origin_lat, t.plays, t.likes, t.created_at,
       (SELECT MIN(r.total_time) FROM runs r WHERE r.board = 'track/' || t.id AND r.physics = ?) AS best
     FROM tracks t WHERE ${where.join(" AND ")} ORDER BY ${order} LIMIT 50`,
    ...params,
  );
}
