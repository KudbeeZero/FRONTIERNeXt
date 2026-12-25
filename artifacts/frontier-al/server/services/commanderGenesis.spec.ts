import { describe, expect, it } from "vitest";
import { createServerGeneratedCommanderDna } from "./commanderGenesis";

describe("server-only Commander Genesis seed handling", () => {
  it("generates an archetype profile without returning or accepting its private seed", () => {
    const profile = createServerGeneratedCommanderDna("Guardian");

    expect(createServerGeneratedCommanderDna).toHaveLength(1);
    expect(profile.archetype).toBe("sentinel");
    expect(profile.generatorVersion).toBe(1);
    expect(profile.dna).toHaveLength(10);
    expect(profile.dna.reduce((sum, value) => sum + value, 0)).toBe(500);
    expect(profile.dnaHash).toMatch(/^[a-f0-9]{64}$/);
    expect(Object.keys(profile).sort()).toEqual(["archetype", "dna", "dnaHash", "generatorVersion"]);
  });
});
