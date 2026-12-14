/**
 * Flight school: a ladder from "never flown" to an acro gate run, on The Field's training area. Each stage uses an
 * easier flight mode than the next, so newcomers learn one thing at a time.
 */
import type { FlightMode, Spawn, Vec3 } from "@fpvdronejs/core";
import { gateAt, headingToYaw, resolveCourse, type Course, type Gate } from "@fpvdronejs/core/race";
import {
  holdAltitude,
  land,
  maxTilt,
  noCrash,
  passGates,
  reach,
  smoothness,
  stayInside,
  within,
  type Objective,
} from "@fpvdronejs/core/challenge";
import type { Marker } from "../game/modes";
import { field } from "../maps/field";

export interface SchoolChallenge {
  id: string;
  title: string;
  /** One line telling the pilot what to do and how. */
  hint: string;
  flightMode: FlightMode;
  spawn: Spawn;
  startOn?: "arm" | "takeoff" | "now";
  objectives: () => Objective[];
  markers?: Marker[];
  /** Gates to show and collide with. */
  course?: Course;
}

export interface SchoolStage {
  id: string;
  title: string;
  blurb: string;
  challenges: SchoolChallenge[];
}

const pad: Spawn = { position: [10, 18, 0], yaw: 0 };
const g = (id: string, at: Vec3, heading: number, size: [number, number] = [2.6, 2.6]): Gate =>
  gateAt(id, at, headingToYaw(heading), size);

/** A course holding just these gates (so they're drawn and solid), with a start nobody uses. */
const gatesCourse = (
  name: string,
  gates: { id: string; position: Vec3; heading: number; size?: [number, number] }[],
): Course => ({
  version: 1,
  name,
  space: "local",
  laps: 1,
  start: { position: pad.position as [number, number, number], heading: 0 },
  gates: gates.map((x) => ({
    id: x.id,
    position: x.position as [number, number, number],
    heading: x.heading,
    size: x.size ?? [2.6, 2.6],
  })),
});

const slalom = [
  { id: "a", position: [7, 28, 2] as Vec3, heading: 0 },
  { id: "b", position: [15, 37, 2.5] as Vec3, heading: 30 },
  { id: "c", position: [10, 47, 2.5] as Vec3, heading: 330 },
  { id: "d", position: [16, 56, 3] as Vec3, heading: 20 },
];

const loopGate = { id: "loop", position: [15, 28, 3] as Vec3, heading: 0, size: [3, 3] as [number, number] };
const splitGate = { id: "split", position: [15, 30, 3] as Vec3, heading: 180, size: [3, 3] as [number, number] };
const meadow = field.courses[0]!;

export const school: SchoolStage[] = [
  {
    id: "velocity",
    title: "1 · First flights",
    blurb: "Velocity mode: the sticks set where you go, and letting go stops the quad. Like a camera drone.",
    challenges: [
      {
        id: "v1",
        title: "Take off and come back",
        hint: "Arm, push throttle up to climb, fly to the blue ball, then the orange one, and land on the pad.",
        flightMode: "velocity",
        spawn: pad,
        objectives: () => [
          reach([10, 30, 3], 1.6, "Fly to the blue ball"),
          reach([20, 22, 4], 1.6, "Then the orange ball"),
          land({ position: [10, 18, 0], radius: 1.5 }, 2.5, "Land on the pad"),
          noCrash(),
        ],
        markers: [
          { kind: "ball", at: [10, 30, 3], radius: 1.6, color: 0x4aa3ff },
          { kind: "ball", at: [20, 22, 4], radius: 1.6, color: 0xff7a3a },
        ],
      },
      {
        id: "v2",
        title: "Marker square",
        hint: "Fly round the four markers in order. Turn with yaw (left stick sideways) to face where you're going.",
        flightMode: "velocity",
        spawn: pad,
        objectives: () => [
          reach([5, 25, 4], 1.6, "Marker 1"),
          reach([5, 38, 4], 1.6, "Marker 2"),
          reach([20, 38, 4], 1.6, "Marker 3"),
          reach([20, 25, 4], 1.6, "Marker 4"),
          noCrash(),
          within(90, { par: 40 }),
        ],
        markers: [
          { kind: "ball", at: [5, 25, 4], radius: 1.6 },
          { kind: "ball", at: [5, 38, 4], radius: 1.6 },
          { kind: "ball", at: [20, 38, 4], radius: 1.6 },
          { kind: "ball", at: [20, 25, 4], radius: 1.6 },
        ],
      },
    ],
  },
  {
    id: "althold",
    title: "2 · Hover and land",
    blurb: "Altitude hold: you tilt the quad yourself now, but it keeps its height for you. Centre throttle holds.",
    challenges: [
      {
        id: "a1",
        title: "Hover box",
        hint: "Climb into the box and stay inside for five seconds. Small stick movements!",
        flightMode: "altHold",
        spawn: pad,
        objectives: () => [stayInside({ min: [7, 23, 2], max: [13, 29, 5] }, 5, "Hover in the box for 5 s"), noCrash()],
        markers: [{ kind: "box", min: [7, 23, 2], max: [13, 29, 5] }],
      },
      {
        id: "a2",
        title: "Pad to pad",
        hint: "Take off, fly to the blue pad and land gently. Lower the throttle slowly as you come down.",
        flightMode: "altHold",
        spawn: pad,
        objectives: () => [
          land({ position: [22, 32, 0], radius: 1.4 }, 1.5, "Land on the blue pad"),
          noCrash(),
          within(60, { par: 20 }),
        ],
        markers: [{ kind: "ring", at: [22, 32, 0.6], radius: 1.4 }],
      },
      {
        id: "a3",
        title: "Hold the height",
        hint: "Keep between 4 and 6 metres for 8 seconds while you fly around.",
        flightMode: "altHold",
        spawn: pad,
        objectives: () => [holdAltitude([4, 6], 8, {}, "Stay at 4–6 m for 8 s"), noCrash()],
        markers: [{ kind: "box", min: [-5, 10, 4], max: [30, 45, 6], color: 0x5fd08f }],
      },
    ],
  },
  {
    id: "angle",
    title: "3 · Angle mode",
    blurb: "Angle mode: you control the throttle too. The quad levels itself when you let go of the right stick.",
    challenges: [
      {
        id: "g1",
        title: "Gentle gates",
        hint: "Fly through the four gates in order. Keep the throttle steady and the tilt small.",
        flightMode: "angle",
        spawn: pad,
        startOn: "takeoff",
        course: gatesCourse("Slalom", slalom),
        objectives: () => [
          passGates(slalom.map((x) => g(x.id, x.position, x.heading))),
          maxTilt(45),
          noCrash(),
          within(60, { par: 20 }),
        ],
      },
      {
        id: "g2",
        title: "Out and back",
        hint: "Through the gates, round the far one and land back on the pad.",
        flightMode: "angle",
        spawn: pad,
        startOn: "takeoff",
        course: gatesCourse("Slalom", slalom),
        objectives: () => [
          passGates(slalom.map((x) => g(x.id, x.position, x.heading))),
          land({ position: [10, 18, 0], radius: 1.5 }, 2),
          noCrash(),
          within(90, { par: 35 }),
          smoothness(),
        ],
      },
    ],
  },
  {
    id: "acro",
    title: "4 · Acro",
    blurb: "Acro (rate) mode: the way real FPV pilots fly. The quad holds whatever angle you leave it at.",
    challenges: [
      {
        id: "r1",
        title: "Acro hover",
        hint: "Hover in the box for four seconds. Small corrections, and keep the throttle smooth.",
        flightMode: "acro",
        spawn: pad,
        objectives: () => [
          stayInside({ min: [6, 22, 1.5], max: [14, 30, 5] }, 4, "Hover in the box for 4 s"),
          noCrash(),
        ],
        markers: [{ kind: "box", min: [6, 22, 1.5], max: [14, 30, 5] }],
      },
      {
        id: "r2",
        title: "Orbit",
        hint: "Circle the blue pad through the four balls, nose pointing in. Roll and yaw together.",
        flightMode: "acro",
        spawn: pad,
        objectives: () => [
          reach([22, 24, 4], 2, "South ball"),
          reach([30, 32, 4], 2, "East ball"),
          reach([22, 40, 4], 2, "North ball"),
          reach([14, 32, 4], 2, "West ball"),
          noCrash(),
          within(60, { par: 15 }),
          smoothness(),
        ],
        markers: [
          { kind: "ball", at: [22, 24, 4], radius: 2 },
          { kind: "ball", at: [30, 32, 4], radius: 2 },
          { kind: "ball", at: [22, 40, 4], radius: 2 },
          { kind: "ball", at: [14, 32, 4], radius: 2 },
        ],
      },
      {
        id: "r3",
        title: "Split-S",
        hint: "Climb to the high ball, roll upside down and pull through to come back through the gate the other way.",
        flightMode: "acro",
        spawn: pad,
        course: gatesCourse("Split-S", [splitGate]),
        objectives: () => [
          reach([15, 44, 16], 3, "Climb to the high ball"),
          passGates(
            [g(splitGate.id, splitGate.position, splitGate.heading, splitGate.size)],
            {},
            "Back through the gate",
          ),
          noCrash(),
          within(40, { par: 12 }),
        ],
        markers: [{ kind: "ball", at: [15, 44, 16], radius: 3 }],
      },
      {
        id: "r4",
        title: "Power loop",
        hint: "Through the gate, pull up and over in a loop, and through it again the same way.",
        flightMode: "acro",
        spawn: pad,
        startOn: "takeoff",
        course: gatesCourse("Power loop", [loopGate]),
        objectives: () => {
          const gate = g(loopGate.id, loopGate.position, loopGate.heading, loopGate.size);
          return [passGates([gate, gate], {}, "Through the gate twice"), noCrash(), within(40, { par: 10 })];
        },
      },
      {
        id: "r5",
        title: "Graduation lap",
        hint: "One lap of the Meadow Loop in acro, no crashes. Then you're ready to race.",
        flightMode: "acro",
        spawn: { position: meadow.start.position, yaw: headingToYaw(meadow.start.heading ?? 0) },
        startOn: "takeoff",
        course: meadow,
        objectives: () => {
          const gates = resolveCourse(meadow).gates;
          return [
            passGates([...gates, gates[0]!], {}, "One lap of the Meadow Loop"),
            noCrash(),
            within(120, { par: 35 }),
            smoothness(),
          ];
        },
      },
    ],
  },
];

export const allChallenges = school.flatMap((s) => s.challenges);

/** The first challenge without a star yet (what to do next). */
export function nextChallenge(progress: Record<string, number>): SchoolChallenge | null {
  return allChallenges.find((c) => !progress[c.id]) ?? null;
}

/** A stage unlocks when every challenge in the stage before it has a star. */
export function stageUnlocked(index: number, progress: Record<string, number>): boolean {
  if (index === 0) return true;
  return school[index - 1]!.challenges.every((c) => (progress[c.id] ?? 0) > 0);
}
