/**
 * Commander Genesis names, types and display constants that are safe in the browser.
 * The DNA math (shared/commanderGenesis.ts) needs node:crypto and stays on the server;
 * client code imports from here.
 */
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
