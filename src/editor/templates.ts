/** Starting points for new tracks. Each one is flyable by a bot (see the tests). */
import type { CourseGate } from "@fpvdronejs/core/race";
import { newTrack, type Track } from "../tracks";
import type { Prop } from "../maps";

export interface Template {
  id: string;
  name: string;
  blurb: string;
  make(author: Track["author"]): Track;
}

const gate = (
  id: string,
  x: number,
  y: number,
  z: number,
  heading: number,
  extra: Partial<CourseGate> = {},
): CourseGate => ({
  id,
  position: [x, y, z],
  heading,
  size: [2, 2],
  ...extra,
});

export const templates: Template[] = [
  {
    id: "figure-8",
    name: "Figure 8",
    blurb: "Flat grass, two loops crossing in the middle. A classic warm-up.",
    make(author) {
      const t = newTrack({ kind: "flat", size: 300, ground: "grass" }, author, "Figure 8");
      t.course.gates = [
        gate("start", 0, 0, 2, 45, { shape: "finish", size: [4, 2.6] }),
        gate("g1", 30, 30, 2.2, 90),
        gate("g2", 60, 0, 2.5, 180),
        gate("g3", 30, -30, 2.2, 270),
        gate("g4", -30, 30, 2.2, 270),
        gate("g5", -60, 0, 2.5, 180),
        gate("g6", -30, -30, 2.2, 90),
      ];
      t.course.start = { position: [-10, -10, 0], heading: 45 };
      t.course.laps = 3;
      t.props = [
        { kind: "cone", at: [0, 15, 0] },
        { kind: "cone", at: [0, -15, 0] },
      ];
      return t;
    },
  },
  {
    id: "drag",
    name: "Drag race",
    blurb: "Tarmac strip: flat out down the straight, round the far arch and back.",
    make(author) {
      const t = newTrack({ kind: "flat", size: 600, ground: "tarmac" }, author, "Drag race");
      t.course.gates = [
        gate("start", 0, 0, 2, 0, { shape: "finish", size: [4, 2.6] }),
        gate("g1", 0, 120, 3, 0, { size: [3, 3] }),
        gate("turn", 10, 180, 4, 90, { shape: "round", size: [3, 3] }),
        gate("g2", 20, 120, 3, 180, { size: [3, 3] }),
        gate("g3", 10, -30, 2.5, 270, { size: [3, 3] }),
      ];
      t.course.start = { position: [0, -10, 0], heading: 0 };
      t.course.laps = 2;
      const arches: Prop[] = [60, 90].map((y) => ({
        kind: "arch",
        at: [-12, y, 0],
        width: 4,
        height: 3,
        color: 0x2f80ed,
      }));
      t.props = arches;
      return t;
    },
  },
  {
    id: "bando-line",
    name: "Bando line",
    blurb: "The Yard: straight through the bando's ground floor, under the crane and back down the container canyon.",
    make(author) {
      const t = newTrack({ kind: "map", mapId: "yard" }, author, "Bando line");
      t.course.gates = [
        gate("start", 0, 20, 2, 0, { shape: "finish", size: [4, 2.6] }),
        gate("g1", 0, 36, 1.8, 0, { size: [2.4, 2.2] }),
        gate("g2", 0, 62, 2.2, 0, { size: [2.4, 2.2] }),
        gate("g3", 8, 92, 5, 90, { size: [3, 3] }),
        gate("g4", 35, 70, 3, 180, { shape: "round", size: [3, 3] }),
        gate("g5", 35, 30, 2.4, 180, { size: [2.6, 2.4] }),
        gate("g6", 20, -12, 2.4, 270, { size: [2.6, 2.4] }),
      ];
      t.course.start = { position: [0, 10, 0], heading: 0 };
      t.course.laps = 2;
      return t;
    },
  },
  {
    id: "meadow-sprint",
    name: "Meadow sprint",
    blurb: "The Field: a quick out-and-back past the pond, with a dive gate.",
    make(author) {
      const t = newTrack({ kind: "map", mapId: "field" }, author, "Meadow sprint");
      t.course.gates = [
        gate("start", 10, 0, 2, 0, { shape: "finish", size: [4, 2.6] }),
        gate("g1", 10, 35, 2.5, 0),
        gate("dive", 25, 55, 4, 90, { tilt: -90, size: [3, 3] }),
        gate("g2", 40, 50, 2.5, 120),
        gate("g3", 60, 25, 3, 180),
        gate("g4", 40, -5, 2.5, 270),
      ];
      t.course.start = { position: [10, -10, 0], heading: 0 };
      t.course.laps = 2;
      return t;
    },
  },
];
