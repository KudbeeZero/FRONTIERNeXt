import { describe, expect, it } from "vitest";
import type { LandParcel } from "@shared/schema";
import { getPlotColor } from "./globeUtils";

const plot = (biome: LandParcel["biome"], ownerId: string | null = null) => ({ biome, ownerId }) as LandParcel;

describe("getPlotColor", () => {
  // A plot's biome comes from its latitude, not the painted planet, so colouring
  // unclaimed dots by biome showed "water" on land and "desert" in the ocean.
  it("draws every unclaimed plot the same colour, whatever its biome", () => {
    const colors = (["water", "desert", "forest", "volcanic"] as const).map((b) =>
      getPlotColor(plot(b), "me").getHexString(),
    );
    expect(new Set(colors).size).toBe(1);
  });

  it("still sets your plots apart from unclaimed ones", () => {
    const mine = getPlotColor(plot("water", "me"), "me").getHexString();
    expect(mine).not.toBe(getPlotColor(plot("water"), "me").getHexString());
  });
});
