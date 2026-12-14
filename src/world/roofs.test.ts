import { describe, expect, it } from "vitest";
import { roofColour } from "./roofs";

const solid = (r: number, g: number, b: number, size = 8) => {
  const data = new Uint8ClampedArray(size * size * 4);
  for (let i = 0; i < size * size; i++) data.set([r, g, b, 255], i * 4);
  return { data, size };
};

describe("roof colours", () => {
  it("takes the imagery colour, nudged towards grey", () => {
    expect(roofColour(solid(200, 40, 30), 0.5, 0.5)).toBe("#be3e36");
    expect(roofColour(solid(0, 0, 0), 0.5, 0.5)).toBe("#1e1e1e");
    expect(roofColour(null, 0.5, 0.5)).toBe("#b3aea6");
  });
  it("stays inside the tile at its edges", () => {
    expect(roofColour(solid(255, 255, 255), 0, 0)).toBe("#eaeaea");
    expect(roofColour(solid(255, 255, 255), 1, 1)).toBe("#eaeaea");
  });
});
