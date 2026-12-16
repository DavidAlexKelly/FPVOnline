/**
 * A small performance overlay: frame time (average and worst), frames per second, CPU time per part of the frame
 * (physics, game logic, rendering…), draw calls and triangles. Toggle with F3 or Settings → Show performance.
 * Costs almost nothing when hidden (timings are still collected, the overlay just isn't drawn).
 */
import { store } from "../app/store";

export interface PerfStats {
  /** Draw calls in the last frame. */
  calls?: number;
  triangles?: number;
  /** Anything else worth showing (label → value). */
  extra?: Record<string, string | number>;
}

export interface PerfMeter {
  /** Time a part of the frame. Nest-free: begin/end pairs by name. */
  begin(name: string): void;
  end(name: string): void;
  /** Call once per frame, with whatever the renderer reports. */
  frame(now: number, stats?: PerfStats): void;
  dispose(): void;
}

const WINDOW = 120; // frames kept for averages and worst cases

let keyBound = false;

/** Whether the overlay is shown (Settings toggle, F3, or `?perf` in the address). */
export function perfVisible(): boolean {
  return store.get().settings.showPerf || /[?&]perf\b/.test(location.search);
}

function bindKey() {
  if (keyBound || typeof window === "undefined") return;
  keyBound = true;
  window.addEventListener("keydown", (e) => {
    if (e.key !== "F3") return;
    e.preventDefault();
    store.settings({ showPerf: !store.get().settings.showPerf });
  });
}

export function createPerfMeter(host: HTMLElement): PerfMeter {
  bindKey();
  const el = document.createElement("div");
  el.className = "perf-overlay";
  el.setAttribute("aria-hidden", "true");
  host.appendChild(el);
  let visible = perfVisible();
  el.hidden = !visible;
  const off = store.subscribe(() => {
    visible = perfVisible();
    el.hidden = !visible;
  });

  const frames: number[] = [];
  const started = new Map<string, number>();
  const sections = new Map<string, number[]>();
  const current = new Map<string, number>();
  let last = 0;
  let lastDraw = 0;

  const push = (arr: number[], v: number) => {
    arr.push(v);
    if (arr.length > WINDOW) arr.shift();
  };
  const mean = (a: number[]) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0);

  return {
    begin(name) {
      started.set(name, performance.now());
    },
    end(name) {
      const t = started.get(name);
      if (t === undefined) return;
      current.set(name, (current.get(name) ?? 0) + performance.now() - t);
      started.delete(name);
    },
    frame(now, stats = {}) {
      if (last) push(frames, now - last);
      last = now;
      for (const [name, ms] of current) push(sections.get(name) ?? sections.set(name, []).get(name)!, ms);
      current.clear();
      // Redraw the text four times a second: it's for reading, not for every frame.
      if (!visible || now - lastDraw < 250) return;
      lastDraw = now;
      const avg = mean(frames);
      const worst = frames.length ? Math.max(...frames) : 0;
      const memory = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
      const lines = [
        `${avg ? (1000 / avg).toFixed(0) : "–"} fps   ${avg.toFixed(1)} ms   worst ${worst.toFixed(1)} ms`,
        ...[...sections].map(([n, a]) => `${n.padEnd(8)} ${mean(a).toFixed(2)} ms`),
        stats.calls !== undefined ? `draws    ${stats.calls}` : "",
        stats.triangles !== undefined ? `tris     ${(stats.triangles / 1000).toFixed(0)}k` : "",
        ...Object.entries(stats.extra ?? {}).map(([k, v]) => `${k.padEnd(8)} ${v}`),
        memory ? `heap     ${(memory.usedJSHeapSize / 1048576).toFixed(0)} MB` : "",
      ].filter(Boolean);
      el.textContent = lines.join("\n");
    },
    dispose() {
      off();
      el.remove();
    },
  };
}
