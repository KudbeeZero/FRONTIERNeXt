import { describe, expect, it } from "vitest";
import { biomeBonuses, type BiomeType } from "@shared/schema";
import { GROUND, nearestSite, type GroundSite } from "./groundTint";
import { latLngToVec3 } from "./globeUtils";

describe("ground round a settlement", () => {
  it("knows every terrain a plot can have, and only water is wet", () => {
    for (const biome of Object.keys(biomeBonuses) as BiomeType[]) expect(GROUND[biome]?.land, biome).toBe(biome === "water" ? 0 : 1);
  });
  it("follows the settlement under the camera", () => {
    const site = (lat: number, lng: number, biome: BiomeType): GroundSite => ({ direction: latLngToVec3(lat, lng, 1), biome });
    const sites = [site(10, 10, "plains"), site(-47, 160, "forest")];
    expect(nearestSite(sites, latLngToVec3(-51, 160, 2))!.biome).toBe("forest");
    expect(nearestSite(sites, latLngToVec3(6, 10, 2))!.biome).toBe("plains");
    expect(nearestSite([], latLngToVec3(0, 0, 2))).toBeNull();
  });
});
