import { describe, expect, it } from "vitest";
import type { LandParcel } from "./schema";
import { WORLD_FIELDS, packParcels, unpackParcels, type World } from "./stateSync";

/** A repeatable stand-in for chance. */
let seed = 11; const chance = () => (seed = (seed * 16807) % 2147483647) / 2147483647, pick = <T>(list: T[]) => list[Math.floor(chance() * list.length)];

describe("packing plots", () => {
  it("unpacks to exactly what was packed, for many mixed worlds", () => {
    for (let round = 0; round < 40; round++) {
      const plots = Array.from({ length: 60 }, (_, i) => ({
        id: `p${i}`, plotId: i, lat: i / 7, lng: -i / 3, biome: pick(["plains", "water"]), richness: 50,
        ownerId: pick([null, null, null, "a", "b"]), ironStored: pick([0, 0, 1, 1.5]), level: pick([1, "1"]), flag: pick([true, false]),
        improvements: pick([[], [], [{ type: "turret", level: 1 }], [{ type: "turret", level: 2 }]]), ...(chance() < 0.2 ? { isSubdivided: true } : {}),
      })) as unknown as LandParcel[];
      const world: World = { hash: "h", rows: plots.map((p) => WORLD_FIELDS.map((k) => p[k])) };
      if (round % 2) (plots[3] as { richness: number }).richness = 7; // differs from the world file
      const packed = packParcels(plots, world, new Map(plots.map((p, i) => [p.id, i])));
      expect(unpackParcels(world, JSON.parse(JSON.stringify(packed)))).toEqual(plots);
    }
  });
  it("puts the most common value in the template, telling 1 from \"1\"", () => {
    const plots = [1, "1", "1"].map((level, i) => ({ id: `p${i}`, plotId: i, lat: 0, lng: 0, biome: "x", richness: 1, level })) as unknown as LandParcel[];
    const packed = packParcels(plots, { hash: "h", rows: plots.map((p) => WORLD_FIELDS.map((k) => p[k])) }, new Map(plots.map((p, i) => [p.id, i])));
    expect(packed).toEqual({ template: { level: "1" }, rows: [[0, { level: 1 }]] });
  });
});
