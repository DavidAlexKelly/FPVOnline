/**
 * The editor's view for real-world tracks: the real map (satellite by default), with the track drawn over it in a
 * three.js layer. Click to place; drag the selected gate or obstacle to move it (the map stops panning while you
 * do). Heights come from real terrain.
 */
import type maplibregl from "maplibre-gl";
import * as THREE from "three";
import { createGateMesh, createModelMesh } from "@fpvdronejs/core/three";
import { createLocalFrame, demTileWorld, type DemTileWorld, type LocalFrame } from "@fpvdronejs/core/maplibre";
import { createThreeLayer, type ThreeLayer } from "@fpvdronejs/core/maplibre-three";
import { coursePath } from "@fpvdronejs/core/autopilot";
import { ghostPose, resolveCourse, type Ghost } from "@fpvdronejs/core/race";
import { presets } from "@fpvdronejs/core";
import { buildProps } from "../maps/scene";
import type { Track } from "../tracks";
import { createWorldMap, DEM_URL } from "../world/world";
import type { Selection } from "./model";
import type { EditorView, EditorViewEvents, PickTarget } from "./view3d";

const enu = (object: THREE.Object3D) => {
  const outer = new THREE.Group();
  const inner = new THREE.Group();
  inner.rotation.x = Math.PI / 2;
  inner.add(object);
  outer.add(inner);
  return outer;
};

export interface MapEditorView extends EditorView {
  readonly map: maplibregl.Map;
  readonly frame: LocalFrame;
  readonly dem: DemTileWorld;
  /** Ground height (terrain) at a local point, metres above sea level. */
  ground(x: number, y: number): number;
}

export function createEditorViewMap(host: HTMLElement, track: Track, events: EditorViewEvents): MapEditorView {
  if (track.base.kind !== "real") throw new Error("not a real-world track");
  const { origin, look } = track.base;
  const el = document.createElement("div");
  el.className = "editor-map";
  host.appendChild(el);
  const map = createWorldMap(el, { name: "", lng: origin.lng, lat: origin.lat }, { look });
  map.jumpTo({ zoom: 16.5, pitch: 50 });
  const frame = createLocalFrame(origin.lng, origin.lat);
  const dem = demTileWorld({ url: DEM_URL, encoding: "terrarium", frame, zoom: 14, maxZoom: 15 });
  void dem.ready(0, 0, 600);
  let layer: ThreeLayer | null = null;
  const root = new THREE.Group();
  let current = track;
  let selection: Selection = null;
  let lastGround = 0;

  const ground = (x: number, y: number) => {
    const g = dem.groundHeight(x, y);
    if (g !== undefined && g !== null) return (lastGround = g);
    const [lng, lat] = frame.toGeo(x, y);
    const t = map.queryTerrainElevation?.([lng, lat]);
    return t ?? lastGround;
  };

  map.on("style.load", () => {
    if (layer) return;
    layer = createThreeLayer({ frame });
    layer.root.add(root);
    map.addLayer(layer);
  });

  function rebuild(t: Track, sel: Selection, issues: Set<number>) {
    current = t;
    selection = sel;
    root.clear();
    if (t.props.length) root.add(enu(buildProps(t.props)));
    const gates = resolveCourse(t.course).gates;
    gates.forEach((g, index) => {
      const mesh = createGateMesh({ ...g, position: [0, 0, 0], rotation: [0, 0, 0, 1] });
      const selected = sel?.kind === "gate" && sel.index === index;
      mesh.userData.setActive?.(selected || issues.has(index));
      const group = enu(mesh);
      group.position.set(...g.position);
      group.quaternion.set(...g.rotation);
      root.add(group);
    });
    const s = t.course.start;
    const pad = new THREE.Mesh(
      new THREE.CylinderGeometry(1.2, 1.2, 0.1, 24),
      new THREE.MeshBasicMaterial({ color: sel?.kind === "start" ? 0xff7a3a : 0x4aa3ff }),
    );
    pad.rotation.x = Math.PI / 2;
    pad.position.set(s.position[0], s.position[1], s.position[2] + 0.1);
    root.add(pad);
    if (gates.length >= 2) {
      const { path } = coursePath(gates, 14);
      const pts = [s.position, ...path, path[0]!].map((p) => new THREE.Vector3(p[0], p[1], p[2]));
      const line = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(new THREE.CatmullRomCurve3(pts).getPoints(pts.length * 8)),
        new THREE.LineBasicMaterial({ color: 0xffd166 }),
      );
      root.add(line);
    }
    map.triggerRepaint();
  }

  // Picking in screen space: the nearest gate / obstacle / start within 24 px of the pointer.
  const screen = (x: number, y: number, z: number) => {
    const [lng, lat] = frame.toGeo(x, y);
    const p = map.project([lng, lat]);
    void z;
    return p;
  };
  const pick = (px: number, py: number): PickTarget | null => {
    let best: { target: PickTarget; d: number } | null = null;
    const consider = (target: PickTarget, x: number, y: number, z: number) => {
      const p = screen(x, y, z);
      const d = Math.hypot(p.x - px, p.y - py);
      if (d < 24 && (!best || d < best.d)) best = { target, d };
    };
    current.course.gates.forEach((g, index) =>
      consider({ kind: "gate", index }, g.position[0], g.position[1], g.position[2]),
    );
    current.props.forEach((p, index) => consider({ kind: "prop", index }, p.at[0], p.at[1], p.at[2]));
    const s = current.course.start.position;
    consider({ kind: "start" }, s[0], s[1], s[2]);
    return (best as { target: PickTarget } | null)?.target ?? null;
  };
  const local = (e: { lngLat: { lng: number; lat: number } }): [number, number] => {
    const [x, y] = frame.toLocal(e.lngLat.lng, e.lngLat.lat);
    return [x, y];
  };
  const same = (a: PickTarget | null, b: Selection) =>
    !!a &&
    !!b &&
    a.kind === b.kind &&
    (a.kind === "start" || (a as { index: number }).index === (b as { index: number }).index);

  let dragging: PickTarget | null = null;
  let dragged = false;
  map.on("mousedown", (e) => {
    const target = pick(e.point.x, e.point.y);
    if (target && same(target, selection)) {
      dragging = target;
      dragged = false;
      map.dragPan.disable();
    }
  });
  map.on("mousemove", (e) => {
    if (!dragging) return;
    dragged = true;
    map.getCanvas().style.cursor = "grabbing";
    void e;
  });
  map.on("mouseup", (e) => {
    if (!dragging) return;
    const target = dragging;
    dragging = null;
    map.dragPan.enable();
    map.getCanvas().style.cursor = "";
    if (dragged) {
      const [x, y] = local(e);
      events.moved(target, [x, y, ground(x, y)]);
    }
  });
  map.on("click", (e) => {
    if (dragged) {
      dragged = false;
      return;
    }
    const target = pick(e.point.x, e.point.y);
    if (target) return events.click(target, null, 0);
    const [x, y] = local(e);
    void dem.ready(x, y, 100).then(() => events.click(null, [x, y, 0], ground(x, y)));
  });

  let ghost: { ghost: Ghost; start: number; mesh: THREE.Object3D } | null = null;
  let raf = 0;
  const tick = (now: number) => {
    if (ghost) {
      const pose = ghostPose(
        ghost.ghost,
        ((now - ghost.start) / 1000) % (ghost.ghost.positions.length / 3 / ghost.ghost.rate),
      );
      ghost.mesh.visible = !!pose;
      if (pose) {
        ghost.mesh.position.set(...pose.position);
        ghost.mesh.quaternion.set(...pose.quaternion);
      }
      map.triggerRepaint();
    }
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);

  return {
    map,
    frame,
    dem,
    ground,
    update: rebuild,
    setCameraMode(mode) {
      map.easeTo({ pitch: mode === "top" ? 0 : 55, duration: 400 });
    },
    lookThrough(index) {
      const g = current.course.gates[index];
      if (!g) return;
      const [lng, lat] = frame.toGeo(g.position[0], g.position[1]);
      map.easeTo({ center: [lng, lat], bearing: g.heading ?? 0, pitch: 75, zoom: 19, duration: 600 });
    },
    focus(point) {
      const [lng, lat] = frame.toGeo(point[0], point[1]);
      map.easeTo({ center: [lng, lat], duration: 400 });
    },
    playGhost(g) {
      ghost?.mesh.removeFromParent();
      ghost = null;
      if (!g) return;
      const mesh = enu(createModelMesh(presets.fiveInch, { color: 0x66ccff, opacity: 0.7 }));
      mesh.scale.setScalar(3);
      root.add(mesh);
      ghost = { ghost: g, start: performance.now(), mesh };
    },
    thumbnail() {
      try {
        const src = map.getCanvas();
        const c = document.createElement("canvas");
        c.width = 320;
        c.height = 200;
        c.getContext("2d")!.drawImage(src, 0, 0, 320, 200);
        return c.toDataURL("image/jpeg", 0.72);
      } catch {
        return "";
      }
    },
    resize: () => map.resize(),
    dispose() {
      cancelAnimationFrame(raf);
      map.remove();
      el.remove();
    },
  };
}
