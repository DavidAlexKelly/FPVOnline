// Where each @fpvdronejs/core entry point lives in the fpvjs source tree. While developing next to a checkout of
// fpvjs (../fpvjs), the app builds against its source, so library changes show up instantly. Set FPVJS=npm to use
// the installed package instead.
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

export const entries = {
  "": "index.ts",
  input: "input/index.ts",
  race: "race/index.ts",
  osd: "osd/index.ts",
  worker: "worker/index.ts",
  audio: "audio/index.ts",
  betaflight: "betaflight/index.ts",
  fx: "fx/index.ts",
  radio: "radio/index.ts",
  autopilot: "autopilot/index.ts",
  blackbox: "blackbox/index.ts",
  collide: "collide/index.ts",
  wind: "wind/index.ts",
  assist: "assist/index.ts",
  analysis: "analysis/index.ts",
  challenge: "challenge/index.ts",
  camera: "camera/index.ts",
  setup: "setup/index.ts",
  three: "adapters/three/index.ts",
  maplibre: "adapters/maplibre/index.ts",
  "maplibre-three": "adapters/maplibre/three-layer.ts",
};

const root = fileURLToPath(new URL("../fpvjs/src/", import.meta.url));

export const useSource = process.env.FPVJS !== "npm" && existsSync(root + "index.ts");

/** Vite aliases (empty when using the installed package). */
export function fpvjsAliases() {
  if (!useSource) return [];
  return Object.entries(entries).map(([sub, file]) => ({
    find: new RegExp(`^@fpvdronejs/core${sub ? "/" + sub : ""}$`),
    replacement: root + file,
  }));
}
