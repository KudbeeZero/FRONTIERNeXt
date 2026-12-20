import { describe, expect, it } from "vitest";
import { BUILDING_TYPES } from "@shared/territory";
import { SPOTS, buildingGeometry } from "./buildingModels";

describe("building models", () => {
  it("fit inside their plot, sit on the ground and differ from each other", () => {
    const shapes = new Set<string>();
    for (const type of BUILDING_TYPES) {
      const geometry = buildingGeometry(type);
      geometry.computeBoundingBox();
      const { min, max } = geometry.boundingBox!;
      const [x, z] = SPOTS[type];
      expect(Math.max(Math.abs(x + min.x), Math.abs(x + max.x)), type).toBeLessThanOrEqual(1.05);
      expect(Math.max(Math.abs(z + min.z), Math.abs(z + max.z)), type).toBeLessThanOrEqual(1.05);
      expect(min.y, type).toBeGreaterThan(-0.1);
      expect(geometry.attributes.color.count).toBe(geometry.attributes.position.count);
      shapes.add(`${geometry.attributes.position.count}:${(max.x - min.x).toFixed(2)}:${max.y.toFixed(2)}`);
    }
    expect(shapes.size).toBe(BUILDING_TYPES.length);
  });

  it("make the headquarters the tallest", () => {
    const height = (type: (typeof BUILDING_TYPES)[number]) => {
      const g = buildingGeometry(type);
      g.computeBoundingBox();
      return g.boundingBox!.max.y;
    };
    for (const type of BUILDING_TYPES.filter((t) => t !== "headquarters")) {
      expect(height("headquarters")).toBeGreaterThan(height(type) * 1.5);
    }
  });
});
