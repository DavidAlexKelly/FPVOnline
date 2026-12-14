/**
 * The track editor's model: the track being edited, the selection, and every change as an undoable step. Pure (no
 * DOM, no three.js), so it's tested directly.
 */
import type { CourseGate, GateShape } from "@fpvdronejs/core/race";
import type { Prop } from "../maps";
import type { Track } from "../tracks";

export type Vec3 = [number, number, number];

export type Selection = { kind: "gate"; index: number } | { kind: "prop"; index: number } | { kind: "start" } | null;

export type GatePreset = "race" | "standard" | "beginner";
export const gateSizes: Record<GatePreset, [number, number]> = {
  race: [1.5, 1.5],
  standard: [2, 2],
  beginner: [3, 3],
};

/** Gate kinds the toolbar offers. Dive gates are square gates tilted flat; ladders are stacked gates. */
export type GateTool = "square" | "round" | "flag" | "dive" | "ladder";

export interface EditorState {
  track: Track;
  selection: Selection;
  /** Gates (and the start) point at each other as you place and move them. */
  autoAim: boolean;
  snap: boolean;
}

/** Ground height at a point (0 on maps and flat ground; terrain on real-world tracks). */
export type Ground = (x: number, y: number) => number;

const flatGround: Ground = () => 0;

/** Compass heading (deg) from a to b. */
export const bearing = (a: Readonly<Vec3>, b: Readonly<Vec3>) => {
  const h = (Math.atan2(b[0] - a[0], b[1] - a[1]) * 180) / Math.PI;
  return (h + 360) % 360;
};

const round = (v: number, step: number) => Math.round(v / step) * step;
const clone = <T>(v: T): T => structuredClone(v);

export class TrackEditor {
  private undoStack: Track[] = [];
  private redoStack: Track[] = [];
  private listeners = new Set<() => void>();
  state: EditorState;

  constructor(
    track: Track,
    public ground: Ground = flatGround,
  ) {
    this.state = { track: clone(track), selection: null, autoAim: true, snap: true };
  }

  // ---- plumbing ----

  subscribe(l: () => void): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  private emit() {
    this.listeners.forEach((l) => l());
  }

  /** Apply a change as one undo step. */
  change(fn: (t: Track) => void, selection?: Selection) {
    this.undoStack.push(clone(this.state.track));
    if (this.undoStack.length > 200) this.undoStack.shift();
    this.redoStack = [];
    const next = clone(this.state.track);
    fn(next);
    next.course.name = next.name;
    this.state = { ...this.state, track: next, ...(selection !== undefined ? { selection } : {}) };
    this.fixSelection();
    this.emit();
  }

  get canUndo() {
    return this.undoStack.length > 0;
  }
  get canRedo() {
    return this.redoStack.length > 0;
  }

  undo() {
    const prev = this.undoStack.pop();
    if (!prev) return;
    this.redoStack.push(this.state.track);
    this.state = { ...this.state, track: prev };
    this.fixSelection();
    this.emit();
  }

  redo() {
    const next = this.redoStack.pop();
    if (!next) return;
    this.undoStack.push(this.state.track);
    this.state = { ...this.state, track: next };
    this.fixSelection();
    this.emit();
  }

  select(selection: Selection) {
    this.state = { ...this.state, selection };
    this.emit();
  }

  setOption(patch: Partial<Pick<EditorState, "autoAim" | "snap">>) {
    this.state = { ...this.state, ...patch };
    this.emit();
  }

  private fixSelection() {
    const s = this.state.selection;
    const t = this.state.track;
    if (s?.kind === "gate" && s.index >= t.course.gates.length)
      this.state.selection = t.course.gates.length ? { kind: "gate", index: t.course.gates.length - 1 } : null;
    if (s?.kind === "prop" && s.index >= t.props.length) this.state.selection = null;
  }

  // ---- helpers ----

  get gates(): CourseGate[] {
    return this.state.track.course.gates;
  }

  /** Height of a gate's centre above the ground under it. */
  heightAboveGround(g: CourseGate): number {
    return g.position[2] - this.ground(g.position[0], g.position[1]);
  }

  private snapXY(x: number, y: number): [number, number] {
    return this.state.snap ? [round(x, 0.5), round(y, 0.5)] : [x, y];
  }

  private nextId(t: Track): string {
    const used = new Set(t.course.gates.map((g) => g.id));
    let i = t.course.gates.length;
    while (used.has(`g${i}`)) i++;
    return i === 0 && !used.has("start") ? "start" : `g${i}`;
  }

  /** Re-aim gate i (and the start) after a change, if auto-aim is on. */
  private aim(t: Track, i: number) {
    if (!this.state.autoAim) return;
    const gates = t.course.gates;
    const n = gates.length;
    if (n < 2) return;
    const g = gates[i];
    if (!g || g.shape === "flag" || Math.abs(g.tilt ?? 0) >= 80) return;
    // Point along the line from the previous gate to the next, so it's flown straight through.
    const prev = gates[(i - 1 + n) % n]!;
    const next = gates[(i + 1) % n]!;
    const from = i === 0 ? t.course.start.position : prev.position;
    const to = i === n - 1 && n > 2 ? gates[0]!.position : next.position;
    const inbound = bearing(from, g.position);
    const outbound = bearing(g.position, to);
    let d = outbound - inbound;
    d = ((d + 540) % 360) - 180;
    g.heading = Math.round(((inbound + d / 2 + 360) % 360) * 10) / 10;
  }

  private aimStart(t: Track) {
    if (!this.state.autoAim) return;
    const first = t.course.gates[0];
    if (!first) return;
    t.course.start.heading = Math.round(bearing(t.course.start.position, first.position));
  }

  // ---- gates ----

  /** Drop a gate on the ground at (x, y). Returns its index. */
  addGate(
    x: number,
    y: number,
    tool: GateTool = "square",
    preset: GatePreset = "standard",
    options: { after?: number; height?: number } = {},
  ): number {
    let index = -1;
    this.change((t) => {
      const [sx, sy] = this.snapXY(x, y);
      const size: [number, number] = tool === "flag" ? [1, 3] : [...gateSizes[preset]];
      const ground = this.ground(sx, sy);
      const height = options.height ?? (tool === "flag" ? 0 : tool === "dive" ? 4 : 1.8);
      const gates = t.course.gates;
      const at = options.after !== undefined ? options.after + 1 : gates.length;
      const prev = gates[at - 1];
      const heading = prev ? bearing(prev.position, [sx, sy, 0]) : 0;
      const make = (z: number, id: string): CourseGate => ({
        id,
        shape: (gates.length === 0 && at === 0
          ? "finish"
          : tool === "dive" || tool === "ladder"
            ? "square"
            : tool) as GateShape,
        position: [sx, sy, Math.round((ground + z) * 100) / 100],
        heading: Math.round(heading),
        ...(tool === "dive" ? { tilt: -90 } : {}),
        size: gates.length === 0 && at === 0 ? [4, 2.6] : size,
      });
      if (tool === "ladder") {
        // Three gates stacked, flown bottom to top.
        for (let k = 0; k < 3; k++) gates.splice(at + k, 0, make(height + k * (size[1] + 0.6), this.nextId(t)));
        index = at + 2;
      } else {
        gates.splice(at, 0, make(height, this.nextId(t)));
        index = at;
      }
      if (gates.length === 1) {
        // The start pad: 10 m behind the first gate.
        t.course.start = { position: [sx, sy - 10, this.ground(sx, sy - 10)], heading: 0 };
      }
      for (const k of [index - 1, index, index + 1]) if (k >= 0 && k < gates.length) this.aim(t, k);
      this.aimStart(t);
    });
    this.state = { ...this.state, selection: { kind: "gate", index } };
    this.emit();
    return index;
  }

  /** Move a gate on the ground, keeping its height above ground. */
  moveGate(index: number, x: number, y: number) {
    this.change((t) => {
      const g = t.course.gates[index];
      if (!g) return;
      const above = g.position[2] - this.ground(g.position[0], g.position[1]);
      const [sx, sy] = this.snapXY(x, y);
      g.position = [sx, sy, Math.round((this.ground(sx, sy) + above) * 100) / 100];
      for (const k of [index - 1, index, index + 1]) if (k >= 0 && k < t.course.gates.length) this.aim(t, k);
      if (index === 0) this.aimStart(t);
    });
  }

  /** Put a gate at an exact spot (a drag in 3D): x, y snapped, z absolute. */
  placeGate(index: number, x: number, y: number, z: number) {
    this.change((t) => {
      const g = t.course.gates[index];
      if (!g) return;
      const [sx, sy] = this.snapXY(x, y);
      g.position = [sx, sy, Math.max(this.ground(sx, sy), Math.round(z * 100) / 100)];
      for (const k of [index - 1, index, index + 1]) if (k >= 0 && k < t.course.gates.length) this.aim(t, k);
      if (index === 0) this.aimStart(t);
    });
  }

  /** Set a gate's height above the ground. */
  setGateHeight(index: number, above: number) {
    this.change((t) => {
      const g = t.course.gates[index];
      if (!g) return;
      g.position = [
        g.position[0],
        g.position[1],
        Math.round((this.ground(g.position[0], g.position[1]) + Math.max(0, above)) * 100) / 100,
      ];
    });
  }

  updateGate(index: number, patch: Partial<Pick<CourseGate, "shape" | "heading" | "tilt" | "size" | "directional">>) {
    this.change((t) => {
      const g = t.course.gates[index];
      if (!g) return;
      Object.assign(g, patch);
      if (g.heading !== undefined) g.heading = ((g.heading % 360) + 360) % 360;
      if (g.tilt !== undefined) g.tilt = Math.max(-90, Math.min(90, g.tilt));
    });
  }

  /** Rotate a gate by some degrees (Q/E). Turns auto-aim off for that edit. */
  rotateGate(index: number, by: number) {
    const g = this.gates[index];
    if (g) this.updateGate(index, { heading: (g.heading ?? 0) + by });
  }

  /** Point gate i along the line from the previous gate to the next. */
  aimGate(index: number) {
    const was = this.state.autoAim;
    this.state.autoAim = true;
    this.change((t) => this.aim(t, index));
    this.state.autoAim = was;
  }

  deleteGate(index: number) {
    this.change((t) => {
      t.course.gates.splice(index, 1);
      const first = t.course.gates[0];
      if (index === 0 && first) {
        first.shape = "finish";
        first.size = [4, 2.6];
      }
      for (const k of [index - 1, index]) if (k >= 0 && k < t.course.gates.length) this.aim(t, k);
      this.aimStart(t);
    });
  }

  duplicateGate(index: number) {
    const g = this.gates[index];
    if (!g) return;
    this.change(
      (t) => {
        const copy = {
          ...clone(g),
          id: this.nextId(t),
          shape: g.shape === "finish" ? ("square" as GateShape) : g.shape,
        };
        copy.position = [g.position[0] + 3, g.position[1] + 3, g.position[2]];
        t.course.gates.splice(index + 1, 0, copy);
      },
      { kind: "gate", index: index + 1 },
    );
  }

  /** Move a gate to another place in the race order. */
  reorder(from: number, to: number) {
    if (from === to) return;
    this.change(
      (t) => {
        const gates = t.course.gates;
        const [g] = gates.splice(from, 1);
        gates.splice(to, 0, g!);
        // The first gate is always the start/finish.
        gates.forEach((x, i) => {
          if (i === 0 && x.shape !== "finish") {
            x.shape = "finish";
            x.size = [4, 2.6];
          } else if (i > 0 && x.shape === "finish") {
            x.shape = "square";
            x.size = [2, 2];
          }
        });
        gates.forEach((_, i) => this.aim(t, i));
        this.aimStart(t);
      },
      { kind: "gate", index: to },
    );
  }

  // ---- start ----

  moveStart(x: number, y: number) {
    this.change((t) => {
      const [sx, sy] = this.snapXY(x, y);
      t.course.start.position = [sx, sy, this.ground(sx, sy)];
      this.aimStart(t);
    });
  }

  rotateStart(by: number) {
    this.change((t) => {
      t.course.start.heading = ((((t.course.start.heading ?? 0) + by) % 360) + 360) % 360;
    });
  }

  // ---- obstacles ----

  addProp(prop: Prop): number {
    let index = -1;
    this.change((t) => {
      const [sx, sy] = this.snapXY(prop.at[0], prop.at[1]);
      t.props.push({ ...prop, at: [sx, sy, this.ground(sx, sy)] } as Prop);
      index = t.props.length - 1;
    });
    this.state = { ...this.state, selection: { kind: "prop", index } };
    this.emit();
    return index;
  }

  moveProp(index: number, x: number, y: number) {
    this.change((t) => {
      const p = t.props[index];
      if (!p) return;
      const [sx, sy] = this.snapXY(x, y);
      p.at = [sx, sy, this.ground(sx, sy)];
    });
  }

  updateProp(index: number, patch: Partial<Prop>) {
    this.change((t) => {
      const p = t.props[index];
      if (p) Object.assign(p, patch);
    });
  }

  rotateProp(index: number, by: number) {
    const p = this.state.track.props[index] as Prop & { yaw?: number };
    if (p) this.updateProp(index, { yaw: ((((p.yaw ?? 0) + by) % 360) + 360) % 360 } as Partial<Prop>);
  }

  deleteProp(index: number) {
    this.change((t) => {
      t.props.splice(index, 1);
    }, null);
  }

  // ---- track ----

  updateTrack(patch: Partial<Pick<Track, "name" | "description" | "wind">> & { laps?: number }) {
    this.change((t) => {
      if (patch.name !== undefined) t.name = patch.name;
      if (patch.description !== undefined) t.description = patch.description;
      if (patch.wind !== undefined) t.wind = patch.wind;
      if (patch.laps !== undefined) t.course.laps = Math.max(1, Math.min(10, Math.round(patch.laps)));
    });
  }

  /** Replace the whole track (loading a template). */
  replace(track: Track) {
    this.change((t) => Object.assign(t, clone(track)), null);
  }

  /** Delete whatever is selected. */
  deleteSelection() {
    const s = this.state.selection;
    if (s?.kind === "gate") this.deleteGate(s.index);
    else if (s?.kind === "prop") this.deleteProp(s.index);
  }
}

/** Obstacles the palette offers, with sensible sizes. */
export const obstaclePalette: { id: string; label: string; make: (x: number, y: number) => Prop }[] = [
  { id: "cone", label: "Cone", make: (x, y) => ({ kind: "cone", at: [x, y, 0] }) },
  { id: "pole", label: "Pole", make: (x, y) => ({ kind: "pole", at: [x, y, 0], height: 3 }) },
  { id: "tyres", label: "Tyre stack", make: (x, y) => ({ kind: "tyres", at: [x, y, 0], count: 4 }) },
  {
    id: "arch",
    label: "Inflatable arch",
    make: (x, y) => ({ kind: "arch", at: [x, y, 0], width: 4, height: 3, color: 0xff3b3b }),
  },
  { id: "net", label: "Net", make: (x, y) => ({ kind: "net", at: [x, y, 0], size: [6, 4] }) },
  {
    id: "wall",
    label: "Wall",
    make: (x, y) => ({ kind: "box", at: [x, y, 0], size: [8, 0.4, 3], color: 0xa39f95, look: "concrete" }),
  },
  {
    id: "container",
    label: "Container",
    make: (x, y) => ({ kind: "box", at: [x, y, 0], size: [12.2, 2.44, 2.6], color: 0x2f6fb5, look: "container" }),
  },
  {
    id: "crate",
    label: "Crate",
    make: (x, y) => ({ kind: "box", at: [x, y, 0], size: [1.2, 1.2, 1.2], color: 0x9b7a4a, look: "crate" }),
  },
  {
    id: "tower",
    label: "Scaffold tower",
    make: (x, y) => ({ kind: "box", at: [x, y, 0], size: [2, 2, 8], color: 0x8c8f93, look: "concrete" }),
  },
  { id: "tree", label: "Tree", make: (x, y) => ({ kind: "tree", at: [x, y, 0], height: 9, crown: 2.6 }) },
  { id: "pine", label: "Pine", make: (x, y) => ({ kind: "pine", at: [x, y, 0], height: 12, radius: 2.5 }) },
  { id: "bush", label: "Bush", make: (x, y) => ({ kind: "bush", at: [x, y, 0], radius: 1.2 }) },
  { id: "rock", label: "Rock", make: (x, y) => ({ kind: "rock", at: [x, y, 0], radius: 1.4 }) },
];
