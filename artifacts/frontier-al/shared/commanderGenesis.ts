/**
 * Deterministic Commander Genesis DNA math.
 *
 * Keep the seed-taking functions on server-owned call paths. Client surfaces may
 * display a persisted DNA profile, but must never choose or receive the seed.
 */
import { createHash } from "node:crypto";

export const GENERATOR_VERSION = 1 as const;
export const GENESIS_BUDGET = 500;
export const TRAIT_MIN = 10;
export const TRAIT_MAX = 90;

export const TRAIT_ORDER = ["INT", "LDR", "AGG", "LOY", "ADP", "ENG", "LOG", "DIP", "TAC", "RES"] as const;
export const ARCHETYPES = ["sentinel", "phantom", "reaper", "architect", "diplomat"] as const;

export type Archetype = (typeof ARCHETYPES)[number];
export type Trait = (typeof TRAIT_ORDER)[number];
export type Dna = readonly [number, number, number, number, number, number, number, number, number, number];

export interface CommanderDnaProfileV1 {
  generatorVersion: typeof GENERATOR_VERSION;
  archetype: Archetype;
  dna: Dna;
  dnaHash: string;
  /** Set by persistence adapters; excluded from DNA generation and its hash. */
  createdAt?: number;
}

export interface BeginCommanderGenesisResult {
  profile: CommanderDnaProfileV1;
  /** False means an earlier request already committed and its profile was reused. */
  created: boolean;
}

export const ARCHETYPE_SPECIALIZATIONS: Readonly<Record<Archetype, string>> = {
  sentinel: "Bastion Ward",
  phantom: "Veil Recon",
  reaper: "Spearpoint",
  architect: "Worldshaper",
  diplomat: "Meridian Accord",
};

/** Legacy display name retained as an alias; it is not a sixth archetype or tier. */
export const ARCHETYPE_ALIASES: Readonly<Record<string, Archetype>> = { guardian: "sentinel" };

export const ARCHETYPE_BIASES: Readonly<Record<Archetype, Dna>> = {
  sentinel: [0, 12, -8, 8, -4, 0, 4, -8, 8, -12],
  phantom: [10, -5, 5, -10, 10, -5, -5, -10, 15, -5],
  reaper: [-5, 0, 15, -10, 5, -5, -5, -10, 10, 5],
  architect: [10, -5, -15, 5, 0, 15, 15, -5, -5, -15],
  diplomat: [8, 10, -10, 10, 0, -8, -5, 15, -10, -10],
};

function baseProfile(biases: Dna): Dna {
  return biases.map((bias) => 50 + bias) as unknown as Dna;
}

export const BASE_PROFILES: Readonly<Record<Archetype, Dna>> = {
  sentinel: baseProfile(ARCHETYPE_BIASES.sentinel),
  phantom: baseProfile(ARCHETYPE_BIASES.phantom),
  reaper: baseProfile(ARCHETYPE_BIASES.reaper),
  architect: baseProfile(ARCHETYPE_BIASES.architect),
  diplomat: baseProfile(ARCHETYPE_BIASES.diplomat),
};

const JITTER_PAIRS = [[0, 9], [1, 2], [3, 7], [4, 8], [5, 6]] as const;
const SEED_DOMAIN = Buffer.from("FRONTIER-COMMANDER-DNA/1\0", "ascii");
const MAX_TRAIT_MODIFIER_BP = 800;

export function canonicalArchetype(input: string): Archetype {
  if (typeof input !== "string") throw new Error("archetype must be a string");
  const lowered = input.trim().toLowerCase();
  const canonical = ARCHETYPE_ALIASES[lowered] ?? lowered;
  if (!(ARCHETYPES as readonly string[]).includes(canonical)) throw new Error("unknown Commander archetype");
  return canonical as Archetype;
}

function validateTrait(value: number): number {
  if (!Number.isInteger(value) || value < TRAIT_MIN || value > TRAIT_MAX) {
    throw new Error("trait values must be integers from 10 through 90");
  }
  return value;
}

export function validateDna(input: readonly number[]): Dna {
  if (!Array.isArray(input) || input.length !== TRAIT_ORDER.length) {
    throw new Error("DNA must contain exactly ten trait values");
  }
  const values = input.map(validateTrait);
  if (values.reduce((sum, value) => sum + value, 0) !== GENESIS_BUDGET) {
    throw new Error("DNA must total exactly 500 points");
  }
  return values as unknown as Dna;
}

export function baseDna(archetype: string): Dna {
  return [...BASE_PROFILES[canonicalArchetype(archetype)]] as unknown as Dna;
}

/** Deterministically derive one profile from a private, exactly 32-byte server seed. */
export function generateDna(serverSeed: Uint8Array, archetype: string): Dna {
  if (!(serverSeed instanceof Uint8Array) || serverSeed.byteLength !== 32) {
    throw new Error("server seed must be exactly 32 bytes");
  }
  const name = canonicalArchetype(archetype);
  const scores = [...baseDna(name)];
  for (const [pairIndex, [left, right]] of JITTER_PAIRS.entries()) {
    const digest = createHash("sha256")
      .update(SEED_DOMAIN)
      .update(serverSeed)
      .update(name, "ascii")
      .update(Buffer.from([pairIndex]))
      .digest();
    const amount = digest[0] % 4;
    const [donor, receiver] = (digest[1] & 1) === 0 ? [left, right] : [right, left];
    scores[donor] -= amount;
    scores[receiver] += amount;
  }
  return validateDna(scores);
}

export function dnaSha256(dna: readonly number[]): string {
  return createHash("sha256").update(Buffer.from(validateDna(dna))).digest("hex");
}

export function generateDnaProfile(serverSeed: Uint8Array, archetype: string): CommanderDnaProfileV1 {
  const canonical = canonicalArchetype(archetype);
  const dna = generateDna(serverSeed, canonical);
  return { generatorVersion: GENERATOR_VERSION, archetype: canonical, dna, dnaHash: dnaSha256(dna) };
}

/** A pure, bounded design curve. No production system consumes this helper in Unit A. */
export function modifierBasisPoints(score: number): number {
  const value = validateTrait(score);
  const distance = Math.abs(value - 50);
  if (distance === 0) return 0;
  const denominator = distance + 80;
  const magnitude = Math.floor((2400 * distance + Math.floor(denominator / 2)) / denominator);
  return value > 50 ? magnitude : -magnitude;
}

export function weightedModifierBasisPoints(dna: readonly number[], weights: Partial<Record<Trait, number>>): number {
  const values = validateDna(dna);
  const entries = Object.entries(weights) as [Trait, number][];
  if (entries.length === 0) throw new Error("weights must be a non-empty trait-to-integer mapping");
  let numerator = 0;
  let denominator = 0;
  for (const [trait, weight] of entries) {
    const index = (TRAIT_ORDER as readonly string[]).indexOf(trait);
    if (index < 0 || !Number.isInteger(weight)) throw new Error("weights must use known trait IDs and integer coefficients");
    numerator += modifierBasisPoints(values[index]) * weight;
    denominator += Math.abs(weight);
  }
  if (denominator === 0) throw new Error("at least one trait weight must be non-zero");
  const magnitude = Math.floor((Math.abs(numerator) + Math.floor(denominator / 2)) / denominator);
  const result = numerator >= 0 ? magnitude : -magnitude;
  return Math.max(-MAX_TRAIT_MODIFIER_BP, Math.min(MAX_TRAIT_MODIFIER_BP, result));
}

export function applyMonthlyEvolution(
  currentDna: readonly number[],
  changes: Partial<Record<Trait, number>>,
  monthlyPointsUsed: Partial<Record<Trait, number>> = {},
  prestigePointsUsed: Partial<Record<Trait, number>> = {},
): Dna {
  const current = validateDna(currentDna);
  const entries = Object.entries(changes) as [Trait, number][];
  if (entries.length === 0) throw new Error("changes must be a non-empty trait-to-integer mapping");
  const delta = Array<number>(TRAIT_ORDER.length).fill(0);
  for (const [trait, amount] of entries) {
    const index = (TRAIT_ORDER as readonly string[]).indexOf(trait);
    if (index < 0 || !Number.isInteger(amount)) throw new Error("changes must use known trait IDs and integer values");
    delta[index] = amount;
  }
  if (delta.reduce((sum, amount) => sum + amount, 0) !== 0) {
    throw new Error("evolution must reallocate points without changing the budget");
  }
  const updated = [...current];
  for (let index = 0; index < TRAIT_ORDER.length; index += 1) {
    const trait = TRAIT_ORDER[index];
    const monthly = monthlyPointsUsed[trait] ?? 0;
    const prestige = prestigePointsUsed[trait] ?? 0;
    if (!Number.isInteger(monthly) || monthly < 0 || monthly > 2 || monthly + Math.abs(delta[index]) > 2) {
      throw new Error("monthly evolution exceeds two moved points for a trait");
    }
    if (!Number.isInteger(prestige) || prestige < 0 || prestige > 5 || prestige + Math.abs(delta[index]) > 5) {
      throw new Error("prestige evolution exceeds five moved points for a trait");
    }
    updated[index] += delta[index];
  }
  return validateDna(updated);
}
