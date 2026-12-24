import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import {
  ARCHETYPES,
  ARCHETYPE_BIASES,
  ARCHETYPE_SPECIALIZATIONS,
  BASE_PROFILES,
  GENESIS_BUDGET,
  GENERATOR_VERSION,
  TRAIT_MAX,
  TRAIT_MIN,
  TRAIT_ORDER,
  applyMonthlyEvolution,
  canonicalArchetype,
  dnaSha256,
  generateDna,
  modifierBasisPoints,
  validateDna,
} from "./commanderGenesis";

interface FixtureSet {
  generator_version: number;
  trait_order: string[];
  vectors: Array<{
    id: string;
    archetype: string;
    seed_hex: string;
    dna: number[];
    dna_sha256: string;
  }>;
}

const fixtures = JSON.parse(
  readFileSync(new URL("./commanderGenesis.v1.fixtures.json", import.meta.url), "utf8"),
) as FixtureSet;

function seed(label: string): Uint8Array {
  return createHash("sha256").update(`frontier-app-acceptance:${label}`).digest();
}

describe("Commander Genesis shared DNA engine", () => {
  it("defines the versioned five archetypes and ten traits", () => {
    expect(GENERATOR_VERSION).toBe(fixtures.generator_version);
    expect([...ARCHETYPES]).toEqual(["sentinel", "phantom", "reaper", "architect", "diplomat"]);
    expect([...TRAIT_ORDER]).toEqual(["INT", "LDR", "AGG", "LOY", "ADP", "ENG", "LOG", "DIP", "TAC", "RES"]);
    expect([GENESIS_BUDGET, TRAIT_MIN, TRAIT_MAX]).toEqual([500, 10, 90]);
    expect(ARCHETYPE_SPECIALIZATIONS).toEqual({
      sentinel: "Bastion Ward",
      phantom: "Veil Recon",
      reaper: "Spearpoint",
      architect: "Worldshaper",
      diplomat: "Meridian Accord",
    });
  });

  it("keeps all five archetype allocation biases net-zero", () => {
    for (const archetype of ARCHETYPES) {
      expect(ARCHETYPE_BIASES[archetype].reduce((sum, bias) => sum + bias, 0), archetype).toBe(0);
      expect(BASE_PROFILES[archetype].reduce((sum, trait) => sum + trait, 0), archetype).toBe(500);
      expect(BASE_PROFILES[archetype].every((trait) => trait >= 10 && trait <= 90), archetype).toBe(true);
    }
  });

  it("preserves every version 1 acceptance vector, including Guardian compatibility", () => {
    expect(fixtures.trait_order).toEqual([...TRAIT_ORDER]);
    expect(fixtures.vectors).toHaveLength(16);
    for (const vector of fixtures.vectors) {
      const actual = generateDna(Buffer.from(vector.seed_hex, "hex"), vector.archetype);
      expect([...actual], vector.id).toEqual(vector.dna);
      expect(dnaSha256(actual), vector.id).toBe(vector.dna_sha256);
    }
    expect(canonicalArchetype("  GUARDIAN ")).toBe("sentinel");
  });

  it("generates deterministic, bounded profiles across 10,000 synthetic seeds", () => {
    for (const archetype of ARCHETYPES) {
      for (let index = 0; index < 2_000; index += 1) {
        const serverSeed = seed(`${archetype}:${index}`);
        const dna = generateDna(serverSeed, archetype);
        expect(dna.reduce((sum, value) => sum + value, 0)).toBe(500);
        expect(dna.every((value, traitIndex) => value >= 10 && value <= 90
          && Math.abs(value - BASE_PROFILES[archetype][traitIndex]) <= 3)).toBe(true);
        expect(generateDna(serverSeed, archetype)).toEqual(dna);
      }
    }
  }, 30_000);

  it("preserves within-archetype variation and Guardian as a Sentinel alias", () => {
    const profiles = new Set(Array.from({ length: 500 }, (_, index) => generateDna(seed(`var:${index}`), "reaper").join(",")));
    expect(profiles.size).toBeGreaterThan(100);
    for (let index = 0; index < 50; index += 1) {
      const serverSeed = seed(`guardian:${index}`);
      expect(generateDna(serverSeed, "Guardian")).toEqual(generateDna(serverSeed, "sentinel"));
    }
  });

  it("rejects battle tiers, unknown archetypes and non-32-byte seeds", () => {
    for (const invalid of ["conqueror", "", "sentinel2", "warlord"]) {
      expect(() => generateDna(seed("invalid-archetype"), invalid)).toThrow();
    }
    expect(() => generateDna(seed("invalid-archetype"), 42 as unknown as string)).toThrow();
    expect(() => generateDna(new Uint8Array(31), "phantom")).toThrow();
    expect(() => generateDna(new Uint8Array(33), "phantom")).toThrow();
    expect(() => generateDna("00".repeat(32) as unknown as Uint8Array, "phantom")).toThrow();
  });

  it("validates exact length, budget, integer and trait bounds", () => {
    const good = [...BASE_PROFILES.sentinel];
    expect(validateDna(good)).toEqual(good);
    expect(() => validateDna(good.slice(0, 9))).toThrow();
    expect(() => validateDna([...good, 0])).toThrow();
    expect(() => validateDna(good.map((value, index) => index === 0 ? value + 1 : value))).toThrow();
    expect(() => validateDna(good.map((value, index) => index === 0 ? value + 0.5 : index === 1 ? value - 0.5 : value))).toThrow();
    const low = [...good]; low[9] = 9; low[0] += 29;
    expect(() => validateDna(low)).toThrow();
    const high = [...good]; high[0] = 91; high[2] -= 41;
    expect(() => validateDna(high)).toThrow();
  });

  it("bounds zero-sum evolution without activating it in gameplay", () => {
    const dna = [...BASE_PROFILES.architect];
    expect(applyMonthlyEvolution(dna, { INT: 2, AGG: -2 }).reduce((sum, value) => sum + value, 0)).toBe(500);
    expect(() => applyMonthlyEvolution(dna, { INT: 3, AGG: -3 })).toThrow();
    expect(() => applyMonthlyEvolution(dna, { INT: 2 })).toThrow();
    expect(() => applyMonthlyEvolution(dna, { INT: 1, AGG: -1 }, { INT: 2 })).toThrow();
    expect(() => applyMonthlyEvolution(dna, { INT: 1, AGG: -1 }, {}, { INT: 5 })).toThrow();
  });

  it("keeps the diminishing-return modifier formula bounded and inactive", () => {
    expect(modifierBasisPoints(50)).toBe(0);
    let prior = Number.NEGATIVE_INFINITY;
    let priorStep = Number.POSITIVE_INFINITY;
    for (let score = 10; score <= 90; score += 1) {
      const modifier = modifierBasisPoints(score);
      expect(modifier).toBeGreaterThanOrEqual(-800);
      expect(modifier).toBeLessThanOrEqual(800);
      expect(modifier + modifierBasisPoints(100 - score)).toBe(0);
      expect(modifier).toBeGreaterThanOrEqual(prior);
      prior = modifier;
    }
    for (let score = 60; score <= 90; score += 10) {
      const step = modifierBasisPoints(score) - modifierBasisPoints(score - 10);
      expect(step).toBeLessThan(priorStep);
      priorStep = step;
    }
    expect(modifierBasisPoints(90)).toBe(800);
  });
});
