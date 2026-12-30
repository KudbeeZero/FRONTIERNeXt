/**
 * What one player may know about a target or a battle, and what they can do about it (contract battlefront/2).
 *
 * Pure. The rules live elsewhere: shared/battlefront (consequences) and storage (which refuses). The blockers here only
 * say in advance what storage would refuse.
 */
import {
  BATTLEFRONT_CONTRACT, defenceAfterStrike, defenderPenalty, influenceDamage, pillageOf,
  type BattleBriefing, type BattleEvent, type BattleResult, type FortifyOption, type Fortification, type Leader,
  type NextAction, type Readiness, type Side, type Stock, type Stores, type StrikeOption, type TargetBriefing,
} from "@shared/battlefront";
import {
  ATTACK_BASE_COST, COMMANDER_INFO, DEFENSE_IMPROVEMENT_INFO, MORALE_ATTACK_PENALTY, SPECIAL_ATTACK_INFO,
  type Battle, type CommanderTier, type GameEvent, type LandParcel, type Player, type SpecialAttackType,
} from "@shared/schema";
import { commandAuthority, type PersonalCommander } from "@shared/personalCommander";
import { MAX_TROOPS_PER_ATTACK } from "../engine/battle/commitment";
import { BIOME_DEFENSE_MOD } from "../engine/battle/tuning";

const FORTIFICATIONS: Fortification[] = ["turret", "shield_gen", "fortress"];
const TIERS: CommanderTier[] = ["sentinel", "phantom", "reaper"];
const later = (t: number | null | undefined, now: number) => (t && t > now ? t : null);
const storeOf = (p: LandParcel): Stock => ({ iron: p.ironStored, fuel: p.fuelStored, crystal: p.crystalStored });
const levels = (p: LandParcel) => (p.improvements ?? []).map((i) => ({ type: i.type as string, level: i.level ?? 1 }));

/** Levels of the works that defend a plot. Works not on record count as none. */
export const fortificationSum = (works: readonly { type: string; level: number }[] = []) =>
  works.reduce((sum, w) => sum + ((FORTIFICATIONS as string[]).includes(w.type) ? w.level : 0), 0);

/** One attack per Commander tier, as deployAttack counts it: the highest Officer decides, one without Officers. */
export function maxAttacks(player: Player): number {
  const top = Math.max(0, ...(player.commanders ?? []).map((c) => TIERS.indexOf(c.tier)));
  return COMMANDER_INFO[TIERS[top]].maxConcurrentAttacks;
}

export function readiness(player: Player, personal: PersonalCommander | null, activeAttacks: number, now: number): Readiness {
  const officers = player.commanders ?? [];
  const authority = commandAuthority({ isAI: false, officerCount: officers.length, hasPersonalCommander: !!personal });
  // With an Officer the free Commander does not lead: the same rule as the launch.
  const leaders: Leader[] = officers.length
    ? officers.map((c) => ({ id: c.id, kind: "officer", name: c.name, tier: c.tier, attackBonus: c.attackBonus, readyAt: later(c.lockedUntil, now) }))
    : personal ? [{ id: personal.id, kind: "personal", name: personal.name, tier: null, attackBonus: 0, readyAt: later(personal.lockedUntil, now) }] : [];
  const cooldownUntil = later(player.attackCooldownUntil, now);
  const leaderReadyAt = leaders.length && leaders.every((l) => l.readyAt) ? Math.min(...leaders.map((l) => l.readyAt!)) : null;
  const blockers: Readiness["blockers"] = [];
  if (cooldownUntil) blockers.push("attack_cooldown");
  if (!authority.canAttack) blockers.push("no_commander");
  if (leaderReadyAt) blockers.push("commander_locked");
  if (activeAttacks >= maxAttacks(player)) blockers.push("attack_limit");
  if (player.iron < ATTACK_BASE_COST.iron || player.fuel < ATTACK_BASE_COST.fuel) blockers.push("insufficient_resources");
  const timed = [cooldownUntil, leaderReadyAt].filter((t): t is number => t !== null);
  const onlyTime = blockers.every((b) => b === "attack_cooldown" || b === "commander_locked");
  return {
    leaders, activeAttacks, maxAttacks: maxAttacks(player), cooldownUntil, moraleUntil: later(player.moraleDebuffUntil, now), moralePenalty: MORALE_ATTACK_PENALTY,
    troopCost: { iron: ATTACK_BASE_COST.iron, fuel: ATTACK_BASE_COST.fuel }, maxTroops: MAX_TROOPS_PER_ATTACK,
    blockers, readyAt: onlyTime && timed.length ? Math.max(...timed) : null,
  };
}

/** The catalogue's short text promises more than the rules do on some targets, so each target gets its own. */
function strikeEffect(type: SpecialAttackType, before: number, after: number): string {
  if (type === "sabotage") return "Halves this plot's yield for 30 minutes. Does not lower its defence.";
  const main = after < before ? `Defence level ${before} → ${after}.` : "Would not lower this plot's defence: it is already at the lowest level.";
  if (type === "emp_blast") return `${main} After about 10 minutes the plot gains 2 levels.`;
  return type === "siege_barrage" ? `${main} Rival plots very close to it, up to 3, also lose 1 level.` : main;
}

function strikes(player: Player, target: LandParcel, now: number): StrikeOption[] {
  return (Object.keys(SPECIAL_ATTACK_INFO) as SpecialAttackType[]).map((type) => {
    const info = SPECIAL_ATTACK_INFO[type], used = player.specialAttacks?.find((s) => s.type === type);
    const readyAt = used ? later(used.lastUsedTs + info.cooldownMs, now) : null;
    const defenceAfter = defenceAfterStrike(type, target.defenseLevel);
    const blockers: StrikeOption["blockers"] = [];
    if (target.ownerId === player.id) blockers.push("own_territory");
    if (!player.commander) blockers.push("no_officer");
    else if (!info.requiredTier.includes(player.commander.tier)) blockers.push("officer_tier");
    if (player.ascend < info.costAscend) blockers.push("insufficient_ascend");
    if (readyAt) blockers.push("cooldown");
    return { type, name: info.name, costAscend: info.costAscend, effect: strikeEffect(type, target.defenseLevel, defenceAfter), defenceAfter, readyAt, blockers };
  });
}

/** `intel` is the plot's row in the target list the server already shares; without it a rival's stores stay unknown. */
export function targetBriefing(input: { viewer: Player; target: LandParcel; holder: Player | null; intel: Stock | null; now: number }): TargetBriefing {
  const { viewer, target, holder, intel, now } = input;
  const seen = target.ownerId === viewer.id ? storeOf(target) : intel;
  const stores: Stores = seen ? { known: true, iron: seen.iron, fuel: seen.fuel, crystal: seen.crystal } : { known: false };
  return {
    contract: BATTLEFRONT_CONTRACT, serverTime: now, parcelId: target.id, plotId: target.plotId, biome: target.biome,
    terrainDefence: BIOME_DEFENSE_MOD[target.biome] ?? 1, defenceLevel: target.defenseLevel, influence: target.influence ?? 100,
    improvements: levels(target), radar: levels(target).some((i) => i.type === "radar"),
    holder: holder && { id: holder.id, name: holder.name, isAI: !!holder.isAI }, underAttack: !!target.activeBattleId, stores,
    raid: {
      haul: seen ? { known: true, ...pillageOf(seen) } : { known: false },
      influenceDamage: influenceDamage(levels(target)), defenceAfter: Math.max(1, Math.floor(target.defenseLevel / 2)), ownerChanges: false,
    },
    strikes: strikes(viewer, target, now),
  };
}

export function fortifyOptions(player: Player, plot: LandParcel): FortifyOption[] {
  const built = levels(plot);
  return FORTIFICATIONS.map((type) => {
    const info = DEFENSE_IMPROVEMENT_INFO[type], level = built.find((i) => i.type === type)?.level ?? 0;
    const cost = level >= info.maxLevel ? null : { iron: info.cost.iron * (level + 1), fuel: info.cost.fuel * (level + 1) };
    const after = cost ? [...built.filter((i) => i.type !== type), { type, level: level + 1 }] : built;
    return { type, level, cost, affordable: !!cost && player.iron >= cost.iron && player.fuel >= cost.fuel, influenceDamageAfter: influenceDamage(after) };
  });
}

const KIND: Partial<Record<GameEvent["type"], BattleEvent["kind"]>> = {
  attack: "launched", special_attack: "strike", weapon_hit: "weapon_hit", build: "built", mine: "stores_collected", battle_resolved: "resolved",
};

/** The recorded facts of this battle that this side may see, oldest first. */
export function battleEvents(battle: Battle, side: Side, events: readonly GameEvent[]): BattleEvent[] {
  return events.flatMap((e): BattleEvent[] => {
    const own = e.battleId === battle.id, onPlot = e.parcelId === battle.targetParcelId;
    const counter = e.type === "attack" && !own && e.playerId === battle.defenderId;
    const collected = e.type === "mine" && !e.parcelId && e.playerId === battle.defenderId;
    const kind = counter ? "counterattack" : KIND[e.type];
    if (!kind || !(own || counter || collected || (onPlot && e.type !== "attack" && e.type !== "battle_resolved" && e.type !== "mine"))) return [];
    if (collected && side !== "defender") return [];
    // A weapon hit is filed under the plot's owner; it was not their doing.
    const by: Side = kind === "weapon_hit" ? "observer" : e.playerId === battle.attackerId ? "attacker" : e.playerId === battle.defenderId ? "defender" : "observer";
    return [{ at: e.timestamp, kind, by: kind === "launched" ? "attacker" : by, text: e.description }];
  }).sort((a, b) => a.at - b.at);
}

export interface BattleInput {
  battle: Battle;
  viewer: Player;
  attacker: Player;
  defender: Player | null;
  target: LandParcel;
  origin: LandParcel | null;
  /** Every plot of the viewer: collecting empties them all. */
  ownPlots: readonly LandParcel[];
  readiness: Readiness;
  events: readonly GameEvent[];
  result: BattleResult | null;
  now: number;
}

export function battleBriefing(input: BattleInput): BattleBriefing {
  const { battle, viewer, attacker, defender, target, origin, now } = input;
  const side: Side = viewer.id === battle.attackerId ? "attacker" : viewer.id === battle.defenderId ? "defender" : "observer";
  const phase = battle.status === "resolved" ? "resolved" : now >= battle.resolveTs ? "awaiting_result" : "underway";
  const originIsRival = !!origin && origin.ownerId === battle.attackerId;
  const holds = target.ownerId === viewer.id;
  // An outsider learns the strengths once the battle is decided, and never what was sent (disclosure.ts).
  const untold = side === "observer" && phase !== "resolved";
  const next: NextAction[] = [];
  if (phase === "resolved" && side !== "observer") {
    const { readyAt, blockers } = input.readiness;
    if (side === "defender" && holds) next.push({ id: "rebuild", parcelId: target.id, options: fortifyOptions(viewer, target) });
    if (side === "defender" && originIsRival) next.push({ id: "strike_back", parcelId: origin.id, plotId: origin.plotId, readyAt, blockers });
    if (side === "attacker" && target.ownerId && !holds) next.push({ id: "raid_again", parcelId: target.id, plotId: target.plotId, readyAt, blockers });
  }
  const counterBlockers = [
    ...input.readiness.blockers,
    ...(!originIsRival ? ["no_known_origin" as const] : origin.activeBattleId ? ["target_engaged" as const] : []),
  ];
  const penalty = defenderPenalty(viewer.consecutiveLosses ?? 0);
  const atStake = pillageOf(storeOf(target));
  const total = input.ownPlots.reduce<Stock>((sum, p) => ({ iron: sum.iron + p.ironStored, fuel: sum.fuel + p.fuelStored, crystal: sum.crystal + p.crystalStored }), { iron: 0, fuel: 0, crystal: 0 });
  return {
    contract: BATTLEFRONT_CONTRACT, serverTime: now, battleId: battle.id, side, phase, startTs: battle.startTs, resolveTs: battle.resolveTs,
    plot: { parcelId: target.id, plotId: target.plotId, biome: target.biome },
    origin: origin && { parcelId: origin.id, plotId: origin.plotId },
    attacker: { id: attacker.id, name: attacker.name, isAI: !!attacker.isAI, power: untold ? null : battle.attackerPower },
    defender: { id: defender?.id ?? null, name: defender?.name ?? "Garrison", isAI: !!defender?.isAI, power: untold ? null : battle.defenderPower },
    committed: side === "observer" ? null : { troops: battle.troopsCommitted, iron: battle.resourcesBurned.iron, fuel: battle.resourcesBurned.fuel, crystal: battle.crystalBurned ?? 0 },
    events: battleEvents(battle, side, input.events),
    orders: phase === "underway" && side === "defender" && holds ? {
      collect: { useful: atStake.iron + atStake.fuel + atStake.crystal > 0, atStake, total },
      influenceAtStake: influenceDamage(levels(target)),
      fortify: fortifyOptions(viewer, target),
      counter: counterBlockers.length ? null : { parcelId: origin!.id, plotId: origin!.plotId }, counterBlockers,
      ifLost: { cooldownMs: penalty.cooldownMs, moraleMs: penalty.moraleMs },
    } : null,
    result: phase === "resolved" ? input.result : null,
    next,
  };
}
