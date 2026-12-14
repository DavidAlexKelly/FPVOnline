/**
 * What counts as a valid leaderboard run, and how to check one: the run is re-flown headless with fpvjs's
 * `verifyRun`, in the same world (map props, the course's gate frames, the map's default wind) the client used.
 */
import { createDrone, PHYSICS_VERSION, presets, type DroneModel } from "@fpvdronejs/core";
import { decodeReplay, verifyRun, type Replay, type Verification } from "@fpvdronejs/core/race";
import { buildMapWorld, courseKey, getMap } from "../../src/maps/index";
import { GAME_EFFECTS } from "../../src/game/effects";

/** Uncompressed replay size limit (about 10 minutes of constantly changing input). */
export const MAX_REPLAY_BYTES = 10_000_000;
/** Upload (gzipped) size limit: D1 rows hold up to 2 MB. */
export const MAX_UPLOAD_BYTES = 1_900_000;
export const MAX_RUN_SECONDS = 600;

export interface RunInfo {
  map: string;
  course: string;
  /** Drone class: a preset name. */
  class: string;
  pilot: string;
  pilotId: string;
  /** Optional friends board code. */
  group?: string;
}

const NAME = /^[\p{L}\p{N} _.-]{1,24}$/u;
const BLOCKED = ["admin", "moderator", "fpvonline", "fuck", "shit", "cunt", "nigg", "fag", "rape", "nazi", "hitler"];

/** Display names: 1–24 letters, digits, spaces, `_ . -`, nothing offensive. */
export function cleanName(name: string): string | null {
  const n = name.trim().replace(/\s+/g, " ");
  if (!NAME.test(n)) return null;
  const lower = n.toLowerCase().replace(/[^a-z]/g, "");
  if (BLOCKED.some((b) => lower.includes(b))) return null;
  return n;
}

export function readInfo(replay: Replay): RunInfo | string {
  const i = replay.meta.info ?? {};
  const str = (k: string) => (typeof i[k] === "string" ? (i[k] as string) : "");
  const info: RunInfo = {
    map: str("map"),
    course: str("course"),
    class: str("class"),
    pilot: str("pilot"),
    pilotId: str("pilotId"),
  };
  if (str("group")) info.group = str("group");
  if (!getMap(info.map)) return "unknown map";
  if (!getMap(info.map)!.courses.some((c) => c.name === info.course)) return "unknown course";
  if (!(info.class in presets)) return "unknown drone class";
  if (!/^[0-9a-f]{8,64}$/.test(info.pilotId)) return "bad pilot id";
  if (info.group && !/^[a-z0-9-]{3,32}$/.test(info.group)) return "bad group code";
  const name = cleanName(info.pilot);
  if (!name) return "display name not allowed";
  info.pilot = name;
  return info;
}

/** The model must be the class's stock model; only the camera angle and FOV may differ. */
function sameModel(a: DroneModel, b: DroneModel): boolean {
  const strip = (m: DroneModel) => JSON.stringify({ ...m, cameraTilt: 0, cameraFov: 0 });
  return strip(a) === strip(b);
}

let expectedEffects: string | null = null;
function gameEffects(): string {
  expectedEffects ??= JSON.stringify(createDrone({ effects: GAME_EFFECTS }).config.effects);
  return expectedEffects;
}

/** Reasons a replay can't be on a board, before flying it. */
export function policy(replay: Replay, info: RunInfo): string | null {
  const m = replay.meta;
  if (!sameModel(m.model, presets[info.class as keyof typeof presets]))
    return "the drone isn't the stock model for its class";
  if (!["acro", "angle", "horizon"].includes(m.mode)) return "flight mode not allowed on boards";
  const c = m.config;
  if (!c) return "missing drone setup";
  if (c.physics.stepHz !== 1000 || c.physics.gravity !== 9.81 || c.physics.restitution !== 0.2)
    return "non-standard physics";
  if (JSON.stringify(c.effects) !== gameEffects()) return "non-standard effects";
  if (!c.crash.disarm) return "crashes must disarm";
  const last = replay.frames.at(-1)?.time ?? 0;
  if (last > MAX_RUN_SECONDS) return "run too long";
  return null;
}

export interface Checked {
  ok: boolean;
  reason?: string;
  info?: RunInfo;
  verification?: Verification;
  boardKey?: string;
}

/** Decode, check and re-fly a submitted run. */
export function checkRun(bytes: Uint8Array, claimedTime: number): Checked {
  if (bytes.byteLength > MAX_REPLAY_BYTES) return { ok: false, reason: "run too large" };
  let replay: Replay;
  try {
    replay = decodeReplay(bytes);
  } catch {
    return { ok: false, reason: "unreadable run" };
  }
  const info = readInfo(replay);
  if (typeof info === "string") return { ok: false, reason: info };
  const reason = policy(replay, info);
  if (reason) return { ok: false, reason, info };
  const map = getMap(info.map)!;
  const course = map.courses.find((c) => c.name === info.course)!;
  const { world } = buildMapWorld(map, { course });
  const verification = verifyRun(bytes, { course, world, claim: { totalTime: claimedTime }, maxTime: MAX_RUN_SECONDS });
  return {
    ok: verification.ok,
    ...(verification.reason ? { reason: verification.reason } : {}),
    info,
    verification,
    boardKey: courseKey(info.map, info.course),
  };
}

export { PHYSICS_VERSION };
