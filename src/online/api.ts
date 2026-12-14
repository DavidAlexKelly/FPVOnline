/** Client for the leaderboard Worker (see server/). Set VITE_API_URL to its address. */
import { gunzip, gzip } from "./compress";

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
