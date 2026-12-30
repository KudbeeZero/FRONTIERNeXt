import { describe, expect, it } from "vitest";
import type { LandParcel } from "@shared/schema";
import { project } from "./projection";
import { MINE_RGB, bakeTerritory, planetPainter, territoryBaker, renderPlanet, toned, unproject } from "./terrain";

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
  it("gives every texel its truly nearest plot, at the poles and across the date line too", () => {
    const parcels = Array.from({ length: 2_000 }, (_, i) => plot(`p${i}`, Math.asin(1 - (2 * i + 1) / 2_000) * (180 / Math.PI), ((i * 137.50776) % 360) - 180));
    const t = bakeTerritory(parcels, "me", 144, 72), rad = Math.PI / 180;
    const at = parcels.map((p) => [Math.cos(p.lat * rad) * Math.cos(p.lng * rad), Math.cos(p.lat * rad) * Math.sin(p.lng * rad), Math.sin(p.lat * rad)]);
    let wrong = 0;
    for (let ty = 0; ty < 72; ty++) for (let tx = 0; tx < 144; tx++) {
      const lat = (90 - (ty + 0.5) * 2.5) * rad, lng = ((tx + 0.5) * 2.5 - 180) * rad;
      const dot = (c: number[]) => Math.cos(lat) * Math.cos(lng) * c[0] + Math.cos(lat) * Math.sin(lng) * c[1] + Math.sin(lat) * c[2];
      if (dot(at[t.plot[ty * 144 + tx]]) < Math.max(...at.map(dot)) - 1e-12) wrong++;
    }
    expect(wrong).toBe(0);
  }, 20_000);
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

describe("the resting view", () => {
  const view = { lat: 0, lng: 0, radius: 2_000 }, size = { w: 200, h: 100 };
  const paint = (parcels: LandParcel[]) => {
    const out = new Uint8ClampedArray(size.w * size.h * 4);
    renderPlanet(bakeTerritory(parcels, "me", 72, 36), view, size, true, out);
    return Array.from({ length: size.w }, (_, x) => [...out.slice((50 * size.w + x) * 4, (50 * size.w + x) * 4 + 3)]);
  };
  it("draws a border where it really is, two pixels wide, not in texel steps", () => {
    // The two plots meet on the meridian 0.3 degrees east: between texel edges, 10.5 px right of centre.
    const row = paint([plot("a", 0, -1.7, { ownerId: "me" }), plot("b", 0, 2.3)]);
    const line = row.flatMap((rgb, x) => (rgb.every((c, n) => Math.abs(c - MINE_RGB[n]) <= 2) ? [x] : []));
    expect(line).toHaveLength(2);
    expect(Math.abs(line[1] - 110)).toBeLessThanOrEqual(1);
  });
  it("never gives rival-coloured ground to volcanic rock", () => {
    const [r, g, b] = toned("volcanic");
    expect(r - Math.max(g, b)).toBeLessThanOrEqual(0);
  });
});

describe("painting in steps", () => {
  it("takes several steps and ends with the same picture", () => {
    const texture = bakeTerritory([plot("a", 0, -1.7, { ownerId: "me" }), plot("b", 0, 2.3)], "me", 72, 36);
    const view = { lat: 0, lng: 0, radius: 2_000 }, size = { w: 60, h: 40 };
    const whole = new Uint8ClampedArray(60 * 40 * 4), sliced = new Uint8ClampedArray(60 * 40 * 4);
    renderPlanet(texture, view, size, true, whole);
    const step = planetPainter(texture, view, size, true, sliced);
    let steps = 1;
    while (!step()) steps++;
    expect(steps).toBeGreaterThan(1);
    expect(sliced).toEqual(whole);
  });
});

describe("baking without stalling", () => {
  const plots = [plot("a", 0, -90, { ownerId: "me" }), plot("b", 0, 90)];
  it("bakes a band at a time to the same picture", () => {
    const whole = bakeTerritory(plots, "me", 144, 72), step = territoryBaker(plots, "me", 144, 72);
    let steps = 1, baked = step();
    while (!baked) { steps++; baked = step(); }
    expect(steps).toBeGreaterThan(1);
    expect(baked.data).toEqual(whole.data);
  });
  it("does not work the ground out again when only the holder changes", () => {
    const before = bakeTerritory(plots, "me", 72, 36), after = bakeTerritory([plots[0], { ...plots[1], ownerId: "me" }], "me", 72, 36);
    expect(after.plot).toBe(before.plot);
    expect(after.data).not.toEqual(before.data);
    expect(bakeTerritory([plots[0], { ...plots[1], lat: 40 }], "me", 72, 36).plot).not.toBe(before.plot);
  });
});

describe("telling one unclaimed plot from the next", () => {
  const size = { w: 200, h: 100 };
  const row = (radius: number, gap: number) => {
    const out = new Uint8ClampedArray(size.w * size.h * 4);
    renderPlanet(bakeTerritory([plot("a", 0, -gap), plot("b", 0, gap)], "me", 720, 360), { lat: 0, lng: 0, radius }, size, true, out);
    return Array.from({ length: size.w }, (_, x) => out[(50 * size.w + x) * 4 + 1]);
  };
  // How far the middle of the row, where the two meet, departs from the ground either side of it.
  const seam = (g: number[]) => Math.max(...g.slice(97, 103).map((v) => v - (g[90] + g[110]) / 2));
  it("draws a faint edge between them once plots are big enough to see", () => {
    expect(seam(row(2_000, 0.7))).toBeGreaterThan(12);
  });
  it("leaves the far view clean", () => {
    expect(seam(row(500, 3))).toBeLessThan(12);
  });
});

describe("a small picture first", () => {
  it("does not throw away the ground of the full one", () => {
    const parcels = [plot("a", 0, -90), plot("b", 0, 90)];
    const full = bakeTerritory(parcels, "me", 144, 72);
    bakeTerritory(parcels, "me", 72, 36);
    expect(bakeTerritory(parcels, "me", 144, 72).plot).toBe(full.plot);
  });
});
