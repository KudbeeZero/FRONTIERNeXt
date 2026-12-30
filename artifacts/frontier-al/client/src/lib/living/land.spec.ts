import { describe, expect, it } from "vitest";
import * as THREE from "three";
import type { BiomeType } from "@shared/schema";
import { COUNTRY, groundMesh, landOf, plantOf, REACH, roadMesh, scatter } from "./land";
import { haulRoute, Life, shuttle, visitAt } from "./life";
import { FIT, PAD, PLATE, SEAT } from "./settlement";
import { along, atGate, descent, eyeOf, poseFor, stepOn, walkable } from "./view";

const biomes = Object.keys(COUNTRY) as BiomeType[], next = [{ x: 50.9, z: 0 }, { x: -20, z: -120 }];
const round = (o: { x: number; z: number }, r: number) => Array.from({ length: 60 }, (_, i) => [o.x + Math.sin(i) * r, o.z + Math.cos(i) * r] as const);

describe("the country round a settlement", () => {
  it("never reaches onto any settlement's plate, in every kind of terrain", () => {
    for (const b of biomes) { const l = landOf(b, 3332, next); for (const o of [{ x: 0, z: 0 }, ...next]) for (const r of [0, 12, PLATE, PLATE + 0.9]) for (const [x, z] of round(o, r)) expect(l.height(x, z)).toBe(0); }
  });
  it("is never below the ground, ends flat, and rises to mountains only where the terrain has them", () => {
    const top = (b: BiomeType) => { const l = landOf(b, 7, []); let m = 0; for (let r = 30; r <= REACH; r += 7) for (const [x, z] of round({ x: 0, z: 0 }, r)) { const y = l.height(x, z); expect(y).toBeGreaterThanOrEqual(0); if (r > REACH - 14) expect(y).toBe(0); m = Math.max(m, y); } return m; };
    expect(top("mountain")).toBeGreaterThan(35); expect(top("swamp")).toBeLessThan(20); expect(top("water")).toBe(0);
  });
  it("is the same at every visit and different from plot to plot", () => {
    const at = (seed: number) => [...groundMesh(landOf("forest", seed, []), seed, false).attributes.position.array].slice(9000, 9300);
    expect(at(5)).toEqual(at(5)); expect(at(5)).not.toEqual(at(6));
  });
  it("puts no stone or tree on a plate or on the road, and ends the road before a neighbour", () => {
    const south = [{ x: 3, z: 60 }], l = landOf("forest", 12, south);
    const all = scatter(l, 4, 400, { from: 26, to: 160, clump: 0.3, size: [1, 2], steep: 1 }); expect(all.length).toBeGreaterThan(150);
    for (const s of all) { expect(l.free(s.x, s.z)).toBeGreaterThan(1.2); expect(l.roadGap(s.x, s.z)).toBeGreaterThan(2.2); }
    expect(l.roadEnd).toBeLessThan(60 - PLATE); expect(roadMesh(l).attributes.position.count).toBeGreaterThan(0);
  });
  it("has a plant for each terrain that stands on the ground", () => {
    for (const b of biomes) { const g = plantOf(COUNTRY[b].plant, COUNTRY[b].leaf); g.computeBoundingBox(); expect(g.boundingBox!.min.y).toBeLessThan(0.15); expect(g.boundingBox!.max.y).toBeGreaterThan(1); expect(g.attributes.position.count).toBeLessThan(1500); }
  });
});

describe("movement in a settlement", () => {
  const look = new Proxy({}, { get: () => new THREE.MeshBasicMaterial() }) as never;
  const parts = (types: (keyof typeof SEAT)[], level: 1 | 2 | 3) => { const l = new Life(types.map((type) => ({ type, level })), landOf("plains", 1, []), look, 1); l.step(12.3); const n = l.group.children.length; l.group.traverse((o) => { for (const v of o.position.toArray()) expect(Number.isFinite(v)).toBe(true); }); l.dispose(); return n; };
  it("shows nothing that belongs to a building which does not stand", () => {
    expect(parts(["headquarters"], 1)).toBe(1); // one post: only the shuttle; no haulers, no drones, no crews, no power
    expect(parts(["headquarters", "mine"], 1) - parts(["headquarters", "mine", "power_plant"], 1)).toBeLessThan(0);
    expect(parts(["headquarters", "mine"], 1)).toBeLessThan(parts(["headquarters", "mine", "farm", "warehouse", "power_plant"], 3));
  });
  it("brings the shuttle down on the pad, clear of every building, and never lets it appear or vanish close by", () => {
    for (const [type, at] of Object.entries(SEAT)) expect(Math.hypot(PAD.x - at.x, PAD.z - at.z), type).toBeGreaterThan(9 * FIT + 2);
    expect(Math.hypot(PAD.x, PAD.z) + 3.1).toBeLessThan(PLATE); shuttle().bake(false).forEach((g) => { g.computeBoundingSphere(); expect(g.boundingSphere!.radius).toBeLessThan(3.1); });
    let last = visitAt(0); for (let t = 0; t <= 130; t += 0.1) { const v = visitAt(t); if (v.shown !== last.shown) expect(Math.min(v.off, last.off)).toBeGreaterThan(180); else expect(Math.abs(v.high - last.high) + Math.abs(v.off - last.off)).toBeLessThan(5); last = v; }
    expect(visitAt(28)).toEqual({ high: 0, off: 0, shown: true });
  });
  it("keeps the haulers on the ring, the gate road and the road outside", () => {
    const l = landOf("mountain", 9, []), r = haulRoute(l), p = new THREE.Vector3();
    for (let d = 0; d < r.length; d += 1.7) { r.at(d, p); const ring = Math.abs(Math.hypot(p.x, p.z) - 9.55) < 1.7, road = Math.abs(p.x - l.roadX(p.z)) < 1.3; expect(ring || road, `${p.x} ${p.z}`).toBe(true); }
  });
});

describe("getting there and walking about", () => {
  it("comes down without a jump, past the power plant, and ends exactly at the doors", () => {
    const to = poseFor("headquarters", [{ type: "headquarters", level: 3 }], 1.7), way = descent({ x: 0, y: 0, z: 0, dist: 4000, yaw: 2.9, pitch: 1.2 }, to);
    let last = eyeOf(along(way, 0)); const end = along(way, 1);
    for (const k of ["x", "y", "z", "dist", "yaw", "pitch"] as const) expect(Math.cos(end[k]) - Math.cos(to[k])).toBeCloseTo(0, 5);
    for (let i = 1; i <= 600; i++) { const p = along(way, i / 600), e = eyeOf(p); expect(e.distanceTo(last)).toBeLessThan(Math.max(1.5, p.dist * 0.05)); expect(e.y).toBeGreaterThan(0.5); last = e; }
  });
  it("lets a visitor in by the gate only, and not through buildings", () => {
    const all = Object.keys(SEAT) as (keyof typeof SEAT)[]; let f = atGate();
    for (let i = 0; i < 2000; i++) f = stepOn(f, 0.05, 0, all);
    expect(Math.hypot(f.x, f.z)).toBeLessThan(5); expect(Math.hypot(f.x, f.z)).toBeGreaterThan(4); // stands at the headquarters' doors
    let g = { x: 12, z: 30, yaw: 0, pitch: 0 }; for (let i = 0; i < 400; i++) g = stepOn(g, 0.05, 0, all); expect(Math.hypot(g.x, g.z)).toBeGreaterThan(PLATE);
    expect(walkable(0, 9.5, all)).toBe(true); expect(walkable(0, 400, all)).toBe(false);
  });
});
