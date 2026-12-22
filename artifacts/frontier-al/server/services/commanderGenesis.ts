import { randomBytes } from "node:crypto";
import {
  canonicalArchetype,
  generateDnaProfile,
  type Archetype,
  type CommanderDnaProfileV1,
} from "@shared/commanderGenesis";

/**
 * Create a versioned DNA profile with a fresh server-only seed.
 * The seed is ephemeral and deliberately absent from the returned profile.
 * Persistence and one-time generation are handled by the next integration unit.
 */
export function createServerGeneratedCommanderDna(archetype: string): CommanderDnaProfileV1 {
  const canonical: Archetype = canonicalArchetype(archetype);
  const privateSeed = randomBytes(32);
  try {
    return generateDnaProfile(privateSeed, canonical);
  } finally {
    privateSeed.fill(0);
  }
}
