/**
 * The personal Commander: one free, account-bound strategic adviser per player.
 *
 * It is NOT a purchasable Commander NFT. Purchased NFT Commanders are "Officers" in player-facing text
 * (their internal ids and ASA records are unchanged). The personal Commander cannot be bought, sold,
 * transferred or lost, and it needs no wallet.
 *
 * Four things are deliberately different words and must stay different:
 *  - doctrine  : Sentinel / Phantom / Reaper / Architect / Diplomat — a play style (shared/commanderGenesis.ts);
 *  - tier      : the purchased combat grade of an Officer NFT (shared/schema.ts COMMANDER_INFO);
 *  - rarity    : reserved for Officers, not defined yet;
 *  - rank      : earned seniority, not defined yet.
 */
import type { Archetype } from "./commanderGenesisCatalog";

export const COMMANDER_NAME_MIN = 2;
export const COMMANDER_NAME_MAX = 24;

/** A free player's concurrent attack allowance. Officers raise it by tier (COMMANDER_INFO.maxConcurrentAttacks). */
export const BASELINE_CONCURRENT_ATTACKS = 1;

export interface PersonalCommander {
  id: string;
  name: string;
  createdAt: number;
  /** Null until the player renames the Commander. */
  renamedAt: number | null;
  /** The player's chosen doctrine once the Genesis ceremony has been performed. Never the DNA or its seed. */
  archetype: Archetype | null;
  /** While set and in the future, the Commander is leading a deployment and cannot lead another (Officer rule). */
  lockedUntil?: number | null;
}

export type CommanderNameResult = { ok: true; name: string } | { ok: false; error: string };

// Letters and digits in any script, plus space, apostrophe, hyphen, period and underscore.
const NAME_PATTERN = /^[\p{L}\p{N}][\p{L}\p{N} '\-._]*$/u;

/** Names are untrusted text. Normalise, then accept only a plain, printable, markup-free name. */
export function validateCommanderName(input: unknown): CommanderNameResult {
  if (typeof input !== "string") return { ok: false, error: "Choose a name for your Commander." };
  const name = input.normalize("NFKC").replace(/\s+/g, " ").trim();
  const length = [...name].length;
  if (length < COMMANDER_NAME_MIN) return { ok: false, error: `A Commander's name needs at least ${COMMANDER_NAME_MIN} characters.` };
  if (length > COMMANDER_NAME_MAX) return { ok: false, error: `A Commander's name can be at most ${COMMANDER_NAME_MAX} characters.` };
  if (!NAME_PATTERN.test(name)) return { ok: false, error: "Use letters, numbers, spaces and - ' . _ only." };
  return { ok: true, name };
}

export type CommandBlocker = "no_commander";

export interface CommandAuthority {
  /** Whether the player may launch an attack at all (resources, cooldowns and ownership are checked elsewhere). */
  canAttack: boolean;
  blocker: CommandBlocker | null;
  /** True when no Officer is owned and the personal Commander is what authorises the attack. */
  basedOnPersonalCommander: boolean;
}

/**
 * Who may attack. Before: any human needed to own a purchased Commander NFT. Now: owning an Officer OR having
 * named a personal Commander is enough. This changes eligibility only — no bonus, no extra concurrency, no cost
 * change. Officers keep their attack bonus, tier concurrency and deployment lock exactly as before.
 */
export function commandAuthority(input: { isAI: boolean; officerCount: number; hasPersonalCommander: boolean }): CommandAuthority {
  if (input.isAI) return { canAttack: true, blocker: null, basedOnPersonalCommander: false };
  if (input.officerCount > 0) return { canAttack: true, blocker: null, basedOnPersonalCommander: false };
  if (input.hasPersonalCommander) return { canAttack: true, blocker: null, basedOnPersonalCommander: true };
  return { canAttack: false, blocker: "no_commander", basedOnPersonalCommander: false };
}

/** Shown when the personal Commander is still on a deployment lock (the same 12-hour rule as an Officer). */
export function personalCommanderLockedMessage(lockedUntil: number, now: number): string {
  const mins = Math.max(1, Math.ceil((lockedUntil - now) / 60_000));
  const wait = mins >= 60 ? `${Math.floor(mins / 60)}h ${mins % 60}m` : `${mins}m`;
  return `Your Commander is still leading the last deployment. Ready again in ${wait}.`;
}

export const NO_COMMANDER_MESSAGE = "Name your Commander to launch an attack. It is free and takes a moment.";
