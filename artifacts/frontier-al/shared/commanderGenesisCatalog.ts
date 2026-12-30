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

/** How far each doctrine leans from the neutral 50 on each trait, in TRAIT_ORDER. Public: only the seed is private. */
export const ARCHETYPE_BIASES: Readonly<Record<Archetype, Dna>> = {
  sentinel: [0, 12, -8, 8, -4, 0, 4, -8, 8, -12],
  phantom: [10, -5, 5, -10, 10, -5, -5, -10, 15, -5],
  reaper: [-5, 0, 15, -10, 5, -5, -5, -10, 10, 5],
  architect: [10, -5, -15, 5, 0, 15, 15, -5, -5, -15],
  diplomat: [8, 10, -10, 10, 0, -8, -5, 15, -10, -10],
};
