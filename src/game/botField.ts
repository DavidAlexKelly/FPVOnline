/**
 * Race bots, on this thread or in a worker. On this thread they can bump into the player (drone contacts need
 * every drone in one place); in a worker they cost the page nothing but fly through the player. The worker steps
 * the same seeded pack, so names, grid and flights are identical either way.
 */
import { createBotPack, type BotPack } from "@fpvdronejs/core/autopilot";
import type { Drone, DroneModel, Quat, Vec3, WorldProvider } from "@fpvdronejs/core";
import { presets } from "@fpvdronejs/core";
import type { Course } from "@fpvdronejs/core/race";
import type { ColliderData } from "@fpvdronejs/core/collide";
import type { Track } from "../tracks";
import type { BotsIn, BotsOut } from "./bots.worker";

export const BOT_EFFECTS = { battery: true, propwash: 1, groundEffect: true } as const;

export interface BotField {
  readonly names: readonly string[];
  readonly models: readonly DroneModel[];
  /** Drones on this thread (for contacts with the player); empty when the bots fly in a worker. */
  readonly drones: readonly Drone[];
  step(dt: number): void;
  pose(i: number): { position: Vec3; quaternion: Quat } | null;
  /** Finish time if bot i has finished. */
  finishTime(i: number): number | null;
  /** Lap and next gate of bot i. */
  progress(i: number): { lap: number; gate: number };
  /** Bot indices in race order. */
  standings(): number[];
  onFinish(fn: (i: number) => void): void;
  dispose(): void;
}

export interface BotFieldOptions {
  course: Course;
  count: number;
  skill: [number, number];
  seed: number;
  world: WorldProvider;
}

export function localBotField(o: BotFieldOptions): BotField {
  const pack: BotPack = createBotPack(o.course, o.count, {
    skill: o.skill,
    seed: o.seed,
    drone: { world: o.world, effects: BOT_EFFECTS },
  });
  return {
    names: pack.bots.map((b) => b.name),
    models: pack.bots.map((b) => b.drone.model),
    drones: pack.bots.map((b) => b.drone),
    step: (dt) => pack.step(dt),
    pose: (i) => pack.bots[i]!.drone.pose(),
    finishTime: (i) => {
      const s = pack.bots[i]!.race.state;
      return s.status === "finished" ? s.elapsed : null;
    },
    progress: (i) => ({ lap: pack.bots[i]!.race.state.lap, gate: pack.bots[i]!.race.state.nextGate }),
    standings: () => pack.standings().map((b) => pack.bots.indexOf(b)),
    onFinish: (fn) => pack.bots.forEach((b, i) => b.race.on("finish", () => fn(i))),
    dispose: () => pack.dispose(),
  };
}

/**
 * Bots in a worker. The page sends each frame's time step and draws the latest poses it got back (a frame
 * behind, which nobody can see at 60 fps).
 */
export function workerBotField(o: BotFieldOptions & { track: Track; baked?: ColliderData }): BotField {
  // Names come from the same seeded shuffle: make the pack here too (cheap: it's never stepped).
  const names = createBotPack(o.course, o.count, { skill: o.skill, seed: o.seed }).bots.map((b) => b.name);
  const worker = new Worker(new URL("./bots.worker.ts", import.meta.url), { type: "module" });
  let poses: Float64Array | null = null;
  let finish: (number | null)[] = names.map(() => null);
  let order = names.map((_, i) => i);
  let laps = names.map(() => ({ lap: 0, gate: 0 }));
  const finishFns: ((i: number) => void)[] = [];
  let busy = false;
  let owed = 0;
  worker.onmessage = (e: MessageEvent<BotsOut>) => {
    const m = e.data;
    busy = false;
    poses = m.poses;
    order = m.standings;
    laps = m.progress;
    m.finish.forEach((t, i) => {
      if (t !== null && finish[i] === null) {
        finish[i] = t;
        finishFns.forEach((fn) => fn(i));
      }
    });
    finish = [...m.finish];
    // Time that passed while the worker was busy is sent with the next step, so bots never fall behind.
    if (owed > 0) send(0);
  };
  const post = (msg: BotsIn) => worker.postMessage(msg);
  post({ type: "init", track: o.track, baked: o.baked, count: o.count, skill: o.skill, seed: o.seed });
  const send = (dt: number) => {
    owed += dt;
    if (busy) return;
    busy = true;
    post({ type: "step", dt: owed });
    owed = 0;
  };
  return {
    names,
    models: names.map(() => presets.fiveInch),
    drones: [],
    step: send,
    pose(i) {
      if (!poses) return null;
      const k = i * 7;
      return {
        position: [poses[k]!, poses[k + 1]!, poses[k + 2]!],
        quaternion: [poses[k + 3]!, poses[k + 4]!, poses[k + 5]!, poses[k + 6]!],
      };
    },
    finishTime: (i) => finish[i] ?? null,
    progress: (i) => laps[i] ?? { lap: 0, gate: 0 },
    standings: () => order,
    onFinish: (fn) => void finishFns.push(fn),
    dispose: () => worker.terminate(),
  };
}
