/**
 * The editor's 3D view for tracks on hand-built maps and flat ground: the map, the track's gates, obstacles, start
 * pad and racing line, with orbit / top-down cameras, click-to-place and drag handles. Imperative (three.js); the
 * React editor drives it through `update()` and listens through callbacks.
 */
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { TransformControls } from "three/examples/jsm/controls/TransformControls.js";
import { createGateMesh, createModelMesh, applyDroneState } from "@fpvdronejs/core/three";
import { coursePath } from "@fpvdronejs/core/autopilot";
import { ghostPose, resolveCourse, type Ghost } from "@fpvdronejs/core/race";
import { presets } from "@fpvdronejs/core";
import { getMap } from "../maps";
import { buildMapScene, buildProps, type MapScene } from "../maps/scene";
import { trackLayout, type Track } from "../tracks";
import type { Selection } from "./model";

/** fpvjs (x east, y north, z up) ↔ three.js (x, y up, -z north). */
const T = (x: number, y: number, z: number) => new THREE.Vector3(x, z, -y);
const F = (v: THREE.Vector3): [number, number, number] => [v.x, -v.z, v.y];

export type PickTarget = { kind: "gate"; index: number } | { kind: "prop"; index: number } | { kind: "start" };

export interface EditorViewEvents {
  /** A click that wasn't a drag: on an object, or on the ground/obstacle surface at `point` (fpvjs metres). */
  click(target: PickTarget | null, point: [number, number, number] | null, surfaceHeight: number): void;
  /** A drag handle was released with the object at a new spot. */
  moved(target: PickTarget, position: [number, number, number]): void;
}

export interface EditorView {
  update(track: Track, selection: Selection, issues: Set<number>): void;
  setCameraMode(mode: "orbit" | "top"): void;
  /** Look through the selected gate along its direction. */
  lookThrough(index: number): void;
  focus(point: [number, number, number]): void;
  playGhost(ghost: Ghost | null): void;
  thumbnail(): string;
  resize(): void;
  dispose(): void;
}

function label(text: string, colour: string): THREE.Sprite {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 64;
  const g = c.getContext("2d")!;
  g.fillStyle = colour;
  g.beginPath();
  g.arc(32, 32, 28, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = "#111";
  g.font = "bold 30px system-ui, sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text, 32, 34);
  // Same size on screen however far away (readable in the top-down view).
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, sizeAttenuation: false }),
  );
  sprite.scale.set(0.035, 0.035, 1);
  sprite.renderOrder = 10;
  return sprite;
}

export function createEditorView3D(host: HTMLElement, track: Track, events: EditorViewEvents): EditorView {
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  renderer.shadowMap.enabled = true;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.domElement.className = "editor-canvas";
  host.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 5000);

  // The base: a map without the track's own obstacles (those are rebuilt as they change), or flat ground.
  const baseLayout =
    track.base.kind === "map" ? getMap(track.base.mapId)! : { ...trackLayout({ ...track, props: [] }) };
  const base: MapScene = buildMapScene(baseLayout, undefined, scene);
  scene.add(base.root);
  base.follow(0, 0, 0);

  const propsRoot = new THREE.Group();
  const gatesRoot = new THREE.Group();
  const overlay = new THREE.Group();
  scene.add(propsRoot, gatesRoot, overlay);

  const orbit = new OrbitControls(camera, renderer.domElement);
  orbit.enableDamping = true;
  orbit.maxPolarAngle = Math.PI / 2 - 0.02;
  orbit.mouseButtons = {
    LEFT: undefined as unknown as THREE.MOUSE,
    MIDDLE: THREE.MOUSE.PAN,
    RIGHT: THREE.MOUSE.ROTATE,
  };
  camera.position.copy(T(0, -70, 60));
  orbit.target.copy(T(0, 20, 0));
  orbit.update();

  const handle = new TransformControls(camera, renderer.domElement);
  handle.setMode("translate");
  handle.setSize(0.9);
  scene.add(handle.getHelper());
  const proxy = new THREE.Object3D();
  scene.add(proxy);
  let handleTarget: PickTarget | null = null;
  handle.addEventListener("dragging-changed", (e) => {
    orbit.enabled = !(e as unknown as { value: boolean }).value;
    if (!(e as unknown as { value: boolean }).value && handleTarget) events.moved(handleTarget, F(proxy.position));
  });

  let current = track;
  let ghost: { ghost: Ghost; start: number; mesh: THREE.Object3D } | null = null;
  const pickables: { object: THREE.Object3D; target: PickTarget }[] = [];

  function rebuild(t: Track, selection: Selection, issues: Set<number>) {
    current = t;
    // Obstacles.
    propsRoot.clear();
    propsRoot.add(buildProps(t.props));
    pickables.length = 0;
    t.props.forEach((p, index) => {
      // A pick box around each obstacle (invisible).
      const s =
        p.kind === "box" ? Math.max(...p.size) : p.kind === "net" ? p.size[0] : p.kind === "arch" ? p.width + 1 : 2;
      const hit = new THREE.Mesh(
        new THREE.SphereGeometry(Math.max(1, s / 2), 8, 6),
        new THREE.MeshBasicMaterial({ visible: false }),
      );
      hit.position.copy(T(p.at[0], p.at[1], p.at[2] + 1));
      propsRoot.add(hit);
      pickables.push({ object: hit, target: { kind: "prop", index } });
    });

    // Gates, numbered in race order.
    gatesRoot.clear();
    const gates = resolveCourse(t.course).gates;
    gates.forEach((g, index) => {
      const mesh = createGateMesh(g);
      mesh.traverse((o) => (o.castShadow = true));
      const selected = selection?.kind === "gate" && selection.index === index;
      mesh.userData.setActive?.(selected);
      const [w, h] = g.size;
      const bottom = g.position[2] - h / 2 - 0.12;
      if (
        g.shape !== "flag" &&
        g.shape !== "round" &&
        bottom > 0.05 &&
        Math.abs(t.course.gates[index]?.tilt ?? 0) < 1
      ) {
        for (const side of [-1, 1]) {
          const leg = new THREE.Mesh(
            new THREE.CylinderGeometry(0.04, 0.04, bottom, 6),
            new THREE.MeshStandardMaterial({ color: 0x333333 }),
          );
          leg.position.set(side * (w / 2 + 0.06), -h / 2 - 0.12 - bottom / 2, 0);
          mesh.add(leg);
        }
      }
      gatesRoot.add(mesh);
      const tag = label(
        String(index === 0 ? "S" : index),
        issues.has(index) ? "#ff6b6b" : selected ? "#ff7a3a" : "#ffffff",
      );
      tag.position.copy(T(g.position[0], g.position[1], g.position[2] + h / 2 + 1));
      gatesRoot.add(tag);
      const hit = new THREE.Mesh(
        new THREE.BoxGeometry(w + 0.6, h + 0.6, 1),
        new THREE.MeshBasicMaterial({ visible: false }),
      );
      mesh.add(hit);
      pickables.push({ object: hit, target: { kind: "gate", index } });
    });

    // Start pad: a disc and an arrow the way you'll face.
    const s = t.course.start;
    const pad = new THREE.Group();
    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(1.2, 32),
      new THREE.MeshBasicMaterial({ color: selection?.kind === "start" ? 0xff7a3a : 0x4aa3ff }),
    );
    disc.rotation.x = -Math.PI / 2;
    const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.5, 1.4, 3), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    arrow.rotation.x = -Math.PI / 2;
    arrow.position.set(0, 0.05, -0.3);
    pad.add(disc, arrow);
    pad.position.copy(T(s.position[0], s.position[1], s.position[2] + 0.03));
    pad.rotation.y = -((s.heading ?? 0) * Math.PI) / 180;
    gatesRoot.add(pad);
    pickables.push({ object: disc, target: { kind: "start" } });

    // The racing line the bots fly.
    overlay.clear();
    if (gates.length >= 2) {
      const { path } = coursePath(gates, 14);
      const pts = [s.position, ...path, path[0]!].map((p) => T(p[0], p[1], p[2]));
      const curve = new THREE.CatmullRomCurve3(pts, false, "centripetal");
      const line = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(curve.getPoints(pts.length * 8)),
        new THREE.LineDashedMaterial({
          color: 0xffd166,
          dashSize: 1,
          gapSize: 0.6,
          depthTest: false,
          transparent: true,
          opacity: 0.85,
        }),
      );
      line.computeLineDistances();
      line.renderOrder = 5;
      overlay.add(line);
    }

    // Drag handle on the selection.
    handle.detach();
    handleTarget = null;
    if (selection?.kind === "gate" && t.course.gates[selection.index]) {
      const g = t.course.gates[selection.index]!;
      proxy.position.copy(T(g.position[0], g.position[1], g.position[2]));
      handle.showY = true;
      handle.attach(proxy);
      handleTarget = selection;
    } else if (selection?.kind === "prop" && t.props[selection.index]) {
      const p = t.props[selection.index]!;
      proxy.position.copy(T(p.at[0], p.at[1], p.at[2]));
      handle.showY = false;
      handle.attach(proxy);
      handleTarget = selection;
    } else if (selection?.kind === "start") {
      proxy.position.copy(T(s.position[0], s.position[1], s.position[2]));
      handle.showY = false;
      handle.attach(proxy);
      handleTarget = selection;
    }
  }

  // Clicks (not drags) pick objects or the surface under the pointer.
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  let down: { x: number; y: number } | null = null;
  const surfaces = () => [propsRoot, base.root];
  const onDown = (e: PointerEvent) => {
    if (e.button === 0) down = { x: e.clientX, y: e.clientY };
  };
  const onUp = (e: PointerEvent) => {
    if (!down || e.button !== 0) return;
    const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
    down = null;
    if (moved > 5 || handle.dragging) return;
    const rect = renderer.domElement.getBoundingClientRect();
    ndc.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const objectHit = ray.intersectObjects(
      pickables.map((p) => p.object),
      false,
    )[0];
    if (objectHit) {
      const target = pickables.find((p) => p.object === objectHit.object)!.target;
      events.click(target, null, 0);
      return;
    }
    // The ground plane, or the top of something solid (to put a gate on a container).
    const surface = ray
      .intersectObjects(surfaces(), true)
      .find((h) => h.object.type === "Mesh" || h.object.type === "InstancedMesh");
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const onGround = ray.ray.intersectPlane(plane, new THREE.Vector3());
    const p = surface && surface.point.y > 0.3 ? surface.point : onGround;
    if (!p) return events.click(null, null, 0);
    const [x, y, z] = F(p);
    events.click(null, [x, y, 0], z);
  };
  renderer.domElement.addEventListener("pointerdown", onDown);
  renderer.domElement.addEventListener("pointerup", onUp);

  // WASD pans (arrow keys too), like a spectator camera.
  const keys = new Set<string>();
  const onKey = (e: KeyboardEvent) => {
    if (
      e.target instanceof HTMLInputElement ||
      e.target instanceof HTMLTextAreaElement ||
      e.target instanceof HTMLSelectElement
    )
      return;
    if (e.type === "keydown") keys.add(e.code);
    else keys.delete(e.code);
  };
  window.addEventListener("keydown", onKey);
  window.addEventListener("keyup", onKey);

  let last = performance.now();
  renderer.setAnimationLoop((now) => {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    const speed = (keys.has("ShiftLeft") ? 60 : 20) * dt;
    const fwd = new THREE.Vector3();
    camera.getWorldDirection(fwd);
    fwd.y = 0;
    fwd.normalize();
    const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0));
    const move = new THREE.Vector3();
    if (keys.has("KeyW") || keys.has("ArrowUp")) move.add(fwd);
    if (keys.has("KeyS") || keys.has("ArrowDown")) move.sub(fwd);
    if (keys.has("KeyD") || keys.has("ArrowRight")) move.add(right);
    if (keys.has("KeyA") || keys.has("ArrowLeft")) move.sub(right);
    if (move.lengthSq() > 0) {
      move.normalize().multiplyScalar(speed);
      camera.position.add(move);
      orbit.target.add(move);
    }
    orbit.update();
    const t = orbit.target;
    base.follow(t.x, -t.z, 0);
    if (ghost) {
      const pose = ghostPose(
        ghost.ghost,
        ((now - ghost.start) / 1000) % (ghost.ghost.positions.length / 3 / ghost.ghost.rate),
      );
      ghost.mesh.visible = !!pose;
      if (pose) applyDroneState(ghost.mesh, pose);
    }
    renderer.render(scene, camera);
  });

  const resize = () => {
    const w = host.clientWidth || 800;
    const h = host.clientHeight || 600;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  };
  resize();
  window.addEventListener("resize", resize);

  return {
    update: rebuild,
    setCameraMode(mode) {
      const t = orbit.target.clone();
      if (mode === "top") camera.position.set(t.x, t.y + 110, t.z + 0.01);
      else camera.position.set(t.x, t.y + 50, t.z + 70);
      orbit.update();
    },
    lookThrough(index) {
      const g = resolveCourse(current.course).gates[index];
      if (!g) return;
      const back = new THREE.Vector3(0, 0, 1).applyQuaternion(
        new THREE.Quaternion(g.rotation[0], g.rotation[2], -g.rotation[1], g.rotation[3]),
      );
      const p = T(...g.position);
      camera.position
        .copy(p)
        .addScaledVector(back, 8)
        .add(new THREE.Vector3(0, 1, 0));
      orbit.target.copy(p).addScaledVector(back, -10);
      orbit.update();
    },
    focus(point) {
      const p = T(...point);
      const offset = camera.position.clone().sub(orbit.target);
      orbit.target.copy(p);
      camera.position.copy(p).add(offset);
      orbit.update();
    },
    playGhost(g) {
      if (ghost) ghost.mesh.removeFromParent();
      ghost = null;
      if (!g) return;
      const mesh = createModelMesh(presets.fiveInch, { color: 0x66ccff, opacity: 0.6 });
      mesh.scale.setScalar(2);
      scene.add(mesh);
      ghost = { ghost: g, start: performance.now(), mesh };
    },
    thumbnail() {
      // A top-down picture of the course, 320 × 200.
      const gates = current.course.gates;
      const xs = [current.course.start.position[0], ...gates.map((g) => g.position[0])];
      const ys = [current.course.start.position[1], ...gates.map((g) => g.position[1])];
      const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
      const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
      const span = Math.max(40, Math.max(...xs) - Math.min(...xs), (Math.max(...ys) - Math.min(...ys)) * 1.6) * 0.65;
      const cam = new THREE.OrthographicCamera(-span, span, span / 1.6, -span / 1.6, 1, 1000);
      cam.position.copy(T(cx, cy, 300));
      cam.lookAt(T(cx, cy, 0));
      const size = new THREE.Vector2();
      renderer.getSize(size);
      const helper = handle.getHelper();
      helper.visible = false;
      renderer.setSize(320, 200, false);
      renderer.render(scene, cam);
      const url = renderer.domElement.toDataURL("image/jpeg", 0.72);
      renderer.setSize(size.x, size.y, false);
      helper.visible = true;
      return url;
    },
    resize,
    dispose() {
      renderer.setAnimationLoop(null);
      window.removeEventListener("resize", resize);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKey);
      renderer.domElement.removeEventListener("pointerdown", onDown);
      renderer.domElement.removeEventListener("pointerup", onUp);
      handle.dispose();
      orbit.dispose();
      base.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
