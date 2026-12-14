/**
 * Game modes on top of a Session. Each returns a small controller the UI polls for its overlay (`hud()`), and
 * reports results through callbacks.
 */
import * as THREE from "three";
import type { Drone, InputFrame, InputSource, Spawn, Vec3 } from "@fpvdronejs/core";
import {
  createRace,
  encodeGhost,
  encodeReplay,
  ghostPose,
  recordGhost,
  recordReplay,
  type Course,
  type Ghost,
  type RaceSession,
  type Replay,
} from "@fpvdronejs/core/race";
import { applyDroneState, createModelMesh } from "@fpvdronejs/core/three";
import { createBotPack, type BotPack } from "@fpvdronejs/core/autopilot";
import { createDroneContacts } from "@fpvdronejs/core/collide";
import { createChallenge, type Challenge } from "@fpvdronejs/core/challenge";
import { createAssist, type Assist } from "@fpvdronejs/core/assist";
import type { Session } from "./session";
import { startSpawn } from "./session";
import { cue } from "./cues";
import { sfx } from "./sfx";
import type { SchoolChallenge } from "../school/school";

export interface Hud {
  /** Big centred text (countdowns, results). */
  big?: string;
  /** Short status lines (top left). */
  lines?: string[];
  /** Objective list (training). */
  objectives?: { label: string; status: string; progress: number }[];
  /** Standings (bots). */
  standings?: { name: string; detail: string; you?: boolean }[];
}

export interface Mode {
  hud(): Hud;
  /** Start over (also bound to the radio's reset switch). */
  restart(): void;
  dispose(): void;
}

/** Watches the reset switch (rising edge). */
function onResetSwitch(drone: Drone, fn: () => void): () => boolean {
  let was = false;
  return () => {
    const now = Boolean(drone.lastInputFrame.switches.reset);
    const fire = now && !was;
    was = now;
    if (fire) fn();
    return fire;
  };
}

// ---- free flight ---------------------------------------------------------------------------------

export function freeFlight(session: Session, spawns: Spawn[]): Mode & { nextSpawn(): void } {
  let spawnIndex = 0;
  const reset = () => session.resetDrone(spawns[spawnIndex]);
  let was = false;
  const off = session.addFrameHook(() => {
    const now = Boolean(session.lastInput().switches.reset);
    if (now && !was) reset();
    was = now;
  });
  reset();
  return {
    hud: () => ({
      lines: session.drone.state.crashed ? ["Crashed: press reset (R) or hold turtle (X)"] : [],
    }),
    restart: reset,
    nextSpawn() {
      spawnIndex = (spawnIndex + 1) % spawns.length;
      reset();
      session.flash((spawns[spawnIndex] as Spawn & { name?: string }).name?.toUpperCase() ?? "SPAWN");
    },
    dispose: off,
  };
}

// ---- race ----------------------------------------------------------------------------------------

export interface RaceResult {
  totalTime: number;
  lapTimes: number[];
  bestLap: number;
  penalties: number;
  replay: Uint8Array;
  ghost: Uint8Array;
}

export interface RaceModeOptions {
  course: Course;
  info: Record<string, string | number>;
  /** A ghost to race against (from a previous best, or a shared link). */
  ghost?: Ghost | null;
  onFinish(result: RaceResult): void;
}

/** Holds throttle at zero during the countdown (recorded with the run, so replays match). */
function countdownGate(source: InputSource, open: () => boolean): InputSource {
  return {
    read(time): InputFrame {
      const f = source.read(time);
      return open() ? f : { ...f, throttle: 0, pitch: 0, roll: 0, yaw: 0 };
    },
    dispose: () => source.dispose?.(),
  };
}

export function raceMode(session: Session, options: RaceModeOptions): Mode {
  const drone = session.drone;
  const course = options.course;
  const spawn = startSpawn(course);
  const pilotSource = drone.input!;
  const race: RaceSession = createRace(drone, course);
  let phase: "grid" | "countdown" | "go" | "finished" = "grid";
  let countdownStart = 0;
  let recorder: ReturnType<typeof recordReplay> | null = null;
  let ghostRec: ReturnType<typeof recordGhost> | null = null;
  let raceStart = 0;
  let lastBeep = -1;
  let ghostMesh: THREE.Object3D | null = null;
  if (options.ghost) {
    ghostMesh = createModelMesh(drone.model, { color: 0x66ccff, opacity: 0.45 });
    ghostMesh.visible = false;
    session.scene.add(ghostMesh);
  }

  drone.input = countdownGate(pilotSource, () => phase === "go" || phase === "finished");

  const begin = () => {
    recorder?.stop();
    ghostRec?.stop();
    phase = "grid";
    lastBeep = -1;
    // Recording restarts the drone at the start with the clock at 0, so the run can be re-flown exactly.
    recorder = recordReplay(drone, options.info, { restart: spawn });
    ghostRec = null;
  };

  const subs = [
    race.on("start", (e) => {
      raceStart = e.time;
      ghostRec = recordGhost(drone, 30);
      sfx.beep(880, 0.12);
    }),
    race.on("gate", () => sfx.beep(1320, 0.05, 0.15)),
    race.on("missedGate", (e) => {
      session.flash(`MISSED ${e.gateId.toUpperCase()} +${e.penalty}S`);
      cue(`Missed gate ${e.gateId}`);
      sfx.beep(220, 0.25);
    }),
    race.on("lap", (e) => {
      session.flash(`LAP ${e.lap} ${e.lapTime.toFixed(2)}`);
      cue(`Lap ${e.lap}: ${e.lapTime.toFixed(2)} s`);
    }),
    race.on("finish", (e) => {
      phase = "finished";
      sfx.beep(1760, 0.3);
      cue(`Finished in ${e.totalTime.toFixed(2)} s`);
      const replay = recorder!.stop();
      recorder = null;
      const ghost = ghostRec?.stop();
      ghostRec = null;
      options.onFinish({
        totalTime: e.totalTime,
        lapTimes: e.lapTimes,
        bestLap: e.bestLap,
        penalties: e.penalties,
        replay: encodeReplay(replay),
        ghost: ghost ? encodeGhost(ghost) : new Uint8Array(),
      });
    }),
  ];
  const check = onResetSwitch(drone, () => begin());
  const off = session.addFrameHook(() => {
    check();
    session.map.setActiveGate(race.state.nextGate);
    const t = drone.state.time;
    if (phase === "grid" && drone.state.armed) {
      phase = "countdown";
      countdownStart = t;
    }
    if (phase === "countdown") {
      const n = 3 - Math.floor(t - countdownStart);
      if (n !== lastBeep && n > 0) {
        lastBeep = n;
        sfx.beep(660, 0.15);
        cue(String(n));
      }
      if (t - countdownStart >= 3) {
        phase = "go";
        sfx.beep(1320, 0.35);
        cue("Go");
      }
    }
    if (phase === "grid" && !drone.state.armed && drone.state.crashed) begin();
    if (ghostMesh && options.ghost) {
      const running = race.state.status === "running";
      const pose = running ? ghostPose(options.ghost, t - raceStart) : null;
      ghostMesh.visible = !!pose;
      if (pose) applyDroneState(ghostMesh, pose);
    }
  });
  session.osdExtras = () => {
    const s = race.state;
    return {
      ...(s.status !== "waiting" ? { timer: s.elapsed } : {}),
      lap: { lap: Math.max(1, s.lap), laps: s.laps, lapTime: s.currentLapTime, bestLap: s.bestLap },
    };
  };
  begin();

  return {
    hud() {
      const t = drone.state.time;
      if (phase === "grid")
        return {
          big: drone.state.crashed ? "" : "ARM TO START",
          lines: [`${course.name} · ${course.laps} lap${course.laps > 1 ? "s" : ""}`],
        };
      if (phase === "countdown") return { big: String(Math.max(1, 3 - Math.floor(t - countdownStart))) };
      if (phase === "go" && t - countdownStart < 3.8) return { big: "GO" };
      if (drone.state.crashed && phase === "go") return { lines: ["Crashed: press reset (R) to restart the run"] };
      return {};
    },
    restart: begin,
    dispose() {
      off();
      subs.forEach((u) => u());
      recorder?.stop();
      ghostRec?.stop();
      race.dispose();
      ghostMesh?.removeFromParent();
      drone.input = pilotSource;
      session.osdExtras = () => ({});
    },
  };
}

// ---- bots ----------------------------------------------------------------------------------------

export interface BotRaceOptions {
  course: Course;
  count: number;
  skill: [number, number];
  onFinish(place: number, time: number, field: { name: string; time: number | null }[]): void;
}

export function botRace(session: Session, options: BotRaceOptions): Mode {
  const drone = session.drone;
  const course = options.course;
  const pilotSource = drone.input!;
  let pack: BotPack | null = null;
  let contacts: ReturnType<typeof createDroneContacts> | null = null;
  let race: RaceSession | null = null;
  let meshes: THREE.Object3D[] = [];
  let phase: "grid" | "countdown" | "go" | "finished" = "grid";
  let countdownStart = 0;
  let lastBeep = -1;
  let seed = 1;
  let finishOrder: string[] = [];

  drone.input = countdownGate(pilotSource, () => phase === "go" || phase === "finished");

  const setup = () => {
    pack?.dispose();
    contacts?.dispose();
    race?.dispose();
    meshes.forEach((m) => m.removeFromParent());
    finishOrder = [];
    phase = "grid";
    lastBeep = -1;
    race = createRace(drone, course);
    pack = createBotPack(course, options.count, {
      skill: options.skill,
      seed: seed++,
      drone: { world: session.mapWorld.world, effects: { battery: true, propwash: 1, groundEffect: true } },
    });
    // The player starts at the front; the bots on the grid behind.
    drone.reset(startSpawn(course));
    contacts = createDroneContacts([drone, ...pack.bots.map((b) => b.drone)]);
    meshes = pack.bots.map((b, i) => {
      const m = createModelMesh(b.drone.model, { color: [0xff6b6b, 0x6aa7ff, 0xffd166, 0x5fd08f, 0xc77dff][i % 5]! });
      m.traverse((o) => (o.castShadow = true));
      session.scene.add(m);
      return m;
    });
    for (const b of pack.bots) {
      b.race.on("finish", () => finishOrder.push(b.name));
    }
    race.on("finish", (e) => {
      phase = "finished";
      finishOrder.push("You");
      const place = finishOrder.indexOf("You") + 1;
      sfx.beep(1760, 0.3);
      cue(`Finished ${ordinal(place)}`);
      options.onFinish(
        place,
        e.totalTime,
        pack!
          .standings()
          .map((b) => ({ name: b.name, time: b.race.state.status === "finished" ? b.race.state.elapsed : null })),
      );
    });
    race.on("missedGate", (e) => session.flash(`MISSED ${e.gateId.toUpperCase()}`));
  };

  const check = onResetSwitch(drone, setup);
  const off = session.addFrameHook((dt) => {
    check();
    if (!pack || !race) return;
    session.map.setActiveGate(race.state.nextGate);
    const t = drone.state.time;
    if (phase === "grid" && drone.state.armed) {
      phase = "countdown";
      countdownStart = t;
    }
    if (phase === "countdown") {
      const n = 3 - Math.floor(t - countdownStart);
      if (n !== lastBeep && n > 0) {
        lastBeep = n;
        sfx.beep(660, 0.15);
      }
      if (t - countdownStart >= 3) {
        phase = "go";
        sfx.beep(1320, 0.35);
      }
    }
    // Bots wait on the grid until GO.
    if (phase === "go" || phase === "finished") pack.step(dt);
    pack.bots.forEach((b, i) => applyDroneState(meshes[i]!, b.drone.pose()));
  });
  session.osdExtras = () => {
    const s = race?.state;
    if (!s) return {};
    return {
      ...(s.status !== "waiting" ? { timer: s.elapsed } : {}),
      lap: { lap: Math.max(1, s.lap), laps: s.laps, lapTime: s.currentLapTime, bestLap: s.bestLap },
    };
  };
  setup();

  return {
    hud() {
      const t = drone.state.time;
      if (phase === "grid") return { big: "ARM TO START", lines: [`${course.name} · ${options.count} bots`] };
      if (phase === "countdown") return { big: String(Math.max(1, 3 - Math.floor(t - countdownStart))) };
      const you = {
        name: "You",
        lap: race!.state.lap,
        gate: race!.state.nextGate,
        finished: race!.state.status === "finished",
      };
      const all = [
        ...pack!.bots.map((b) => ({
          name: b.name,
          lap: b.race.state.lap,
          gate: b.race.state.nextGate,
          finished: b.race.state.status === "finished",
        })),
        you,
      ];
      const done = (n: string) => finishOrder.indexOf(n);
      all.sort((a, b) => {
        const fa = done(a.name);
        const fb = done(b.name);
        if (fa >= 0 || fb >= 0) return (fa < 0 ? 99 : fa) - (fb < 0 ? 99 : fb);
        return b.lap * 100 + b.gate - (a.lap * 100 + a.gate);
      });
      return {
        ...(phase === "go" && t - countdownStart < 3.8 ? { big: "GO" } : {}),
        standings: all.map((r) => ({
          name: r.name,
          detail: r.finished ? "finished" : `lap ${Math.max(1, r.lap)}`,
          you: r.name === "You",
        })),
      };
    },
    restart: setup,
    dispose() {
      off();
      pack?.dispose();
      contacts?.dispose();
      race?.dispose();
      meshes.forEach((m) => m.removeFromParent());
      drone.input = pilotSource;
      session.osdExtras = () => ({});
    },
  };
}

const ordinal = (n: number) => `${n}${n === 1 ? "st" : n === 2 ? "nd" : n === 3 ? "rd" : "th"}`;

// ---- training ------------------------------------------------------------------------------------

export interface TrainingOptions {
  challenge: SchoolChallenge;
  onResult(passed: boolean, stars: number, score: number, reason?: string): void;
}

export function trainingMode(session: Session, options: TrainingOptions): Mode {
  const drone = session.drone;
  const def = options.challenge;
  let assist: Assist | null = null;
  if (def.flightMode !== "acro" && def.flightMode !== "angle" && def.flightMode !== "horizon") {
    assist = createAssist(drone, { sensors: "ideal", maxTilt: 30 });
  }
  const markers = new THREE.Group();
  session.scene.add(markers);
  for (const m of def.markers ?? []) markers.add(markerMesh(m));

  let challenge: Challenge = createChallenge(drone, def.objectives(), { startOn: def.startOn ?? "arm" });
  const wire = (c: Challenge) => {
    c.on("objective", (e) => {
      if (e.objective.status === "done") {
        sfx.beep(1320, 0.08);
        cue(`Done: ${e.objective.label}`);
      }
    });
    c.on("pass", (e) => {
      sfx.beep(1760, 0.3);
      cue(`Passed with ${e.stars} star${e.stars === 1 ? "" : "s"}`);
      options.onResult(true, e.stars, e.score);
    });
    c.on("fail", (e) => {
      sfx.beep(220, 0.3);
      cue(`Failed: ${e.reason}`);
      options.onResult(false, 0, 0, e.reason);
    });
  };
  wire(challenge);

  const restart = () => {
    challenge.dispose();
    drone.reset(def.spawn);
    drone.setMode(def.flightMode);
    challenge = createChallenge(drone, def.objectives(), { startOn: def.startOn ?? "arm" });
    wire(challenge);
  };
  const check = onResetSwitch(drone, restart);
  const off = session.addFrameHook(() => check());
  session.osdExtras = () => (challenge.state.status === "running" ? { timer: challenge.state.time } : {});
  restart();

  return {
    hud() {
      const s = challenge.state;
      return {
        ...(s.status === "waiting" ? { big: def.startOn === "now" ? "" : "ARM TO START" } : {}),
        lines: [def.title, def.hint],
        objectives: s.objectives.map((o) => ({ label: o.label, status: o.status, progress: o.progress })),
      };
    },
    restart,
    dispose() {
      off();
      challenge.dispose();
      assist?.dispose();
      markers.removeFromParent();
      session.osdExtras = () => ({});
      drone.setMode("acro");
    },
  };
}

export type Marker =
  | { kind: "box"; min: Vec3; max: Vec3; color?: number }
  | { kind: "ball"; at: Vec3; radius: number; color?: number }
  | { kind: "ring"; at: Vec3; radius: number; color?: number };

function markerMesh(m: Marker): THREE.Object3D {
  const color = m.color ?? 0x4aa3ff;
  const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.25, depthWrite: false });
  const edge = new THREE.LineBasicMaterial({ color });
  if (m.kind === "box") {
    const size = [m.max[0] - m.min[0], m.max[1] - m.min[1], m.max[2] - m.min[2]];
    const geo = new THREE.BoxGeometry(size[0], size[2], size[1]);
    const g = new THREE.Group();
    g.add(new THREE.Mesh(geo, mat), new THREE.LineSegments(new THREE.EdgesGeometry(geo), edge));
    g.position.set((m.min[0] + m.max[0]) / 2, (m.min[2] + m.max[2]) / 2, -(m.min[1] + m.max[1]) / 2);
    return g;
  }
  if (m.kind === "ball") {
    const mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(m.radius, 2), mat);
    mesh.position.set(m.at[0], m.at[2], -m.at[1]);
    return mesh;
  }
  const ring = new THREE.Mesh(new THREE.TorusGeometry(m.radius, 0.08, 8, 40), new THREE.MeshBasicMaterial({ color }));
  ring.position.set(m.at[0], m.at[2], -m.at[1]);
  return ring;
}

// ---- replay viewer -------------------------------------------------------------------------------

export interface ReplayViewer extends Mode {
  readonly time: number;
  readonly duration: number;
  seek(t: number): void;
}

/** Plays back a run on the session's drone (created with `createReplayDrone`), with seeking. */
export function replayMode(session: Session, ctx: { replay: Replay; course: Course }): ReplayViewer {
  const drone = session.drone;
  const meta = ctx.replay.meta;
  const race = createRace(drone, ctx.course);
  const duration = (ctx.replay.frames.at(-1)?.time ?? 0) + 1;
  const off = session.addFrameHook(() => {
    session.map.setActiveGate(race.state.nextGate);
    if (drone.state.time >= duration) session.paused = true;
  });
  session.osdExtras = () => {
    const s = race.state;
    return {
      ...(s.status !== "waiting" ? { timer: s.elapsed } : {}),
      lap: { lap: Math.max(1, s.lap), laps: s.laps, lapTime: s.currentLapTime, bestLap: s.bestLap },
    };
  };
  const seek = (t: number) => {
    const target = Math.max(0, Math.min(duration, t));
    if (target < drone.state.time) drone.reset(meta.spawn, { time: 0, armSwitchHeld: meta.armSwitchHeld ?? false });
    const dt = 1 / drone.stepHz;
    while (drone.state.time + dt / 2 < target) drone.step(dt);
  };
  return {
    get time() {
      return drone.state.time;
    },
    duration,
    seek,
    hud: () => ({}),
    restart: () => {
      seek(0);
      session.paused = false;
    },
    dispose() {
      off();
      race.dispose();
      session.osdExtras = () => ({});
    },
  };
}
