import { describe, expect, it, vi } from "vitest";
import { validateStyleMin } from "@maplibre/maplibre-gl-style-spec";

vi.mock("maplibre-gl", () => ({ default: {} }));
vi.mock("maplibre-gl/dist/maplibre-gl.css", () => ({}));

describe("World mode map looks", () => {
  it("the satellite style is valid and keeps 3D buildings", async () => {
    const { styleFor } = await import("./world");
    const style = styleFor("satellite");
    expect(typeof style).toBe("object");
    expect(validateStyleMin(style as never)).toEqual([]);
    expect((style as { layers: { type: string }[] }).layers.some((l) => l.type === "fill-extrusion")).toBe(true);
    expect(typeof styleFor("streets")).toBe("string");
    expect(typeof styleFor("light")).toBe("string");
  });
});
