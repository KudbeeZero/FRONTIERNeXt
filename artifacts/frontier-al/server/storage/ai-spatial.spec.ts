/**
 * server/storage/ai-spatial.spec.ts
 *
 * The AI range index must return EXACTLY what the old full scan returned: same plots, same order, same duplicates.
 * Compared exhaustively against a copy of the original brute-force code over a 21,000-plot sphere, including both poles,
 * the date line and four attack ranges.
 */
import { describe, expect, it } from "vitest";
import { PlotGrid, enemyPlotsInRange, sphereDistance as gridDistance, type Plot } from "./ai-spatial";
import { sphereDistance } from "../sphereUtils";

const N = 21_000;
function world(): Plot[] {
  let s = 12345; const rand = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  return Array.from({ length: N }, (_, i) => ({
    id: `p${i}`,
    ownerId: rand() < 0.3 ? `o${Math.floor(rand() * 5)}` : null,
    lat: (Math.asin(2 * (i + 0.5) / N - 1) * 180) / Math.PI,
    lng: (((i * 137.50776405) % 360) + 360) % 360 - 180,
    biome: rand() < 0.06 ? "water" : "plains",
  }));
}
const RANGES = [0.02, 0.08, 0.11, 0.154, 0.4];
const POINTS: [number, number][] = [[89.9, 0], [-89.9, 120], [90, 0], [-90, 0], [0, 179.99], [0, -179.99], [60, 179.5], [-45, -179.9], [0, 0], [33.3, -77.7]];

describe("PlotGrid", () => {
  const plots = world();
  const grid = new PlotGrid(plots);

  it("uses the server's own distance function (bit-identical)", () => {
    for (const [a, b, c, d] of [[0, 0, 10, 10], [89.9, 0, -89.9, 120], [12.3, 179.9, -4.5, -179.9]]) expect(gridDistance(a, b, c, d)).toBe(sphereDistance(a, b, c, d));
  });

  it("near() equals the exhaustive scan: same plots in the same order (poles, date line, 5 ranges)", () => {
    let s = 99; const rand = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
    const pts = [...POINTS, ...Array.from({ length: 60 }, (): [number, number] => [rand() * 180 - 90, rand() * 360 - 180])];
    for (const [lat, lng] of pts) for (const range of RANGES) {
      const want = plots.filter((p) => sphereDistance(lat, lng, p.lat, p.lng) <= range).map((p) => p.id);
      expect(grid.near(lat, lng, range).map((p) => p.id), `${lat},${lng} r=${range}`).toEqual(want);
    }
    // About 2 s on an idle machine (it compares against a full scan of 21,000 plots, 300+ times); the 5 s
    // default made `verify:full` fail whenever other work shared the CPU. The limit allows for that.
  }, 30_000);

  it("enemyPlotsInRange() equals the original engine loop, duplicates and order included", () => {
    // the original ai-engine.ts implementation, verbatim apart from types
    const original = (aiId: string, owned: Plot[], all: Plot[], range: number, battle: Set<string>) => {
      const out: Plot[] = [];
      for (const o of owned) for (const p of all) {
        if (!p.ownerId || p.ownerId === aiId) continue;
        if (p.biome === "water") continue;
        if (battle.has(p.id)) continue;
        if (sphereDistance(o.lat, o.lng, p.lat, p.lng) <= range) out.push(p);
      }
      return out;
    };
    const mine = plots.filter((p) => p.ownerId === "o1").slice(0, 25);
    const battle = new Set(plots.filter((p) => p.ownerId && p.id.endsWith("7")).map((p) => p.id));
    for (const range of RANGES.slice(0, 4)) {
      expect(enemyPlotsInRange("o1", mine, grid, range, battle).map((p) => p.id)).toEqual(original("o1", mine, plots, range, battle).map((p) => p.id));
    }
  });
});
