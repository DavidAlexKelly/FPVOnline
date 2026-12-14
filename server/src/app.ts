/**
 * The leaderboard API. Runs are re-flown before they're accepted; only each pilot's best per board and class is
 * listed.
 *
 * POST /api/runs?time=<claimed total seconds>   body: gzipped replay  → { ok, id, rank } or { ok: false, reason }
 * GET  /api/boards/<map>/<course>?class=&period=all|week&group=&limit=  → { physics, rows: [...] }
 * GET  /api/runs/<id>                            → the gzipped replay
 * POST /api/tracks                               body: gzipped { track, world } → { ok, id } or { ok: false, reason }
 * GET  /api/tracks?sort=new|popular|top&base=&near=lng,lat&author=  → { tracks }
 * GET  /api/tracks/<id>                          → the track JSON
 * GET  /api/worlds/<id>                          → a real-world track's baked world (gzipped)
 * POST /api/tracks/<id>/like|unlike|play|report  body: { pilotId, reason? }
 * POST /api/admin/tracks/<id>/hide|show          header Authorization: Bearer <ADMIN_TOKEN>
 * POST /api/events                               body: an event name → daily count (no personal data)
 * GET  /api/stats                                → daily counts for the last 30 days
 */
import type { Db, RunRow } from "./db";
import { builtinLoader, checkRun, MAX_UPLOAD_BYTES, PHYSICS_VERSION, type TrackLoader } from "./rules";
import { gunzip } from "../../src/online/compress";
import { listTracks, publish, trackLoader, AUTO_HIDE_REPORTS } from "./tracks";
import { memoryBlobs, type Blobs } from "./storage";

const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", ...headers } });

export interface AppOptions {
  db: Db;
  /** Allowed origin for CORS (the app's URL). Default "*". */
  origin?: string;
  now?: () => number;
  /** Submissions per IP per minute. Default 6. */
  rateLimit?: number;
  /** Where published tracks are found (built-in tracks always are). Default: the tracks table and `blobs`. */
  loadTrack?: TrackLoader;
  /** Storage for baked worlds (R2). */
  blobs?: Blobs;
  /** Token for the admin endpoints (hide/show tracks). Unset: admin endpoints are off. */
  adminToken?: string;
}

const WEEK = 7 * 24 * 3600 * 1000;

export function createApp(options: AppOptions) {
  const { db } = options;
  const blobs = options.blobs ?? memoryBlobs();
  const loadTrack = options.loadTrack ?? trackLoader(db, blobs);
  const now = options.now ?? Date.now;
  const cors = {
    "access-control-allow-origin": options.origin ?? "*",
    "access-control-allow-methods": "GET, POST, OPTIONS",
    "access-control-allow-headers": "content-type",
  };

  async function limited(ip: string, kind = "submit", perMinute = options.rateLimit ?? 6): Promise<boolean> {
    const window = Math.floor(now() / 60_000);
    const key = `${kind}:${ip}`;
    const row = await db.first<{ window: number; count: number }>(
      "SELECT window, count FROM rate_limits WHERE key = ?",
      key,
    );
    if (!row || row.window !== window) {
      await db.run("INSERT OR REPLACE INTO rate_limits (key, window, count) VALUES (?, ?, 1)", key, window);
      return false;
    }
    if (row.count >= perMinute) return true;
    await db.run("UPDATE rate_limits SET count = count + 1 WHERE key = ?", key);
    return false;
  }

  async function submit(req: Request, url: URL): Promise<Response> {
    const ip = req.headers.get("cf-connecting-ip") ?? "local";
    if (await limited(ip)) return json({ ok: false, reason: "too many submissions, try again in a minute" }, 429, cors);
    const claimed = Number(url.searchParams.get("time"));
    if (!Number.isFinite(claimed) || claimed <= 0) return json({ ok: false, reason: "missing time" }, 400, cors);
    const upload = new Uint8Array(await req.arrayBuffer());
    if (upload.byteLength > MAX_UPLOAD_BYTES) return json({ ok: false, reason: "run too large" }, 413, cors);
    let bytes: Uint8Array;
    try {
      bytes = await gunzip(upload);
    } catch {
      return json({ ok: false, reason: "unreadable run" }, 422, cors);
    }
    const checked = await checkRun(bytes, claimed, loadTrack ?? builtinLoader);
    if (!checked.ok || !checked.verification?.result) {
      return json({ ok: false, reason: checked.reason ?? "run did not verify" }, 422, cors);
    }
    const v = checked.verification;
    const result = v.result!;
    const info = checked.info!;
    const id = v.hash;
    const existing = await db.first<{ id: string }>("SELECT id FROM runs WHERE id = ?", id);
    if (!existing) {
      await db.run(
        "INSERT INTO runs (id, board, class, physics, pilot, pilot_id, grp, total_time, best_lap, laps, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        id,
        checked.boardKey!,
        info.class,
        PHYSICS_VERSION,
        info.pilot,
        info.pilotId,
        info.group ?? null,
        result.totalTime,
        result.bestLap,
        JSON.stringify(result.lapTimes),
        now(),
      );
      await db.run("INSERT INTO run_data (id, replay) VALUES (?, ?)", id, upload);
    }
    const rank = await db.first<{ n: number }>(
      `SELECT COUNT(*) + 1 AS n FROM (
         SELECT pilot_id, MIN(total_time) AS t FROM runs WHERE board = ? AND class = ? AND physics = ? GROUP BY pilot_id
       ) WHERE t < ?`,
      checked.boardKey!,
      info.class,
      PHYSICS_VERSION,
      result.totalTime,
    );
    return json({ ok: true, id, rank: rank?.n ?? 1, time: result.totalTime }, 200, cors);
  }

  async function board(url: URL, key: string): Promise<Response> {
    const cls = url.searchParams.get("class") ?? "fiveInch";
    const period = url.searchParams.get("period") ?? "all";
    const group = url.searchParams.get("group");
    const limit = Math.min(100, Math.max(1, Number(url.searchParams.get("limit") ?? 25)));
    const since = period === "week" ? now() - WEEK : 0;
    const params: unknown[] = [key, cls, PHYSICS_VERSION, since];
    let where = "board = ? AND class = ? AND physics = ? AND created_at >= ?";
    if (group) {
      where += " AND grp = ?";
      params.push(group);
    }
    // Each pilot's best run.
    const rows = await db.all<RunRow>(
      `SELECT * FROM (
         SELECT *, ROW_NUMBER() OVER (PARTITION BY pilot_id ORDER BY total_time, created_at) AS rn FROM runs WHERE ${where}
       ) WHERE rn = 1 ORDER BY total_time ASC, created_at ASC LIMIT ?`,
      ...params,
      limit,
    );
    return json(
      {
        physics: PHYSICS_VERSION,
        rows: rows.map((r, i) => ({
          rank: i + 1,
          id: r.id,
          pilot: r.pilot,
          pilotId: r.pilot_id,
          time: r.total_time,
          bestLap: r.best_lap,
          laps: JSON.parse(r.laps) as number[],
          date: r.created_at,
        })),
      },
      200,
      { ...cors, "cache-control": "public, max-age=10" },
    );
  }

  async function replay(id: string): Promise<Response> {
    if (!/^[0-9a-f]{16}$/.test(id)) return json({ error: "bad id" }, 400, cors);
    const row = await db.first<{ replay: ArrayBuffer | Uint8Array }>("SELECT replay FROM run_data WHERE id = ?", id);
    if (!row) return json({ error: "not found" }, 404, cors);
    const data = row.replay instanceof Uint8Array ? row.replay : new Uint8Array(row.replay);
    return new Response(data as BodyInit, {
      headers: {
        ...cors,
        "content-type": "application/octet-stream",
        "cache-control": "public, max-age=31536000, immutable",
      },
    });
  }

  async function tracksRoute(req: Request, url: URL): Promise<Response | null> {
    const path = url.pathname;
    const ip = req.headers.get("cf-connecting-ip") ?? "local";
    if (req.method === "POST" && path === "/api/tracks") {
      if (await limited(ip, "publish", 3))
        return json({ ok: false, reason: "too many uploads, try again in a minute" }, 429, cors);
      const upload = new Uint8Array(await req.arrayBuffer());
      if (upload.byteLength > 4_000_000) return json({ ok: false, reason: "track too large" }, 413, cors);
      const res = await publish(db, blobs, upload, now());
      return json(res, res.ok ? 200 : 422, cors);
    }
    if (req.method === "GET" && path === "/api/tracks") {
      const near = url.searchParams.get("near")?.split(",").map(Number);
      const rows = await listTracks(db, {
        sort: url.searchParams.get("sort") ?? "popular",
        base: url.searchParams.get("base"),
        near: near && near.length === 2 && near.every(Number.isFinite) ? [near[0]!, near[1]!] : null,
        author: url.searchParams.get("author"),
      });
      return json(
        {
          tracks: rows.map((r) => ({
            id: r.id,
            name: r.name,
            author: r.author,
            base: r.base,
            gates: r.gates,
            laps: r.laps,
            length: r.length,
            ...(r.thumbnail ? { thumbnail: r.thumbnail } : {}),
            plays: r.plays,
            likes: r.likes,
            best: r.best,
            created: r.created_at,
            ...(r.origin_lng !== null && r.origin_lat !== null
              ? { origin: { lng: r.origin_lng, lat: r.origin_lat } }
              : {}),
          })),
        },
        200,
        { ...cors, "cache-control": "public, max-age=30" },
      );
    }
    let m = path.match(/^\/api\/tracks\/([0-9a-f]{16})$/);
    if (req.method === "GET" && m) {
      const row = await db.first<{ data: string }>("SELECT data FROM tracks WHERE id = ?", m[1]);
      if (!row) return json({ error: "not found" }, 404, cors);
      return new Response(row.data, {
        headers: {
          ...cors,
          "content-type": "application/json",
          "cache-control": "public, max-age=31536000, immutable",
        },
      });
    }
    m = path.match(/^\/api\/worlds\/([0-9a-f]{16})$/);
    if (req.method === "GET" && m) {
      const data = await blobs.get(`worlds/${m[1]}`);
      if (!data) return json({ error: "not found" }, 404, cors);
      return new Response(data as BodyInit, {
        headers: {
          ...cors,
          "content-type": "application/octet-stream",
          "cache-control": "public, max-age=31536000, immutable",
        },
      });
    }
    m = path.match(/^\/api\/tracks\/([0-9a-f]{16})\/(like|unlike|play|report)$/);
    if (req.method === "POST" && m) {
      const [, id, action] = m;
      const exists = await db.first<{ id: string }>("SELECT id FROM tracks WHERE id = ?", id);
      if (!exists) return json({ error: "not found" }, 404, cors);
      let body: { pilotId?: string; reason?: string } = {};
      try {
        body = (await req.json()) as typeof body;
      } catch {
        // empty body
      }
      const pilot = typeof body.pilotId === "string" && /^[0-9a-f]{8,64}$/.test(body.pilotId) ? body.pilotId : null;
      if (action === "play") {
        if (await limited(ip, "play", 30)) return json({ ok: false }, 429, cors);
        await db.run("UPDATE tracks SET plays = plays + 1 WHERE id = ?", id);
      } else {
        if (!pilot) return json({ error: "pilotId required" }, 400, cors);
        if (action === "like")
          await db.run("INSERT OR IGNORE INTO track_likes (track_id, pilot_id) VALUES (?, ?)", id, pilot);
        if (action === "unlike") await db.run("DELETE FROM track_likes WHERE track_id = ? AND pilot_id = ?", id, pilot);
        if (action === "like" || action === "unlike") {
          await db.run(
            "UPDATE tracks SET likes = (SELECT COUNT(*) FROM track_likes WHERE track_id = ?) WHERE id = ?",
            id,
            id,
          );
        }
        if (action === "report") {
          const reason = String(body.reason ?? "")
            .slice(0, 200)
            .replace(/[<>]/g, "");
          await db.run(
            "INSERT OR REPLACE INTO track_reports (track_id, pilot_id, reason, created_at) VALUES (?, ?, ?, ?)",
            id,
            pilot,
            reason,
            now(),
          );
          await db.run(
            "UPDATE tracks SET reports = (SELECT COUNT(*) FROM track_reports WHERE track_id = ?), hidden = CASE WHEN (SELECT COUNT(*) FROM track_reports WHERE track_id = ?) >= ? THEN 1 ELSE hidden END WHERE id = ?",
            id,
            id,
            AUTO_HIDE_REPORTS,
            id,
          );
        }
      }
      const counts = await db.first<{ likes: number; plays: number }>(
        "SELECT likes, plays FROM tracks WHERE id = ?",
        id,
      );
      return json({ ok: true, ...counts }, 200, cors);
    }
    m = path.match(/^\/api\/admin\/tracks\/([0-9a-f]{16})\/(hide|show)$/);
    if (req.method === "POST" && m) {
      if (!options.adminToken || req.headers.get("authorization") !== `Bearer ${options.adminToken}`)
        return json({ error: "forbidden" }, 403, cors);
      await db.run("UPDATE tracks SET hidden = ? WHERE id = ?", m[2] === "hide" ? 1 : 0, m[1]);
      return json({ ok: true }, 200, cors);
    }
    return null;
  }

  async function event(req: Request): Promise<Response> {
    const name = (await req.text()).slice(0, 64);
    if (!/^[a-z0-9:/_-]{1,64}$/.test(name)) return new Response(null, { status: 204, headers: cors });
    const day = new Date(now()).toISOString().slice(0, 10);
    await db.run(
      "INSERT INTO events (day, name, count) VALUES (?, ?, 1) ON CONFLICT (day, name) DO UPDATE SET count = count + 1",
      day,
      name,
    );
    return new Response(null, { status: 204, headers: cors });
  }

  async function stats(): Promise<Response> {
    const since = new Date(now() - 30 * 24 * 3600 * 1000).toISOString().slice(0, 10);
    const rows = await db.all<{ day: string; name: string; count: number }>(
      "SELECT day, name, count FROM events WHERE day >= ? ORDER BY day, name",
      since,
    );
    return json({ rows }, 200, cors);
  }

  return async function handle(req: Request): Promise<Response> {
    const url = new URL(req.url);
    if (req.method === "OPTIONS") return new Response(null, { headers: cors });
    try {
      if (req.method === "POST" && url.pathname === "/api/runs") return await submit(req, url);
      const b = url.pathname.match(/^\/api\/boards\/([a-z0-9-]+)\/([a-z0-9-]+)$/);
      if (req.method === "GET" && b) return await board(url, `${b[1]}/${b[2]}`);
      const r = url.pathname.match(/^\/api\/runs\/([0-9a-f]+)$/);
      if (req.method === "GET" && r) return await replay(r[1]!);
      if (
        url.pathname.startsWith("/api/tracks") ||
        url.pathname.startsWith("/api/worlds") ||
        url.pathname.startsWith("/api/admin")
      ) {
        const res = await tracksRoute(req, url);
        if (res) return res;
      }
      if (req.method === "POST" && url.pathname === "/api/events") return await event(req);
      if (req.method === "GET" && url.pathname === "/api/stats") return await stats();
      if (url.pathname === "/api/health") return json({ ok: true, physics: PHYSICS_VERSION }, 200, cors);
      return json({ error: "not found" }, 404, cors);
    } catch (e) {
      console.error(e);
      return json({ error: "server error" }, 500, cors);
    }
  };
}
