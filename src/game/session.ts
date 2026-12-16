/**
 * A flight session on a hand-built map: renderer, scene, drone, controls, OSD, sound, video look and cameras. Game
 * modes (free flight, race, training, bots, replay) plug in on top through `addFrameHook` and `osdExtras`.
 */
import * as THREE from "three";
import { createDrone, type CameraView, type Drone, type InputSource, type Spawn } from "@fpvdronejs/core";
import {
  applyCameraPose,
  applyDroneState,
  createFpvCameraPass,
  createGoggles,
  createModelMesh,
  createVideoLinkPass,
  createWindParticles,
  type Goggles,
} from "@fpvdronejs/core/three";
import { createOsd, type Osd, type OsdExtras } from "@fpvdronejs/core/osd";
import { createMotorAudio, type MotorAudio } from "@fpvdronejs/core/audio";
import { createVideoLink, type VideoLink } from "@fpvdronejs/core/fx";
import { cinematic, followCamera, orbitCamera, trackside, type CameraRig } from "@fpvdronejs/core/camera";
import { setupDroneOptions, type DroneSetup } from "@fpvdronejs/core/setup";
import type { Course } from "@fpvdronejs/core/race";
import { resolveCourse } from "@fpvdronejs/core/race";
import type { WeatherOptions } from "@fpvdronejs/core/wind";
import { buildMapWorld, type MapLayout, type MapWorld } from "../maps/layout";
import { buildMapScene, type MapScene } from "../maps/scene";
import type { Settings } from "../app/store";
import { createPilotInput, type PilotInput } from "./input";
import { connectDrone, type RemoteDrone } from "@fpvdronejs/core/worker";
import type { DroneEvents, DroneModel, InputFrame, Quat, Vec3 } from "@fpvdronejs/core";
import type { PhysicsInit } from "./physics.worker";
import { createPerfMeter, type PerfMeter } from "./perf";
import { cue } from "./cues";

import { GAME_EFFECTS } from "./effects";
export { GAME_EFFECTS };

export type ViewName = CameraView | "follow" | "orbit" | "trackside" | "cinematic";

export interface SessionOptions {
  host: HTMLElement;
  map: MapLayout;
  course?: Course;
  settings: Settings;
  setup: DroneSetup;
  spawn?: Spawn;
  /** Wind override (`null` for still air). Default: the map's. */
  wind?: WeatherOptions | null;
  /** Use this input instead of the pilot's controls (replays). */
  input?: InputSource;
  /** Use this drone instead of creating one (replays). */
  drone?: Drone;
  /** Crashes disarm (default) or leave the quad armed for turtle mode. */
  crashDisarms?: boolean;
  /** Run the physics in a worker (free flight only: modes that hook into the drone need it on this thread). */
  worker?: boolean;
}

export type FrameHook = (dt: number, now: number) => void;

/** A drone-shaped mesh placed from poses (ghosts, bots). */
export interface Puppet {
  setPose(pose: { position: Readonly<Vec3>; quaternion: Readonly<Quat> } | null): void;
  dispose(): void;
}

/** What race and bot modes need from wherever they run (the 3D maps or the real-world map). */
export interface RaceHost {
  readonly drone: Drone;
  paused: boolean;
  addFrameHook(hook: FrameHook): () => void;
  setActiveGate(index: number): void;
  flash(text: string, seconds?: number): void;
  osdExtras: () => OsdExtras;
  puppet(model: DroneModel, look: { color: number; opacity?: number }): Puppet;
}

/** What the flight view drives. */
export interface FlightSession extends RaceHost {
  view: ViewName;
  readonly course?: Course;
  readonly pilot: PilotInput | null;
  start(): void;
  dispose(): void;
  cycleView(): void;
  setView(view: ViewName): void;
  timeScale: number;
}

export class Session implements FlightSession {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(100, 1, 0.01, 6000);
  readonly map: MapScene;
  mapWorld: MapWorld;
  private readonly layout: MapLayout;
  readonly drone: Drone;
  readonly pilot: PilotInput | null;
  readonly osd: Osd;
  readonly audio: MotorAudio;
  readonly link: VideoLink;
  readonly goggles: Goggles;
  readonly droneMesh = new THREE.Group();
  view: ViewName;
  paused = false;
  /** Playback speed (replays). */
  timeScale = 1;
  /** Modes set this to steer the OSD (timer, lap, warnings). */
  osdExtras: () => OsdExtras = () => ({});
  /** Text shown in the middle of the OSD for a moment. */
  private flashText = "";
  private flashUntil = 0;
  private readonly hooks = new Set<FrameHook>();
  private readonly lens: ReturnType<typeof createFpvCameraPass>;
  private readonly linkPass: ReturnType<typeof createVideoLinkPass>;
  private readonly wind: ReturnType<typeof createWindParticles> | null;
  private rig: CameraRig | null = null;
  private rigView: ViewName | null = null;
  private last = 0;
  private readonly resize: () => void;
  private readonly settings: Settings;
  private disposed = false;
  readonly course?: Course;
  /** The drone in a worker, when physics runs off the main thread (`drone` then mirrors its state). */
  readonly remote: RemoteDrone | null = null;
  private worker: Worker | null = null;
  private lastPilotFrame: InputFrame | null = null;
  private readonly perf: PerfMeter;
  private frameCount = 0;

  constructor(options: SessionOptions) {
    const { host, map, settings } = options;
    this.settings = settings;
    this.course = options.course;
    this.layout = map;
    this.renderer = new THREE.WebGLRenderer({ antialias: !settings.lowQuality, powerPreference: "high-performance" });
    // Full Retina resolution is 4× the pixels of 1×; 1.5× looks the same in a moving FPV picture.
    this.renderer.setPixelRatio(settings.lowQuality ? 1 : Math.min(devicePixelRatio, 1.5));
    this.renderer.shadowMap.enabled = !settings.lowQuality;
    // Plain PCF (soft shadows sample many more texels), redrawn every other frame (see frame()).
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.domElement.className = "game-canvas";
    // Several passes draw each frame (lens, video link): count them all, reset once per frame.
    this.renderer.info.autoReset = false;
    host.appendChild(this.renderer.domElement);
    this.perf = createPerfMeter(host);

    this.map = buildMapScene(map, options.course, this.scene);
    this.scene.add(this.map.root);
    this.mapWorld = buildMapWorld(map, {
      ...(options.course ? { course: options.course } : {}),
      ...(options.wind !== undefined ? { wind: options.wind } : {}),
    });

    const spawn = options.spawn ?? (options.course ? startSpawn(options.course) : map.spawns[0]!);
    this.pilot = options.input || options.drone ? null : createPilotInput(settings, host);
    this.drone =
      options.drone ??
      createDrone({
        ...setupDroneOptions(options.setup),
        rates: settings.rates,
        mode: settings.mode,
        world: this.mapWorld.world,
        spawn,
        input: options.input ?? this.pilot!.source,
        effects: GAME_EFFECTS,
        crash: { disarm: options.crashDisarms ?? true },
      });
    if (options.drone && !options.drone.world) this.drone.world = this.mapWorld.world;

    if (options.worker && this.pilot && typeof Worker !== "undefined") {
      // The local drone becomes a mirror: never stepped, its state copied from the worker's every frame.
      this.worker = new Worker(new URL("./physics.worker.ts", import.meta.url), { type: "module" });
      const source = this.pilot.source;
      const init: PhysicsInit = {
        mapId: map.id,
        ...(options.course ? { course: options.course } : {}),
        setup: options.setup,
        rates: settings.rates,
        mode: settings.mode,
        spawn,
        ...(options.wind !== undefined ? { wind: options.wind } : {}),
        crashDisarms: options.crashDisarms ?? true,
      };
      this.remote = connectDrone(this.worker, {
        init,
        input: { read: (t) => (this.lastPilotFrame = source.read(t)) },
      });
      this.drone.input = undefined;
      this.drone.alpha = 1;
      const names: (keyof DroneEvents)[] = ["arm", "disarm", "crash", "touchdown", "collision", "reset", "trigger"];
      for (const name of names) this.remote.on(name, (e) => this.drone.events.emit(name, e as never));
    }

    this.droneMesh.add(createModelMesh(this.drone.model));
    this.droneMesh.traverse((o) => (o.castShadow = true));
    this.scene.add(this.droneMesh);

    this.osd = createOsd(host);
    this.audio = createMotorAudio(this.drone, {
      volume: settings.sound,
      listener: () => (this.view === "fpv" ? this.drone.state.position : this.listenerPosition()),
    });
    if (settings.sound > 0) void this.audio.start().catch(() => undefined);
    this.link = createVideoLink(this.drone, {
      receiver: [...spawn.position],
      system: settings.video === "digital" ? "digital" : "analog",
    });
    this.linkPass = createVideoLinkPass(this.renderer);
    this.lens = createFpvCameraPass(this.renderer, this.drone);
    this.lens.setEnabled(settings.lens);
    this.goggles = createGoggles(this.renderer, this.drone, {
      draw: (target, s, cam) => this.lens.render(s, cam, target),
    });
    this.wind = this.mapWorld.world.wind
      ? createWindParticles((p, t) => this.mapWorld.world.wind!(p as [number, number, number], t), {
          count: settings.lowQuality ? 300 : 700,
          opacity: 0.18,
        })
      : null;
    if (this.wind) this.scene.add(this.wind.object);
    this.view = settings.view;

    this.drone.on("crash", (e) => cue(`Crash · ${e.speed.toFixed(0)} m/s`));
    this.drone.on("arm", () => cue("Armed"));
    this.drone.on("disarm", () => cue("Disarmed"));

    this.resize = () => {
      const w = host.clientWidth || innerWidth;
      const h = host.clientHeight || innerHeight;
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
      this.linkPass.setSize(w, h);
      this.lens.setSize(w, h);
      this.osd.resize();
    };
    window.addEventListener("resize", this.resize);
    this.resize();
  }

  /** Point a few metres behind the drone (for sound in third-person views). */
  private listenerPosition(): [number, number, number] {
    const p = this.camera.position;
    return [p.x, -p.z, p.y];
  }

  /** The pilot's latest input (works with worker physics too). */
  lastInput(): InputFrame {
    return this.remote ? (this.lastPilotFrame ?? this.drone.lastInputFrame) : this.drone.lastInputFrame;
  }

  /** Reset the drone (in the worker, when physics runs there). */
  resetDrone(spawn?: Spawn) {
    if (this.remote) this.remote.reset(spawn);
    else this.drone.reset(spawn);
  }

  /** Change the wind (e.g. to live weather). Not for recorded runs: leaderboards use the map's own wind. */
  setWind(wind: WeatherOptions | null) {
    this.mapWorld = buildMapWorld(this.layout, { ...(this.course ? { course: this.course } : {}), wind });
    this.drone.world = this.mapWorld.world;
    void this.remote?.command("setWind", wind);
  }

  setActiveGate(index: number) {
    this.map.setActiveGate(index);
  }

  puppet(model: DroneModel, look: { color: number; opacity?: number }): Puppet {
    const mesh = createModelMesh(model, look);
    mesh.traverse((o) => (o.castShadow = look.opacity === undefined));
    mesh.visible = false;
    this.scene.add(mesh);
    return {
      setPose(pose) {
        mesh.visible = !!pose;
        if (pose) applyDroneState(mesh, pose as { position: Vec3; quaternion: Quat });
      },
      dispose: () => mesh.removeFromParent(),
    };
  }

  flash(text: string, seconds = 2) {
    this.flashText = text;
    this.flashUntil = performance.now() + seconds * 1000;
  }

  addFrameHook(hook: FrameHook): () => void {
    this.hooks.add(hook);
    return () => this.hooks.delete(hook);
  }

  setView(view: ViewName) {
    this.view = view;
    this.rig = null;
    this.rigView = null;
  }

  cycleView() {
    const views: ViewName[] = [
      "fpv",
      "chase",
      "follow",
      "los",
      "orbit",
      ...(this.course ? (["trackside", "cinematic"] as const) : []),
    ];
    this.setView(views[(views.indexOf(this.view) + 1) % views.length]!);
    this.flash(this.view.toUpperCase());
  }

  /** Swap the drone model (after a setup change). */
  refreshModel() {
    this.droneMesh.clear();
    this.droneMesh.add(createModelMesh(this.drone.model));
    this.droneMesh.traverse((o) => (o.castShadow = true));
  }

  private rigFor(view: ViewName): CameraRig | null {
    if (this.rigView === view && this.rig) return this.rig;
    this.rigView = view;
    const target = this.drone;
    if (view === "follow") this.rig = followCamera(target, { world: this.mapWorld.world, distance: 3.5 });
    else if (view === "orbit") this.rig = orbitCamera(target, { distance: 4, spin: 12, world: this.mapWorld.world });
    else if (view === "trackside" && this.course) {
      // Cameras beside every other gate, at head height, a few metres off the line.
      const points = resolveCourse(this.course)
        .gates.filter((_, i) => i % 2 === 0)
        .map((g) => [g.position[0] + 6, g.position[1] - 4, 1.7] as [number, number, number]);
      this.rig = trackside(points, { world: this.mapWorld.world })(target);
    } else if (view === "cinematic" && this.course) {
      // A slow crane move round the course, always looking at the drone.
      const gates = resolveCourse(this.course).gates;
      const xs = gates.map((g) => g.position[0]);
      const ys = gates.map((g) => g.position[1]);
      const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
      const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
      const r = Math.max(30, (Math.max(...xs) - Math.min(...xs) + Math.max(...ys) - Math.min(...ys)) / 2);
      const keys = Array.from({ length: 9 }, (_, i) => {
        const a = (i / 8) * 2 * Math.PI;
        return {
          time: i * 6,
          position: [cx + Math.cos(a) * r, cy + Math.sin(a) * r, 8 + 10 * (i % 2)] as [number, number, number],
          fov: 40,
        };
      });
      this.rig = cinematic(keys, target, { loop: true });
    } else this.rig = null;
    return this.rig;
  }

  /** Run one frame: physics (unless paused), hooks, cameras, render. */
  frame(now: number) {
    if (this.disposed) return;
    const dt = this.last ? Math.min((now - this.last) / 1000, 0.1) : 0;
    this.last = now;
    const perf = this.perf;
    perf.begin("physics");
    if (this.remote) {
      if (!this.paused) this.remote.step(dt);
      const st = this.remote.state;
      if (st) mirrorState(this.drone, st);
    } else if (!this.paused) this.drone.step(dt * this.timeScale);
    perf.end("physics");
    perf.begin("game");
    for (const h of this.hooks) h(this.paused ? 0 : dt, now);

    const pose = this.drone.pose();
    applyDroneState(this.droneMesh, pose);
    this.map.follow(pose.position[0], pose.position[1], pose.position[2]);
    const rig = this.rigFor(this.view);
    if (rig) applyCameraPose(this.camera, rig.update(dt));
    else if (this.settings.video !== "clean" && this.view === "fpv") {
      this.link.update();
      applyCameraPose(this.camera, this.link.camera("fpv"));
    } else applyCameraPose(this.camera, this.drone.camera(this.view as CameraView));
    this.droneMesh.visible = this.view !== "fpv";
    this.wind?.update(pose.position, this.drone.state.time, dt);
    this.audio.update();

    perf.end("game");
    perf.begin("render");
    this.renderer.info.reset();
    this.renderer.shadowMap.needsUpdate = (this.frameCount++ & 1) === 0;
    const fpv = this.view === "fpv";
    if (!this.goggles.render(this.scene, now)) {
      if (fpv && this.settings.video !== "clean") {
        this.linkPass.render(
          this.scene,
          this.camera,
          this.link.state,
          this.lens.enabled ? (t) => this.lens.render(this.scene, this.camera, t) : undefined,
        );
      } else if (fpv && this.lens.enabled) this.lens.render(this.scene, this.camera);
      else this.renderer.render(this.scene, this.camera);
    }
    perf.end("render");

    perf.begin("osd");
    if (this.settings.osd) {
      const extras = this.osdExtras();
      const flash = now < this.flashUntil ? this.flashText : "";
      this.osd.update(this.drone.state, { ...extras, warning: flash || extras.warning || "" });
    } else this.osd.update(this.drone.state, { warning: "" });
    perf.end("osd");
    const info = this.renderer.info;
    perf.frame(now, {
      calls: info.render.calls,
      triangles: info.render.triangles,
      extra: { physics: this.remote ? "worker" : "main", geoms: info.memory.geometries },
    });
  }

  /** Drive `frame` from the renderer's loop (works in and out of VR). */
  start() {
    this.renderer.setAnimationLoop((t) => this.frame(t));
  }

  stop() {
    this.renderer.setAnimationLoop(null);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.stop();
    this.perf.dispose();
    window.removeEventListener("resize", this.resize);
    this.hooks.clear();
    this.audio.dispose();
    this.goggles.dispose();
    this.pilot?.dispose();
    this.map.dispose();
    this.wind?.object.removeFromParent();
    this.osd.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
    this.remote?.dispose();
    this.worker?.terminate();
    this.drone.dispose();
  }
}

/** Spawn on a course's start position. */
export function startSpawn(course: Course): Spawn {
  const r = resolveCourse(course);
  return { position: r.start.position, yaw: r.start.yaw };
}

/** Copy a worker snapshot into the local mirror drone (in place, so everything holding `drone.state` sees it). */
function mirrorState(drone: Drone, from: Drone["state"]) {
  const to = drone.state as unknown as Record<string, unknown>;
  for (const [k, v] of Object.entries(from)) {
    const cur = to[k];
    if (Array.isArray(v) && Array.isArray(cur) && cur.length === v.length && typeof v[0] !== "object") {
      for (let i = 0; i < v.length; i++) cur[i] = v[i];
    } else to[k] = v;
  }
}
