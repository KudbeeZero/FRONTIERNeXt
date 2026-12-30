/**
 * What a main-plot battle costs and changes: the rules the server settles with (server/storage/db.ts and
 * mem.ts call these functions), shared so the Battlefront shows the same numbers.
 *
 * The WINNER is fixed at launch: both powers are stored then, and the roll comes from the battle's id and
 * start time. Everything here is about the damage, which is worked out when the battle ends.
 */
import type { BattleSequence } from "./battle-sequence";
import { ATTACK_COOLDOWN_PER_LOSS_MS, MORALE_DEBUFF_BASE_MS, PILLAGE_RATE } from "./schema";

export const BATTLEFRONT_CONTRACT = "battlefront/2";

export const BASE_INFLUENCE_DAMAGE = 15;
export const INFLUENCE_DAMAGE_REDUCTION_PER_LEVEL = 0.04;
export const MIN_INFLUENCE_DAMAGE = 3;

export interface Stock { iron: number; fuel: number; crystal: number }
type Improvements = readonly { type: string; level?: number }[];

const FORTIFICATIONS = ["turret", "shield_gen", "fortress"];

/** Taken from the plot's store by a winning attacker. */
export function pillageOf(stored: Stock): Stock {
  const take = (n: number) => Math.floor(n * PILLAGE_RATE);
  return { iron: take(stored.iron), fuel: take(stored.fuel), crystal: take(stored.crystal) };
}

/** Influence the plot loses to a winning attacker. */
export function influenceDamage(improvements: Improvements): number {
  const levels = improvements.filter((i) => FORTIFICATIONS.includes(i.type)).reduce((sum, i) => sum + (i.level ?? 1), 0);
  return Math.max(MIN_INFLUENCE_DAMAGE, Math.round(BASE_INFLUENCE_DAMAGE * (1 - levels * INFLUENCE_DAMAGE_REDUCTION_PER_LEVEL)));
}

/** The losing defender's morale penalty and attack cooldown, given the losses in a row before this one. */
export function defenderPenalty(previousLosses: number): { consecutiveLosses: number; moraleMs: number; cooldownMs: number } {
  const consecutiveLosses = previousLosses + 1;
  return {
    consecutiveLosses,
    moraleMs: MORALE_DEBUFF_BASE_MS * (1 + previousLosses * 0.5),
    cooldownMs: ATTACK_COOLDOWN_PER_LOSS_MS * consecutiveLosses,
  };
}

/** The target's defence level right after a special strike. Never below 1, so a level-1 plot loses nothing. */
export function defenceAfterStrike(type: string, level: number): number {
  if (type === "orbital_strike") return Math.max(1, level - Math.floor(level * 0.5));
  if (type === "emp_blast") return Math.max(1, level - 2);
  if (type === "siege_barrage") return Math.max(1, level - 1);
  return level;
}

export type DefenderChoiceId = "collect" | "fortify" | "counterattack";

export interface DefenderChoice {
  id: DefenderChoiceId;
  /** False when it would change nothing now: show it as unavailable or not at all. */
  useful: boolean;
  /** Always false: no move during a battle changes who wins it. */
  changesWinner: false;
  /** Collect: what a loss would take today; null when the stock is not known. */
  atStake?: Stock | null;
  /** Fortify: influence a loss would take today. */
  influenceAtStake?: number;
}

/** The existing moves that still matter to this defender before the battle ends. Empty for anyone else. */
export function defenderChoices(input: {
  battle: { status: string; resolveTs: number; defenderId: string | null };
  playerId: string;
  /** What the attacked plot stores now; null when the client was not told. */
  stored: Stock | null;
  improvements: Improvements;
  attackCooldownUntil: number | null | undefined;
  now: number;
}): DefenderChoice[] {
  const { battle, now } = input;
  if (battle.status !== "pending" || battle.defenderId !== input.playerId || now >= battle.resolveTs) return [];
  const atStake = input.stored && pillageOf(input.stored);
  const influenceAtStake = influenceDamage(input.improvements);
  return [
    { id: "collect", useful: !atStake || atStake.iron + atStake.fuel + atStake.crystal > 0, changesWinner: false, atStake },
    { id: "fortify", useful: influenceAtStake > MIN_INFLUENCE_DAMAGE, changesWinner: false, influenceAtStake },
    { id: "counterattack", useful: !(input.attackCooldownUntil && input.attackCooldownUntil > now), changesWinner: false },
  ];
}


// ── What the server tells a player (GET /api/battlefront/*, see server/battlefront) ─────────────────────────────
// Null or `known: false` always means "not told", never zero. A pending battle carries no hint of its result.

export type Side = "attacker" | "defender" | "observer";
/** The only phases a battle has: under way, due but not settled yet, settled. */
export type BattlePhase = "underway" | "awaiting_result" | "resolved";
export type Stores = ({ known: true } & Stock) | { known: false };
export type Fortification = "turret" | "shield_gen" | "fortress";

export interface Leader { id: string; kind: "officer" | "personal"; name: string; tier: string | null; attackBonus: number; readyAt: number | null }

export interface Readiness {
  leaders: Leader[];
  activeAttacks: number;
  maxAttacks: number;
  cooldownUntil: number | null;
  /** Attacks launched before this are weaker by `moralePenalty` (a fraction). */
  moraleUntil: number | null;
  moralePenalty: number;
  /** One troop's cost; the smallest and largest commitment. */
  troopCost: { iron: number; fuel: number };
  maxTroops: number;
  /** Why no attack at all can start now, whatever the target. Empty: ready. */
  blockers: ("attack_cooldown" | "no_commander" | "commander_locked" | "attack_limit" | "insufficient_resources")[];
  /** When the time-based blockers end; null when none does, or when time alone will not help. */
  readyAt: number | null;
}

export interface StrikeOption {
  type: string;
  name: string;
  costAscend: number;
  /** What it would really do to this target now, in words. */
  effect: string;
  /** The target's defence level right after it; equal to today's when the strike would not lower it. */
  defenceAfter: number;
  readyAt: number | null;
  /** Empty: can be used now, through POST /api/actions/special-attack. */
  blockers: ("no_officer" | "officer_tier" | "insufficient_ascend" | "cooldown" | "own_territory")[];
}

export interface TargetBriefing {
  contract: string;
  serverTime: number;
  parcelId: string;
  plotId: number;
  biome: string;
  terrainDefence: number;
  defenceLevel: number;
  influence: number;
  improvements: { type: string; level: number }[];
  radar: boolean;
  holder: { id: string; name: string; isAI: boolean } | null;
  underAttack: boolean;
  stores: Stores;
  /** If a raid succeeds on today's figures. A main plot never changes hands. */
  raid: { haul: Stores; influenceDamage: number; defenceAfter: number; ownerChanges: false };
  strikes: StrikeOption[];
}

export interface BattleEvent {
  at: number;
  kind: "launched" | "strike" | "weapon_hit" | "built" | "stores_collected" | "counterattack" | "resolved";
  by: Side;
  text: string;
}

export interface FortifyOption {
  type: Fortification;
  level: number;
  /** Null at the top level. */
  cost: { iron: number; fuel: number } | null;
  affordable: boolean;
  influenceDamageAfter: number;
}

/** The defender's moves while the battle runs. None changes who wins. */
export interface DefenderOrders {
  collect: { useful: boolean; atStake: Stock; total: Stock };
  influenceAtStake: number;
  /** POST /api/actions/build. */
  fortify: FortifyOption[];
  /** The plot the attack came from, when it can be struck now. */
  counter: { parcelId: string; plotId: number } | null;
  counterBlockers: (Readiness["blockers"][number] | "no_known_origin" | "target_engaged")[];
  ifLost: { cooldownMs: number; moraleMs: number };
}

export interface BattleResult {
  outcome: "attacker_wins" | "defender_wins";
  resolvedAt: number;
  randFactor: number;
  attackerPower: number;
  defenderPower: number;
  /** Null for whoever took no part: not told. */
  spoils: Stock | null;
  influenceDamage: number | null;
  /** The defences the battle was fought against, as they stood at launch; null for battles without that record, and for outsiders. */
  atLaunch: { defenceLevel: number; improvements: { type: string; level: number }[] } | null;
  ownerChanged: false;
  log: string[];
  /** The recorded battle as timed beats for the scene, built by the server from this record alone. */
  sequence: BattleSequence;
}

export type NextAction =
  | { id: "rebuild"; parcelId: string; options: FortifyOption[] }
  | { id: "raid_again" | "strike_back"; parcelId: string; plotId: number; readyAt: number | null; blockers: Readiness["blockers"] };

export interface BattleBriefing {
  contract: string;
  serverTime: number;
  battleId: string;
  side: Side;
  phase: BattlePhase;
  startTs: number;
  resolveTs: number;
  plot: { parcelId: string; plotId: number; biome: string };
  origin: { parcelId: string; plotId: number } | null;
  /** An outsider is told the powers only once the battle is decided. */
  attacker: { id: string; name: string; isAI: boolean; power: number | null };
  defender: { id: string | null; name: string; isAI: boolean; power: number | null };
  committed: { troops: number; iron: number; fuel: number; crystal: number } | null;
  /** Recorded facts only, oldest first. A rival's collected stores are told to their owner alone. */
  events: BattleEvent[];
  orders: DefenderOrders | null;
  result: BattleResult | null;
  next: NextAction[];
}
