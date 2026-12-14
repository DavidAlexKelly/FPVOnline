/** Client for the leaderboard Worker (see server/). Set VITE_API_URL to its address. */
import { gunzip, gzip } from "./compress";
import type { Track } from "../tracks/track";
import { bytesToBase64 } from "../tracks/codec";

export const API_URL: string | undefined = import.meta.env.VITE_API_URL || undefined;
export const online = () => !!API_URL;

export interface BoardRow {
  rank: number;
  id: string;
  pilot: string;
  pilotId: string;
  time: number;
  bestLap: number;
  laps: number[];
  date: number;
}

export interface SubmitResult {
  ok: boolean;
  id?: string;
  rank?: number;
  reason?: string;
}

export async function submitRun(replay: Uint8Array, totalTime: number): Promise<SubmitResult> {
  if (!API_URL) return { ok: false, reason: "Leaderboards aren't set up on this site." };
  try {
    const res = await fetch(`${API_URL}/api/runs?time=${totalTime}`, {
      method: "POST",
      body: (await gzip(replay)) as BodyInit,
      headers: { "content-type": "application/octet-stream" },
    });
    return (await res.json()) as SubmitResult;
  } catch {
    return { ok: false, reason: "Couldn't reach the leaderboard server." };
  }
}

export async function fetchBoard(
  board: string,
  options: { cls: string; period: "all" | "week"; group?: string },
): Promise<BoardRow[] | null> {
  if (!API_URL) return null;
  const q = new URLSearchParams({
    class: options.cls,
    period: options.period,
    ...(options.group ? { group: options.group } : {}),
  });
  try {
    const res = await fetch(`${API_URL}/api/boards/${board}?${q}`);
    if (!res.ok) return null;
    return ((await res.json()) as { rows: BoardRow[] }).rows;
  } catch {
    return null;
  }
}

export async function fetchRun(id: string): Promise<Uint8Array | null> {
  if (!API_URL) return null;
  try {
    const res = await fetch(`${API_URL}/api/runs/${id}`);
    if (!res.ok) return null;
    return await gunzip(new Uint8Array(await res.arrayBuffer()));
  } catch {
    return null;
  }
}

// ---- tracks ---------------------------------------------------------------------------------------

export interface TrackSummary {
  id: string;
  name: string;
  author: string;
  base: "map" | "flat" | "real";
  gates: number;
  laps: number;
  length: number;
  thumbnail?: string;
  plays: number;
  likes: number;
  best: number | null;
  created: number;
  origin?: { lng: number; lat: number };
}

export async function fetchTrack(id: string): Promise<Track | null> {
  if (!API_URL) return null;
  try {
    const res = await fetch(`${API_URL}/api/tracks/${id}`);
    return res.ok ? ((await res.json()) as Track) : null;
  } catch {
    return null;
  }
}

export async function fetchTrackWorld(worldId: string): Promise<Uint8Array | null> {
  if (!API_URL) return null;
  try {
    const res = await fetch(`${API_URL}/api/worlds/${worldId}`);
    return res.ok ? await gunzip(new Uint8Array(await res.arrayBuffer())) : null;
  } catch {
    return null;
  }
}

export async function publishTrack(
  track: Track,
  world: Uint8Array | null,
): Promise<{ ok: boolean; id?: string; reason?: string }> {
  if (!API_URL) return { ok: false, reason: "Publishing isn't set up on this site." };
  try {
    const body = JSON.stringify({ track, world: world ? bytesToBase64(await gzip(world)) : null });
    const res = await fetch(`${API_URL}/api/tracks`, {
      method: "POST",
      body: (await gzip(new TextEncoder().encode(body))) as BodyInit,
      headers: { "content-type": "application/octet-stream" },
    });
    return (await res.json()) as { ok: boolean; id?: string; reason?: string };
  } catch {
    return { ok: false, reason: "Couldn't reach the server." };
  }
}

export async function listTracks(options: {
  sort: "new" | "popular" | "top";
  base?: "map" | "flat" | "real";
  near?: { lng: number; lat: number };
}): Promise<TrackSummary[] | null> {
  if (!API_URL) return null;
  const q = new URLSearchParams({
    sort: options.sort,
    ...(options.base ? { base: options.base } : {}),
    ...(options.near ? { near: `${options.near.lng},${options.near.lat}` } : {}),
  });
  try {
    const res = await fetch(`${API_URL}/api/tracks?${q}`);
    return res.ok ? ((await res.json()) as { tracks: TrackSummary[] }).tracks : null;
  } catch {
    return null;
  }
}

export async function trackAction(
  id: string,
  action: "like" | "unlike" | "report" | "play",
  pilotId: string,
  reason?: string,
) {
  if (!API_URL) return null;
  try {
    const res = await fetch(`${API_URL}/api/tracks/${id}/${action}`, {
      method: "POST",
      body: JSON.stringify({ pilotId, ...(reason ? { reason } : {}) }),
      headers: { "content-type": "application/json" },
    });
    return res.ok ? ((await res.json()) as { likes?: number; plays?: number }) : null;
  } catch {
    return null;
  }
}
