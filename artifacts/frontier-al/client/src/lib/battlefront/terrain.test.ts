import { describe, expect, it } from "vitest";
import type { LandParcel } from "@shared/schema";
import { project } from "./projection";
import { MINE_RGB, bakeTerritory, toned, unproject } from "./terrain";

const plot = (id: string, lat: number, lng: number, over: Partial<LandParcel> = {}) => ({ id, lat, lng, biome: "forest", ownerId: null, effectiveFaction: null, ...over }) as LandParcel;

describe("reading the map back", () => {
  const view = { lat: 20, lng: 30, radius: 900 }, size = { w: 800, h: 600 };
  it("turns a screen point back into the place that was drawn there", () => {
    const at = project(25, 41, view, size)!, back = unproject(at.x, at.y, view, size)!;
    expect(back.lat).toBeCloseTo(25, 5);
    expect(back.lng).toBeCloseTo(41, 5);
  });
  it("is nothing off the planet", () => {
    expect(unproject(0, 0, { ...view, radius: 300 }, size)).toBeNull();
  });
});

describe("painting the planet by plot", () => {
  const texel = (t: { w: number; h: number; data: Uint8ClampedArray }, lat: number, lng: number) => {
    const i = (Math.floor(((90 - lat) / 180) * t.h) * t.w + Math.floor(((lng + 180) / 360) * t.w)) * 4;
    return [...t.data.slice(i, i + 3)];
  };
  it("gives the ground between plots the terrain of the nearest one", () => {
    const t = bakeTerritory([plot("a", 0, -90), plot("b", 0, 90, { biome: "desert" })], "me", 72, 36);
    const near = (rgb: number[], biome: string) => rgb.every((c, i) => Math.abs(c - toned(biome)[i]) <= 0.26 * toned(biome)[i] + 2);
    expect(near(texel(t, 10, -100), "forest")).toBe(true);
    expect(near(texel(t, -20, 80), "desert")).toBe(true);
  });
  it("keeps terrain dim enough for holdings to stand out", () => {
    for (const biome of ["desert", "tundra", "plains"]) expect(Math.max(...toned(biome))).toBeLessThan(120);
  });
  it("marks the viewer's land with its own colour and a border against the next holding", () => {
    const t = bakeTerritory([plot("a", 0, -90, { ownerId: "me" }), plot("b", 0, 90)], "me", 72, 36);
    expect(texel(t, 0, -90)[2]).toBeGreaterThan(toned("forest")[2] * 1.3);
    const row = Array.from({ length: 72 }, (_, x) => texel(t, 0, -180 + x * 5 + 1));
    expect(row).toContainEqual(MINE_RGB);
  });
});
