/**
 * Where the app finds tracks: built in, your own drafts (IndexedDB), or published on the server. Also loads the
 * baked world of real-world tracks.
 */
import { decodeColliders, encodeColliders, type ColliderData } from "@fpvdronejs/core/collide";
import { deleteBlob, getBlob, listBlobs, putBlob } from "../app/blobs";
import { fetchTrack, fetchTrackWorld } from "../online/api";
import { getBuiltinTrack, type Track } from "./track";

const enc = (t: Track) => new TextEncoder().encode(JSON.stringify(t));
const dec = (b: Uint8Array) => JSON.parse(new TextDecoder().decode(b)) as Track;

export async function saveDraft(track: Track): Promise<void> {
  await putBlob(`track:${track.id}`, enc(track));
}

export async function deleteDraft(id: string): Promise<void> {
  await deleteBlob(`track:${id}`);
  await deleteBlob(`world:${id}`);
}

export async function listDrafts(): Promise<Track[]> {
  const keys = await listBlobs("track:");
  const tracks = await Promise.all(keys.map(async (k) => (await getBlob(k)) ?? null));
  return tracks
    .filter((b): b is Uint8Array => !!b)
    .map(dec)
    .sort((a, b) => b.created.localeCompare(a.created));
}

export async function saveWorld(id: string, data: ColliderData): Promise<void> {
  await putBlob(`world:${id}`, encodeColliders(data));
}

export async function loadWorld(id: string): Promise<ColliderData | null> {
  const local = await getBlob(`world:${id}`);
  if (local) return decodeColliders(local);
  const remote = await fetchTrackWorld(id);
  return remote ? decodeColliders(remote) : null;
}

export interface LoadedTrack {
  track: Track;
  baked?: ColliderData;
  source: "builtin" | "draft" | "published";
}

export async function loadTrack(id: string): Promise<LoadedTrack | null> {
  const builtin = getBuiltinTrack(id);
  if (builtin) return { track: builtin, source: "builtin" };
  const draft = await getBlob(`track:${id}`);
  let track: Track | null = draft ? dec(draft) : null;
  const source: LoadedTrack["source"] = draft ? "draft" : "published";
  track ??= await fetchTrack(id);
  if (!track) return null;
  if (track.base.kind === "real") {
    const baked = await loadWorld(track.base.world);
    if (!baked) return null;
    return { track, baked, source };
  }
  return { track, source };
}
