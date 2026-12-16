/**
 * Racing a real-world track: the map (satellite, streets or light) with the gates and obstacles drawn over it, and
 * the drone flying in the track's baked world (terrain and buildings saved with the track), so runs verify.
 */
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import * as THREE from "three";
import { createDrone, type CameraView, type Drone, type DroneModel, type Quat, type Vec3 } from "@fpvdronejs/core";
import { attachMapLibre, createFloatingFrame, type MapFlight } from "@fpvdronejs/core/maplibre";
import { createThreeLayer, type ThreeLayer } from "@fpvdronejs/core/maplibre-three";
import { createModelMesh } from "@fpvdronejs/core/three";
import { createPerfMeter, type PerfMeter } from "./perf";
import { createOsd, type Osd, type OsdExtras } from "@fpvdronejs/core/osd";
import { createMotorAudio, type MotorAudio } from "@fpvdronejs/core/audio";
import { resolveCourse } from "@fpvdronejs/core/race";
import { setupDroneOptions, type DroneSetup } from "@fpvdronejs/core/setup";
import type { ColliderData } from "@fpvdronejs/core/collide";
import type { Settings } from "../app/store";
import { buildTrackWorld, type Track } from "../tracks";
import { buildProps } from "../maps/scene";
import { buildingDistances, enableTerrain, lightenMap, paintRoofs, styleFor } from "../world/world";
import { createPilotInput, type PilotInput } from "./input";
import { GAME_EFFECTS } from "./effects";
import { startSpawn, type FlightSession, type FrameHook, type Puppet, type ViewName } from "./session";

/** Wrap a three.js (y-up, -z forward) object for the map layer's ENU scene. */
function enu(object: THREE.Object3D): THREE.Group {
  const outer = new THREE.Group();
  const inner = new THREE.Group();
  inner.rotation.x = Math.PI / 2;
  inner.add(object);
  outer.add(inner);
  return outer;
}

export class WorldRaceSession implements FlightSession {
  readonly drone: Drone;
  readonly pilot: PilotInput | null;
  readonly course;
  paused = false;
  timeScale = 1;
  view: ViewName;
  osdExtras: () => OsdExtras = () => ({});
  private readonly map: maplibregl.Map;
  private layer: ThreeLayer | null = null;
  private flight: MapFlight | null = null;
  private readonly osd: Osd;
  private readonly perf: PerfMeter;
  private lighter: ReturnType<typeof lightenMap> | null = null;
  private readonly audio: MotorAudio;
  private readonly hooks = new Set<FrameHook>();
  private readonly frameRef = createFloatingFrame(0, 0);
  private raf = 0;
  private last = 0;
  private flashText = "";
  private flashUntil = 0;
  private disposed = false;
  private readonly mapEl: HTMLDivElement;

  constructor(
    host: HTMLElement,
    track: Track,
    baked: ColliderData,
    private readonly settings: Settings,
    setup: DroneSetup,
    options: { drone?: Drone } = {},
  ) {
    if (track.base.kind !== "real") throw new Error("not a real-world track");
    const base = track.base;
    this.course = track.course;
    this.view = settings.view === "los" ? "los" : settings.view;
    const world = buildTrackWorld(track, baked).world;
    this.pilot = options.drone ? null : createPilotInput(settings, host);
    this.drone =
      options.drone ??
      createDrone({
        ...setupDroneOptions(setup),
        rates: settings.rates,
        mode: settings.mode,
        world,
        spawn: startSpawn(track.course),
        input: this.pilot!.source,
        effects: GAME_EFFECTS,
      });

    this.mapEl = document.createElement("div");
    this.mapEl.className = "game-map";
    host.appendChild(this.mapEl);
    this.frameRef = createFloatingFrame(base.origin.lng, base.origin.lat);
    this.map = new maplibregl.Map({
      container: this.mapEl,
      style: styleFor(base.look),
      center: [base.origin.lng, base.origin.lat],
      zoom: 16,
      pitch: 60,
      maxPitch: 85,
      pixelRatio: Math.min(devicePixelRatio, settings.lowQuality ? 1 : 1.5),
      attributionControl: { compact: true },
    });
    paintRoofs(this.map);
    this.map.on("style.load", () => {
      if (this.disposed) return;
      enableTerrain(this.map);
      // As in World mode: buildings by distance (tall ones further), roof caps close by, no labels.
      this.lighter = lightenMap(this.map, buildingDistances[settings.buildingDistance]);
      if (!this.layer) {
        this.layer = createThreeLayer({
          drone: this.drone,
          frame: this.frameRef,
          gates: resolveCourse(track.course).gates,
          droneScale: 1,
        });
        if (track.props.length) this.layer.root.add(enu(buildProps(track.props)));
        this.map.addLayer(this.layer);
        this.flight = attachMapLibre(this.drone, this.map, {
          frame: this.frameRef,
          view: this.view as CameraView,
          recenterDistance: Infinity,
        });
      }
    });
    this.osd = createOsd(host);
    this.perf = createPerfMeter(host);
    this.audio = createMotorAudio(this.drone, { volume: settings.sound });
    if (settings.sound > 0) void this.audio.start().catch(() => undefined);
  }

  addFrameHook(hook: FrameHook) {
    this.hooks.add(hook);
    return () => this.hooks.delete(hook);
  }

  setActiveGate(index: number) {
    const gates = this.course.gates;
    this.layer?.root.traverse((o) => {
      if (o.name.startsWith("gate:")) o.userData.setActive?.(o.name === `gate:${gates[index]?.id}`);
    });
  }

  flash(text: string, seconds = 2) {
    this.flashText = text;
    this.flashUntil = performance.now() + seconds * 1000;
  }

  puppet(model: DroneModel, look: { color: number; opacity?: number }): Puppet {
    const group = enu(createModelMesh(model, look));
    group.visible = false;
    let added = false;
    return {
      setPose: (pose) => {
        if (!added && this.layer) {
          this.layer.root.add(group);
          added = true;
        }
        group.visible = !!pose;
        if (pose) {
          group.position.set(...(pose.position as Vec3));
          group.quaternion.set(...(pose.quaternion as Quat));
        }
      },
      dispose: () => group.removeFromParent(),
    };
  }

  cycleView() {
    const views: ViewName[] = ["fpv", "chase", "los"];
    this.setView(views[(views.indexOf(this.view) + 1) % views.length]!);
    this.flash(this.view.toUpperCase());
  }

  setView(view: ViewName) {
    this.view = view === "fpv" || view === "chase" || view === "los" ? view : "chase";
    this.flight?.setView(this.view as CameraView);
  }

  private frame = (now: number) => {
    if (this.disposed) return;
    const dt = this.last ? Math.min((now - this.last) / 1000, 0.1) : 0;
    this.last = now;
    const perf = this.perf;
    perf.begin("physics");
    if (!this.paused) this.drone.step(dt * this.timeScale);
    perf.end("physics");
    perf.begin("game");
    for (const h of this.hooks) h(this.paused ? 0 : dt, now);
    perf.end("game");
    perf.begin("camera");
    this.flight?.update();
    if (this.flight && this.lighter) {
      const [lng, lat] = this.flight.geoPosition();
      this.lighter.update(lng, lat);
    }
    perf.end("camera");
    this.layer?.setDroneVisible(this.view !== "fpv");
    this.audio.update();
    if (this.settings.osd) {
      const extras = this.osdExtras();
      const flash = now < this.flashUntil ? this.flashText : "";
      this.osd.update(this.drone.state, { ...extras, warning: flash || extras.warning || "" });
    }
    perf.frame(now, { extra: { map: "MapLibre" } });
    this.raf = requestAnimationFrame(this.frame);
  };

  start() {
    this.raf = requestAnimationFrame(this.frame);
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.perf.dispose();
    this.hooks.clear();
    this.flight?.detach();
    this.audio.dispose();
    this.osd.dispose();
    this.pilot?.dispose();
    this.map.remove();
    this.mapEl.remove();
    this.drone.dispose();
  }
}
