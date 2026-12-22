import { randomBytes } from "node:crypto";
import {
  canonicalArchetype,
  generateDnaProfile,
  type Archetype,
  type CommanderDnaProfileV1,
} from "@shared/commanderGenesis";

export interface PrivateCommanderGenesisMaterial {
  /** Must be stored only in server-controlled persistence and never serialized. */
  seed: Buffer;
  profile: CommanderDnaProfileV1;
}

/** Generate deterministic DNA and its private 32-byte seed for server storage. */
export function createPrivateCommanderGenesisMaterial(archetype: string): PrivateCommanderGenesisMaterial {
  const canonical: Archetype = canonicalArchetype(archetype);
  const seed = randomBytes(32);
  try {
    return { seed, profile: generateDnaProfile(seed, canonical) };
  } catch (error) {
    seed.fill(0);
    throw error;
  }
}

/**
 * Create a versioned DNA profile with a fresh server-only seed.
 * The seed is ephemeral and deliberately absent from the returned profile.
 * Persistence call sites should use createPrivateCommanderGenesisMaterial and
 * clear its transient seed buffer after storing it in server-owned storage.
 */
export function createServerGeneratedCommanderDna(archetype: string): CommanderDnaProfileV1 {
  const material = createPrivateCommanderGenesisMaterial(archetype);
  try {
    return material.profile;
  } finally {
    material.seed.fill(0);
  }
}
