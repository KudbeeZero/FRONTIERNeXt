import { describe, expect, it } from "vitest";
import { factionColor } from "@/lib/battle/factionColor";
import { sideColors } from "./sideColors";

describe("colours for the two sides of a battle", () => {
  it("uses each side's faction colour", () => {
    expect(sideColors("KRONOS", "SPECTRE")).toEqual({ attacker: factionColor("KRONOS"), defender: factionColor("SPECTRE") });
  });
  it("never paints both sides alike", () => {
    for (const [a, d] of [["NEXUS-7", "NEXUS-7"], [null, null], ["SPECTRE", "SPECTRE"], ["NEXUS-7", null]]) {
      const c = sideColors(a, d);
      expect(c.attacker).not.toBe(c.defender);
    }
  });
});
