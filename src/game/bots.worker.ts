/// <reference lib="webworker" />
/** Race bots stepped off the main thread (see `workerBotField`). */
import { createBotPack, type BotPack } from "@fpvdronejs/core/autopilot";
import type { ColliderData } from "@fpvdronejs/core/collide";
import type { Track } from "../tracks";
import { buildTrackWorld } from "../tracks/world";
import { BOT_EFFECTS } from "./botField";

export type BotsIn =
  | { type: "init"; track: Track; baked?: ColliderData; count: number; skill: [number, number]; seed: number }
  | { type: "step"; dt: number };

export interface BotsOut {
  /** 7 numbers per bot: position, quaternion. */
  poses: Float64Array;
  /** Finish time per bot, or null. */
  finish: (number | null)[];
  /** Bot indices in race order. */
  standings: number[];
  progress: { lap: number; gate: number }[];
}

let pack: BotPack | null = null;

const report = () => {
  if (!pack) return;
  const poses = new Float64Array(pack.bots.length * 7);
  pack.bots.forEach((b, i) => {
    const p = b.drone.pose();
    poses.set([...p.position, ...p.quaternion], i * 7);
  });
  const out: BotsOut = {
    poses,
    finish: pack.bots.map((b) => (b.race.state.status === "finished" ? b.race.state.elapsed : null)),
    standings: pack.standings().map((b) => pack!.bots.indexOf(b)),
    progress: pack.bots.map((b) => ({ lap: b.race.state.lap, gate: b.race.state.nextGate })),
  };
  (self as unknown as Worker).postMessage(out, [poses.buffer]);
};

self.onmessage = (e: MessageEvent<BotsIn>) => {
  const m = e.data;
  if (m.type === "init") {
    const world = buildTrackWorld(m.track, m.baked).world;
    pack = createBotPack(m.track.course, m.count, {
      skill: m.skill,
      seed: m.seed,
      drone: { world, effects: BOT_EFFECTS },
    });
    report();
  } else if (m.type === "step" && pack) {
    // Long gaps (a hidden tab) are capped like the page's own loop.
    pack.step(Math.min(m.dt, 0.1));
    report();
  }
};
