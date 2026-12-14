/**
 * The Yard: a disused industrial site. A three-storey concrete frame (the "bando") to dive and thread, a canyon of
 * shipping containers, tanks, a chimney and a crane. Solid structures shelter the wind.
 */
import type { Course } from "@fpvdronejs/core/race";
import type { MapLayout, Prop } from "./layout";

const CONCRETE = 0x9a9890;
const RUST = 0x8a4b2d;
const containerColors = [0xb5452f, 0x2f6fb5, 0x2f8a4a, 0xd9a12b, 0x6d6d6d, 0x7a3fa0, 0xc66d1f];

/** The bando: columns every 6 m, three slabs with a hole through the middle bay, part-walls with window gaps. */
function bando(): Prop[] {
  const props: Prop[] = [];
  const xs = [-15, -9, -3, 3, 9, 15];
  const ys = [40, 46, 52, 58];
  const floor = 4;
  for (let level = 0; level < 3; level++) {
    const z = level * floor;
    for (const x of xs) {
      for (const y of ys)
        props.push({ kind: "box", at: [x, y, z], size: [0.5, 0.5, floor - 0.3], color: CONCRETE, look: "concrete" });
    }
    // Slab above this level, with a 6 × 6 m hole over the middle bay (x −3…3, y 46…52), except on the roof.
    const top = z + floor - 0.3;
    const slab = (x0: number, x1: number, y0: number, y1: number) =>
      props.push({
        kind: "box",
        at: [(x0 + x1) / 2, (y0 + y1) / 2, top],
        size: [x1 - x0, y1 - y0, 0.3],
        color: CONCRETE,
        look: "concrete",
      });
    if (level < 2) {
      slab(-15.25, 15.25, 52, 58.25);
      slab(-15.25, 15.25, 39.75, 46);
      slab(-15.25, -3, 46, 52);
      slab(3, 15.25, 46, 52);
    } else slab(-15.25, 15.25, 39.75, 58.25);
  }
  // Part-walls on the north side, upper floors, with window gaps between columns.
  for (const level of [1, 2]) {
    for (const [x0, x1] of [
      [-15, -9],
      [3, 9],
    ] as const) {
      props.push({
        kind: "box",
        at: [(x0 + x1) / 2, 58, level * 4],
        size: [x1 - x0, 0.25, 1.1],
        color: 0xb0aca2,
        look: "concrete",
      });
      props.push({
        kind: "box",
        at: [(x0 + x1) / 2, 58, level * 4 + 2.6],
        size: [x1 - x0, 0.25, 1.1],
        color: 0xb0aca2,
        look: "concrete",
      });
    }
  }
  // A stair core in the south-west corner.
  props.push({ kind: "box", at: [-13.5, 42, 0], size: [3, 4, 12.6], color: 0x85837c, look: "concrete" });
  return props;
}

/** Two rows of containers, two high, forming a canyon along x = 35. */
function containers(): Prop[] {
  const props: Prop[] = [];
  let c = 0;
  for (const x of [31, 39]) {
    for (let y = 11; y <= 59; y += 12.4) {
      for (let h = 0; h < 2; h++) {
        if (x === 39 && h === 1 && y > 40) continue; // a gap in the upper row
        props.push({
          kind: "box",
          at: [x, y, h * 2.6],
          size: [2.44, 12.2, 2.6],
          color: containerColors[c++ % containerColors.length]!,
          look: "container",
        });
      }
    }
  }
  // A loose stack.
  props.push({
    kind: "box",
    at: [-30, -10, 0],
    size: [12.2, 2.44, 2.6],
    yaw: 25,
    color: containerColors[2]!,
    look: "container",
  });
  props.push({
    kind: "box",
    at: [-30, -10, 2.6],
    size: [12.2, 2.44, 2.6],
    yaw: 35,
    color: containerColors[4]!,
    look: "container",
  });
  props.push({
    kind: "box",
    at: [-24, -18, 0],
    size: [6.1, 2.44, 2.6],
    yaw: 80,
    color: containerColors[0]!,
    look: "container",
  });
  return props;
}

function industry(): Prop[] {
  return [
    // Warehouse east of the containers.
    { kind: "box", at: [62, 0, 0], size: [20, 40, 9], color: 0x6f7a80, look: "building" },
    { kind: "box", at: [62, 50, 0], size: [16, 22, 6], color: 0x7f6f60, look: "building" },
    // Tanks.
    { kind: "cylinder", at: [-40, -40, 0], radius: 4, height: 10, color: 0xc9c4b5 },
    { kind: "cylinder", at: [-28, -42, 0], radius: 4, height: 10, color: 0xc9c4b5 },
    { kind: "cylinder", at: [-34, -54, 0], radius: 3, height: 14, color: 0xb9b4a5 },
    // Chimney.
    { kind: "cylinder", at: [-48, 80, 0], radius: 1.4, height: 32, color: 0x8c5a43 },
    // Gantry crane: two legs and a beam.
    { kind: "box", at: [-12, 92, 0], size: [1, 1, 14], color: 0xd9a12b },
    { kind: "box", at: [28, 92, 0], size: [1, 1, 14], color: 0xd9a12b },
    { kind: "box", at: [8, 92, 14], size: [42, 1.4, 1.4], color: 0xd9a12b },
    // Low walls and crates.
    { kind: "box", at: [-20, 20, 0], size: [16, 0.4, 1.4], yaw: 10, color: 0xa39f95, look: "concrete" },
    { kind: "box", at: [10, 22, 0], size: [1.2, 1.2, 1.2], color: 0x9b7a4a, look: "crate" },
    { kind: "box", at: [11.6, 22.4, 0], size: [1.2, 1.2, 1.2], yaw: 20, color: 0x9b7a4a, look: "crate" },
    { kind: "box", at: [10.8, 22.2, 1.2], size: [1.2, 1.2, 1.2], yaw: 10, color: 0x9b7a4a, look: "crate" },
    // Rusty skip.
    { kind: "box", at: [-14, 25, 0], size: [4, 2, 1.6], yaw: -15, color: RUST },
    // Ground: concrete apron and cracked tarmac.
    { kind: "patch", at: [0, 49, 0], size: [40, 28], color: 0x8e8c86 },
    { kind: "patch", at: [35, 35, 0], size: [16, 70], color: 0x6c6c6a },
    { kind: "patch", at: [10, 0, 0], size: [60, 14], color: 0x5d5d5b },
    // Weeds.
    { kind: "bush", at: [20, 30, 0], radius: 1.2 },
    { kind: "bush", at: [-25, 35, 0], radius: 1.6 },
    { kind: "bush", at: [48, 70, 0], radius: 1.4 },
    { kind: "tree", at: [-55, 30, 0], height: 9, crown: 3 },
    { kind: "tree", at: [-60, 5, 0], height: 11, crown: 3.4 },
    { kind: "pine", at: [70, 80, 0], height: 14, radius: 3 },
  ];
}

const yardLoop: Course = {
  version: 1,
  name: "Yard Loop",
  description: "Up the container canyon, under the crane and straight down through the bando's ground floor.",
  space: "local",
  laps: 2,
  start: { position: [15, -23, 0], heading: 30 },
  gates: [
    { id: "start", shape: "finish", position: [20, -14, 2], heading: 30, size: [4, 2.6] },
    { id: "canyon", position: [35, 18, 2.2], heading: 0, size: [2.6, 2.4] },
    { id: "canyon2", position: [35, 48, 2.6], heading: 0, size: [2.6, 2.4] },
    { id: "north", shape: "round", position: [35, 76, 4], heading: 330, size: [3, 3] },
    { id: "crane", position: [8, 92, 5], heading: 180, size: [3, 3] },
    { id: "bando", position: [0, 60.5, 1.8], heading: 180, size: [2.6, 2.2] },
    { id: "inside", position: [0, 49, 1.9], heading: 180, size: [2.6, 2.2] },
    { id: "out", position: [0, 36, 1.8], heading: 180, size: [2.6, 2.4] },
  ],
};

export const yard: MapLayout = {
  id: "yard",
  name: "The Yard",
  blurb: "A disused industrial site: a concrete bando to dive through, a container canyon, tanks and a crane.",
  extent: 160,
  groundColor: 0x7a7a6e,
  sky: {
    top: 0x6f8fb5,
    horizon: 0xd8d2c4,
    ground: 0x7a7a6e,
    fog: [90, 450],
    sun: { elevation: 32, bearing: 135, intensity: 2 },
  },
  wind: { speed: 4, from: 250, gust: 2.5, turbulence: "moderate", seed: 21 },
  windShelter: true,
  props: [...bando(), ...containers(), ...industry()],
  spawns: [
    { name: "Yard gate", position: [15, -23, 0], yaw: -Math.PI / 6 },
    { name: "Bando roof", position: [0, 44, 12.3], yaw: 0 },
    { name: "Container canyon", position: [35, 4, 0], yaw: 0 },
  ],
  courses: [yardLoop],
};
