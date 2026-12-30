/**
 * What the Command Headquarters says, worked out from data the game already has. Ranks, experience and training exist only
 * where officer careers are switched on (components/game/officers), so nothing here mentions them.
 */
import { COMMANDER_INFO, type Battle, type CommanderAvatar, type CommanderTier, type LeaderboardEntry, type Player } from "@shared/schema";
import { BASELINE_CONCURRENT_ATTACKS, type PersonalCommander } from "@shared/personalCommander";
import { BUILDING_INFO, BUILDING_TYPES, TERRITORY_RESOURCES, type Stock, type TerritoryView } from "@shared/territory";
import { strikeLeaderStatus } from "@/lib/personalCommander";
import { formatCountdown } from "@/components/game/commander/shared";

export interface OfficerView {
  /** Position in the player's own list: what the server expects when an officer is put in command. */
  index: number;
  id: string;
  name: string;
  tier: CommanderTier;
  tierName: string;
  attack: number;
  defense: number;
  kills: number;
  attacksAtOnce: number;
  ability: string;
  leading: boolean;
  state: "leading" | "available" | "away";
  stateLabel: string;
  /** Why this officer cannot be put in command now; null when they can, or already are. */
  blocked: string | null;
}

export function officerViews(officers: readonly CommanderAvatar[], leadingId: string | null | undefined, now: number): OfficerView[] {
  return officers.map((o, index) => {
    const info = COMMANDER_INFO[o.tier];
    const left = o.lockedUntil && o.lockedUntil > now ? o.lockedUntil - now : 0;
    const leading = o.id === leadingId;
    const state = left ? "away" : leading ? "leading" : "available";
    return {
      index, id: o.id, name: o.name, tier: o.tier, tierName: info?.name ?? o.tier,
      attack: o.attackBonus, defense: o.defenseBonus, kills: o.totalKills,
      attacksAtOnce: info?.maxConcurrentAttacks ?? 1, ability: o.specialAbility || info?.specialAbility || "",
      leading, state,
      stateLabel: left ? `Resting · ${formatCountdown(left)}` : leading ? "In command" : "Available",
      blocked: left ? `${o.name} is resting after an attack and is free again in ${formatCountdown(left)}.` : null,
    };
  });
}

export interface CommandStatus {
  tone: "good" | "warn";
  title: string;
  detail: string;
  /** Attacks of this player under way, and how many they may run at once. */
  active: number;
  limit: number;
}

export function commandStatus(input: { player: Player; personal: PersonalCommander | null | undefined; battles: readonly Battle[]; now: number }): CommandStatus {
  const { player, personal, battles, now } = input;
  const officers = player.commanders ?? [];
  const active = battles.filter((b) => b.attackerId === player.id && b.status === "pending").length;
  const lead = player.commander;
  const limit = lead ? COMMANDER_INFO[lead.tier]?.maxConcurrentAttacks ?? 1 : personal ? BASELINE_CONCURRENT_ATTACKS : 0;
  const locked = officers.length > 0 && officers.every((o) => o.lockedUntil && o.lockedUntil > now);
  const leader = strikeLeaderStatus({ officerCount: officers.length, officersLocked: locked, personalCommander: personal, now });
  const base = { active, limit };
  if (leader.state === "unknown") return { ...base, tone: "warn", title: "Reaching your commander", detail: "One moment. Your forces are as you left them." };
  if (leader.state === "needs_naming") return { ...base, tone: "warn", title: "No commander yet", detail: "Name your commander to be able to launch an attack. It is free." };
  if (player.attackCooldownUntil && player.attackCooldownUntil > now) {
    return { ...base, tone: "warn", title: "Forces regrouping", detail: `You can attack again in ${formatCountdown(player.attackCooldownUntil - now)}.` };
  }
  if (!leader.canStrike) return { ...base, tone: "warn", title: leader.state === "regrouping" ? "Commander resting" : "All officers resting", detail: leader.state === "regrouping" ? `Free to lead again in ${formatCountdown(leader.remainingMs)}.` : "Each rests for a while after leading an attack." };
  if (active >= limit) return { ...base, tone: "warn", title: "Attack under way", detail: `You can run ${limit} at a time. The next one can start when it ends.` };
  return { ...base, tone: "good", title: "Ready to lead", detail: officers.length && lead ? `${lead.name} would lead your next attack.` : `${personal?.name ?? "Your commander"} would lead your next attack.` };
}

/** The player's place among everyone who holds land; null when they are not listed. */
export function standing(entries: readonly LeaderboardEntry[], playerId: string): { place: number; of: number } | null {
  const at = entries.findIndex((e) => e.playerId === playerId);
  return at < 0 ? null : { place: at + 1, of: entries.length };
}

export function totalRates(territories: readonly TerritoryView[]): Stock {
  const sum = { iron: 0, fuel: 0, crystal: 0, food: 0, research: 0 };
  for (const t of territories) for (const r of TERRITORY_RESOURCES) sum[r] += t.rates[r];
  return sum;
}

/** "Headquarters 2, Mine 1": what stands on a plot. */
export function buildingsLine(t: TerritoryView): string {
  const built = BUILDING_TYPES.filter((b) => t.base.buildings[b]).map((b) => `${BUILDING_INFO[b].name} ${t.base.buildings[b]}`);
  return built.length ? built.join(", ") : "Nothing built yet";
}
