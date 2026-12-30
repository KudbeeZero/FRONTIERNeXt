import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { APRON, DEEP, INNER, lane, lotModel, lotsOf, placeOf, WIDE, type Use } from "./district";
import { landOf } from "./land";
import { PLATE } from "./settlement";
import { poseFor, stepOn, walkable } from "./view";

const row = (subIndex: number, o: object = {}) => ({ subIndex, ownerId: null as string | null, archetype: null as Use | null, archetypeLevel: 0, ...o });
const all = Array.from({ length: 9 }, (_, i) => i);
const corners = (i: number) => { const p = placeOf(i); return [[1, 1], [-1, 1], [1, -1], [-1, -1]].map(([a, b]) => { const u = (a * WIDE) / 2, v = (b * DEEP) / 2; return [p.x + u * Math.cos(p.yaw) + v * Math.sin(p.yaw), p.z - u * Math.sin(p.yaw) + v * Math.cos(p.yaw)]; }); };

describe("the subplots round a settlement", () => {
  it("draws exactly what the server lists, and nothing on land that nobody owns", () => {
    const lots = lotsOf([row(3, { ownerId: "a", archetype: "fortress", archetypeLevel: 2 }), row(0), row(1, { archetype: "trade", archetypeLevel: 1 }), row(12), row(2, { ownerId: "b" })]);
    expect(lots).toEqual([{ index: 0, ownerId: null, use: null, tier: 1 }, { index: 1, ownerId: null, use: null, tier: 1 }, { index: 2, ownerId: "b", use: null, tier: 1 }, { index: 3, ownerId: "a", use: "fortress", tier: 2 }]);
  });
  it("keeps every lot outside the wall, off the gate road and on level ground", () => {
    const land = landOf("mountain", 9, [], APRON);
    for (const i of all) for (const [x, z] of corners(i)) {
      const r = Math.hypot(x, z); expect(r).toBeGreaterThan(PLATE + 2); expect(r).toBeLessThan(PLATE + APRON + 1);
      if (z > 0) expect(Math.abs(x)).toBeGreaterThan(3); expect(land.height(x, z)).toBeLessThan(0.05);
    }
  });
  it("never lets two lots overlap", () => {
    for (const i of all) for (const j of all) if (i < j) { const a = placeOf(i), b = placeOf(j); expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(WIDE); }
  });
  it("gives way to a neighbour's settlement", () => {
    const near = { x: Math.sin(Math.PI / 5) * 54, z: Math.cos(Math.PI / 5) * 54 }, p = placeOf(0, [near]);
    expect(p.size).toBeLessThan(1); expect(placeOf(4, [near]).size).toBe(1);
    if (p.size) expect(Math.hypot(near.x - p.x, near.z - p.z)).toBeGreaterThan(PLATE + (Math.hypot(WIDE, DEEP) / 2) * p.size);
    expect(placeOf(0, [{ x: Math.sin(Math.PI / 5) * 40, z: Math.cos(Math.PI / 5) * 40 }]).size).toBe(0);
  });
  it.each(["resource", "trade", "fortress", "energy", "free", "open"] as const)("keeps %s inside its own lot", (use) => {
    for (const tier of [1, 2, 3] as const) for (const list of lotModel(use, tier).lists.values()) for (const g of list) {
      g.computeBoundingBox(); const b = g.boundingBox as THREE.Box3;
      expect(Math.max(-b.min.x, b.max.x)).toBeLessThanOrEqual(WIDE / 2 + 0.1); expect(b.max.z).toBeLessThanOrEqual(DEEP / 2 + 0.1); expect(b.min.z).toBeGreaterThan(-DEEP / 2 - 1); expect(b.min.y).toBeGreaterThan(-0.1);
    }
  });
  it("leaves the lane open to walk on, and stops at what stands on a lot", () => {
    const p = placeOf(1), out = { x: Math.sin(p.yaw), z: Math.cos(p.yaw) };
    expect(walkable(out.x * (PLATE + 1.5), out.z * (PLATE + 1.5), [], all)).toBe(true);
    expect(walkable(p.x, p.z, [], all)).toBe(false); expect(walkable(p.x, p.z, [], [0])).toBe(true);
    const f = { x: out.x * (INNER - 0.1), z: out.z * (INNER - 0.1), yaw: Math.atan2(-out.x, -out.z), pitch: 0 }; expect(Math.hypot(...Object.values(stepOn(f, 0.5, 0, [], all)).slice(0, 2) as [number, number])).toBeLessThan(INNER + 0.01);
  });
  it("shows a subplot from outside, with its settlement behind", () => { const v = poseFor(null, [], 1.8, 4), p = placeOf(4); expect(Math.hypot(v.x, v.z)).toBeGreaterThan(PLATE); expect(Math.abs(v.yaw - p.yaw)).toBeLessThan(0.5); expect(lane().lists.size).toBeGreaterThan(0); });
});
