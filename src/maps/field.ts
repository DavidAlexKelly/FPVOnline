/** The Field: an open park with scattered trees, a pond and a practice course. Light and quick to load. */
import { createRandom } from "@fpvdronejs/core";
import type { Course } from "@fpvdronejs/core/race";
import type { MapLayout, Prop } from "./layout";

const meadowLoop: Course = {
  version: 1,
  name: "Meadow Loop",
  description: "Eight gates round the meadow, three laps. Smooth and flowing.",
  space: "local",
  laps: 3,
  start: { position: [0, -10, 0], heading: 0 },
  gates: [
    { id: "start", shape: "finish", position: [0, 0, 1.8], heading: 0, size: [4, 2.6] },
    { id: "g1", position: [10, 36, 3], heading: 20, size: [2.6, 2.6] },
    { id: "g2", shape: "round", position: [32, 64, 4.5], heading: 70, size: [2.8, 2.8] },
    { id: "g3", position: [64, 66, 7], heading: 130, tilt: 15, size: [2.6, 2.6] },
    { id: "g4", position: [74, 30, 3], heading: 185, size: [2.6, 2.6] },
    { id: "g5", shape: "round", position: [52, 2, 2.6], heading: 230, size: [2.8, 2.8] },
    { id: "g6", position: [24, -18, 3], heading: 265, size: [2.6, 2.6] },
    { id: "g7", position: [-10, -16, 3.2], heading: 330, size: [2.6, 2.6] },
  ],
};

const treeSlalom: Course = {
  version: 1,
  name: "Tree Slalom",
  description: "Weave up the avenue of trees, round the far ring and race back down. One lap.",
  space: "local",
  laps: 1,
  start: { position: [-40, -14, 0], heading: 0 },
  gates: [
    { id: "start", shape: "finish", position: [-40, 4, 2.2], heading: 0, size: [4, 2.6] },
    { id: "s1", position: [-34, 30, 2.2], heading: 10, size: [2.4, 2.2] },
    { id: "s2", position: [-46, 55, 2.2], heading: 350, size: [2.4, 2.2] },
    { id: "s3", position: [-34, 80, 2.2], heading: 10, size: [2.4, 2.2] },
    { id: "s4", position: [-46, 105, 2.2], heading: 350, size: [2.4, 2.2] },
    { id: "turn", shape: "round", position: [-40, 140, 5], heading: 270, size: [3, 3] },
    { id: "s5", position: [-62, 100, 3], heading: 170, size: [2.6, 2.6] },
    { id: "s6", position: [-60, 50, 3], heading: 185, size: [2.6, 2.6] },
    { id: "s7", position: [-52, 18, 2.5], heading: 150, size: [2.6, 2.6] },
  ],
};

/** Keep scattered trees off the courses and the training area. */
const clear: [number, number, number][] = [
  // [x, y, radius]
  [0, 0, 25],
  [10, 36, 14],
  [32, 64, 14],
  [64, 66, 14],
  [74, 30, 14],
  [52, 2, 14],
  [24, -18, 14],
  [-10, -16, 14],
  [40, 30, 22],
  [20, 50, 14],
  [-40, 70, 8],
  [-50, 60, 28],
  [-40, 120, 30],
  [15, 25, 20],
];

function scatter(): Prop[] {
  const random = createRandom(2024);
  const props: Prop[] = [];
  const free = (x: number, y: number) => clear.every(([cx, cy, r]) => Math.hypot(x - cx, y - cy) > r);
  for (let i = 0; i < 160; i++) {
    const x = (random() * 2 - 1) * 200;
    const y = (random() * 2 - 1) * 200;
    if (!free(x, y)) continue;
    const r = random();
    if (r < 0.55) props.push({ kind: "tree", at: [x, y, 0], height: 7 + random() * 6, crown: 2.2 + random() * 1.6 });
    else if (r < 0.85)
      props.push({ kind: "pine", at: [x, y, 0], height: 9 + random() * 8, radius: 2 + random() * 1.2 });
    else if (r < 0.95) props.push({ kind: "bush", at: [x, y, 0], radius: 1 + random() });
    else props.push({ kind: "rock", at: [x, y, 0], radius: 0.8 + random() * 1.5 });
  }
  return props;
}

/** The avenue the slalom weaves through. */
function avenue(): Prop[] {
  const props: Prop[] = [];
  for (let y = 18; y <= 118; y += 25) {
    props.push({ kind: "tree", at: [-40, y + 12, 0], height: 10, crown: 2.6 });
  }
  return props;
}

export const field: MapLayout = {
  id: "field",
  name: "The Field",
  blurb: "An open park with trees, a pond and a practice course. The place to learn.",
  extent: 220,
  groundColor: 0x5c8a3e,
  sky: {
    top: 0x5d9be0,
    horizon: 0xcfe3f5,
    ground: 0x5c8a3e,
    fog: [120, 600],
    sun: { elevation: 50, bearing: 210, intensity: 2.2 },
  },
  wind: { speed: 2.5, from: 240, gust: 1.5, turbulence: "light", seed: 7 },
  props: [
    { kind: "patch", at: [40, 30, 0], size: [26, 16], yaw: 20, color: 0x3d7fb5, shine: true },
    { kind: "patch", at: [0, -30, 0], size: [5, 120], color: 0xc2b58e },
    { kind: "patch", at: [15, 25, 0], size: [24, 24], color: 0x77a356 },
    { kind: "pad", at: [10, 18, 0], radius: 1.5 },
    { kind: "pad", at: [22, 32, 0], radius: 1.2, color: 0x4aa3ff },
    { kind: "pad", at: [5, 30, 0], radius: 1, color: 0xff7a3a },
    ...avenue(),
    ...scatter(),
  ],
  spawns: [
    { name: "Start line", position: [0, -10, 0], yaw: 0 },
    { name: "Training pads", position: [10, 14, 0], yaw: 0 },
    { name: "Pond", position: [30, 12, 0], yaw: 0.6 },
  ],
  courses: [meadowLoop, treeSlalom],
};
