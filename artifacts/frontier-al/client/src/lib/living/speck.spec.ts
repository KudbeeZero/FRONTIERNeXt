import { describe, expect, it } from "vitest";
import { farBuilding, SEAT } from "./settlement";
import { speck } from "./speck";
import type { BuildingType } from "@shared/territory";

describe("settlements only a few points wide", () => {
  it("keep place, height and size at a small part of the cost", () => {
    let simple = 0, tiny = 0;
    for (const type of Object.keys(SEAT) as BuildingType[]) for (const level of [1, 2, 3] as const) {
      const far = farBuilding(type, level), s = speck(far); far.computeBoundingBox(); s.computeBoundingBox(); const a = far.boundingBox!, b = s.boundingBox!;
      simple += (far.index?.count ?? far.attributes.position.count) / 3; const n = s.attributes.position.count / 3; tiny += n; expect(n).toBeLessThanOrEqual(50);
      expect(b.max.y).toBeCloseTo(a.max.y, 5); expect(b.min.x).toBeGreaterThan(a.min.x - 0.12); expect(b.max.x).toBeLessThan(a.max.x + 0.12);
      for (const k of ["position", "normal", "color", "own"]) for (const v of s.attributes[k].array) expect(Number.isFinite(v)).toBe(true);
    }
    console.log(`triangles of all forms: ${simple} -> ${tiny}`); expect(tiny).toBeLessThan(simple / 15);
  });
});
