import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { generateFibonacciSphere } from "../../../server/sphereUtils";
import { headquarters, MODELS, type Model } from "@/lib/living/buildings";
import { LAYOUT } from "./showcase";
import { around, cell, CELL, HALF, plots, RADIUS } from "./world";

/** All corner points of a building, moving parts at rest included. */
function points(m: Model): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  const take = (g: THREE.BufferGeometry, at: THREE.Matrix4) => { const p = g.attributes.position; for (let i = 0; i < p.count; i++) out.push(new THREE.Vector3().fromBufferAttribute(p as THREE.BufferAttribute, i).applyMatrix4(at)); };
  for (const g of m.still.bake().values()) take(g, new THREE.Matrix4());
  for (const x of m.movers) for (const g of x.parts.bake().values()) take(g, new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...(x.turn ?? [0, 0, 0]))).setPosition(...x.at));
  return out;
}
const all: [string, () => Model][] = [["headquarters 1", () => headquarters(1)], ["headquarters 2", () => headquarters(2)], ["headquarters 3", () => headquarters(3)], ...Object.entries(MODELS)];

describe("Living Architecture", () => {
  it("puts every plot exactly where the server puts it", () => {
    const ours = plots(), theirs = generateFibonacciSphere(21_000);
    expect(ours.length).toBe(21_000);
    expect(ours.every((p, i) => p.id === theirs[i].plotId && p.lat === theirs[i].lat && p.lng === theirs[i].lng)).toBe(true);
  });
  it("turns the chosen plot to the top and keeps all distances", () => {
    const some = plots(), home = some[8127], { places } = around(home, some);
    expect(places[8127].at.length()).toBeLessThan(1e-6);
    expect(places.every((p) => Math.abs(p.at.clone().add(new THREE.Vector3(0, RADIUS, 0)).length() - RADIUS) < 1e-6)).toBe(true);
  });
  it("divides a plot into nine subplots, in the game's order, that fill it", () => {
    expect(LAYOUT.length).toBe(9);
    expect(cell(0)).toEqual([-CELL, -CELL]); expect(cell(1)).toEqual([0, -CELL]); expect(cell(3)).toEqual([-CELL, 0]);
    expect(CELL * 3).toBe(HALF * 2);
  });
  it.each(all)("%s stands on the ground, inside its subplot, within budget", (_name, make) => {
    const p = points(make()), box = new THREE.Box3().setFromPoints(p);
    expect(p.length).toBeGreaterThan(900);
    expect(p.length / 3).toBeLessThan(40_000);
    expect(p.every((v) => Number.isFinite(v.x + v.y + v.z))).toBe(true);
    expect(box.min.y).toBeLessThanOrEqual(0.05);
    for (const side of [box.min.x, box.max.x, box.min.z, box.max.z]) expect(Math.abs(side)).toBeLessThanOrEqual(CELL / 2 + 2.5);
  });
  it("gives each headquarters level its own silhouette, taller and richer", () => {
    const [a, b, c] = ([1, 2, 3] as const).map((l) => points(headquarters(l))), top = (p: THREE.Vector3[]) => Math.max(...p.map((v) => v.y));
    expect(top(b)).toBeGreaterThan(top(a) * 1.3); expect(top(c)).toBeGreaterThan(top(b) * 1.1);
    expect(b.length).toBeGreaterThan(a.length * 1.3); expect(c.length).toBeGreaterThan(b.length * 1.2);
  });
  it("builds the same building every time", () => {
    expect(points(headquarters(3))).toEqual(points(headquarters(3)));
  });
});
