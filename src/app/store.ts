/**
 * The local profile: settings, quad setup, best times and flight-school progress, kept in localStorage. Bulky
 * things (ghosts, replays) live in IndexedDB (see `blobs.ts`).
 */
import { useSyncExternalStore } from "react";
import { defaultRates, type FlightMode, type Rates } from "@fpvdronejs/core";
import type { DroneSetup } from "@fpvdronejs/core/setup";

export type VideoLook = "clean" | "analog" | "digital";

export interface Settings {
  pilotName: string;
  /** Stick mode for diagrams (2 = throttle on the left, most common). */
  stickMode: 1 | 2;
  rates: Rates;
  mode: Extract<FlightMode, "acro" | "angle" | "horizon">;
  view: "fpv" | "chase" | "los";
  lens: boolean;
  video: VideoLook;
  osd: boolean;
  sound: number;
  keyboard: boolean;
  touch: "auto" | "on" | "off";
  /** Use live weather in World mode and free flight (leaderboard runs always use the map's wind). */
  liveWind: boolean;
  /** Run physics in a worker (frees the main thread on busy machines). */
  workerPhysics: boolean;
  /** Lower quality: no shadows, lower resolution. */
  lowQuality: boolean;
  /** Performance overlay (F3). */
  showPerf: boolean;
  /** Colour-blind-safe gate and UI colours. */
  colourSafe: boolean;
  /** On-screen captions for sound cues. */
  captions: boolean;
  /** Anonymous usage counts (no personal data). */
  analytics: boolean;
  /** World mode's map look. */
  mapLook: "satellite" | "streets" | "light";
  /** How far away 3D buildings are drawn in World mode. */
  buildingDistance: "near" | "medium" | "far";
  /** Friends leaderboard code (runs you submit also show on that board). */
  group: string;
}

export interface Best {
  time: number;
  date: string;
  /** IndexedDB key of the ghost and replay. */
  blob?: string;
}

export interface Profile {
  version: 1;
  settings: Settings;
  setup: DroneSetup;
  /** Best total time per course key and drone class: `${courseKey}|${class}`. */
  bests: Record<string, Best>;
  /** Stars per flight-school challenge id. */
  school: Record<string, number>;
  onboarded: boolean;
  /** Anonymous id for leaderboards (no account). */
  pilotId: string;
}

export const defaultSettings: Settings = {
  pilotName: "",
  stickMode: 2,
  rates: defaultRates,
  mode: "acro",
  view: "fpv",
  lens: true,
  video: "clean",
  osd: true,
  sound: 0.6,
  keyboard: true,
  touch: "auto",
  liveWind: false,
  workerPhysics: false,
  lowQuality: false,
  showPerf: false,
  colourSafe: false,
  captions: false,
  analytics: true,
  group: "",
  buildingDistance: "medium",
  mapLook: "satellite",
};

const KEY = "fpvonline.profile";

const randomId = () =>
  Array.from(
    globalThis.crypto?.getRandomValues?.(new Uint8Array(12)) ?? new Uint8Array(12).map(() => Math.random() * 256),
  )
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");

function fresh(): Profile {
  return {
    version: 1,
    settings: { ...defaultSettings },
    setup: { preset: "fiveInch" },
    bests: {},
    school: {},
    onboarded: false,
    pilotId: randomId(),
  };
}

function load(): Profile {
  try {
    const raw = globalThis.localStorage?.getItem(KEY);
    if (!raw) return fresh();
    const p = JSON.parse(raw) as Partial<Profile>;
    const base = fresh();
    return { ...base, ...p, settings: { ...base.settings, ...p.settings }, version: 1 };
  } catch {
    return fresh();
  }
}

let profile = load();
const listeners = new Set<() => void>();

function save() {
  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify(profile));
  } catch {
    // storage full or blocked: keep going in memory
  }
}

export const store = {
  get: () => profile,
  update(change: (p: Profile) => Profile | void) {
    const next = structuredClone(profile);
    profile = change(next) ?? next;
    save();
    listeners.forEach((l) => l());
  },
  settings(patch: Partial<Settings>) {
    store.update((p) => {
      p.settings = { ...p.settings, ...patch };
    });
  },
  subscribe(l: () => void) {
    listeners.add(l);
    return () => listeners.delete(l);
  },
  reset() {
    profile = fresh();
    save();
    listeners.forEach((l) => l());
  },
};

export function useProfile(): Profile {
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}

/** Drone class name from a setup (presets only count for leaderboards). */
export function droneClass(setup: DroneSetup): string | null {
  return setup.preset && !setup.build && !setup.model ? setup.preset : null;
}
