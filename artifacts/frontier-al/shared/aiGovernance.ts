/**
 * AI civilization governance: pure decision functions. CANDIDATE RULES, NOT WIRED INTO THE GAME.
 *
 * Nothing imports this file yet. It holds no state, touches no database and moves no funds, so it can be
 * tested exhaustively before anyone decides to switch a rule on. Switching any of it on is an economy
 * activation and needs the owner's approval, a backup and a shadow run first.
 *
 * Every rule is forward-only: a verdict can refuse a new action but never asks for land to be removed.
 *
 * LIMIT: `authorizeAttack` and `mayExpand` are checks, not commits. Two workers reading the same snapshot can both
 * be told "ok". Atomicity belongs to the caller: when wired, take the Officer lock, the in-flight slot, the debit and
 * the action id in ONE database transaction (see the research lane's atomic-launch lab). Callers also prune
 * `expandedAtH` and `recentActionIds`; this module never stores anything.
 * Numbers mirror the research lane's candidate constitutions (military R1-R9, territorial presets A-D) so the
 * two stay traceable; the Officer rule is the one addition and is off unless `flags.requireOfficer` is set.
 */

export type Faction = string;

// ── Military authority ──────────────────────────────────────────────────────

export const MILITARY_POLICY = {
  attackerCooldownMs: 60_000,
  humanCooldownMs: 30 * 60_000,
  humanLossRecoveryMs: 60 * 60_000,
  recoveryShieldMs: 30 * 60_000,
  attackCost: { iron: 30, fuel: 20 },
  maxInFlightGlobal: 12,
  /** One active attack per faction (owner directive for Unit 2A). */
  maxInFlightPerFaction: 1,
  newPlayerShieldMs: 48 * 60 * 60_000,
  /** A human not seen for this long counts as offline and is not attacked. */
  offlineAfterMs: 10 * 60_000,
  /** A human attacked by another faction inside this window is not attacked by a second faction. */
  pileOnWindowMs: 60 * 60_000,
} as const;

/** Verdict order: the first failing rule is the reported reason. */
export const RULE_ORDER = [
  "SUBPLOT_TARGET", "DUPLICATE_ACTION", "AFFILIATED_TARGET", "LAST_PLOT", "RECOVERY_SHIELD", "ATTACKER_COOLDOWN", "FACTION_IN_FLIGHT_CAP",
  "GLOBAL_IN_FLIGHT_CAP", "CANNOT_AFFORD", "OFFICER_UNAVAILABLE", "HUMAN_COOLDOWN", "LOSS_RECOVERY",
  "NEW_PLAYER_SHIELD", "OFFLINE_TARGET", "PILE_ON",
] as const;
export type AttackRule = (typeof RULE_ORDER)[number];

export interface AttackInput {
  now: number;
  /** Idempotency key of this authorization request. A retry or second worker carrying a seen id is refused. */
  actionId: string;
  attacker: {
    faction: Faction;
    lastAttackAt: number | null;
    /** Unresolved attacks this faction has launched. */
    inFlight: number;
    resources: { iron: number; fuel: number };
    /** Purchased Officers that are not on a deployment lock. */
    officersAvailable: number;
  };
  target: {
    /**
     * What is being attacked. The AI has no subplot system (owner rule, 2026-12-25): it never buys, builds on, strikes or
     * owns subplots, so a "subplot" target is refused before anything else is considered.
     */
    kind: "parcel" | "subplot";
    ownerKind: "ai" | "human";
    ownerFaction: Faction | null;
    /** The faction a human has joined (membership at the time of the attack). */
    affiliation: Faction | null;
    ownedCount: number;
    recoveredAt: number | null;
    lastAttackedAt: number | null;
    lastLostParcelAt: number | null;
    /** Account creation time (humans). */
    createdAt: number | null;
    /** Last time the human was seen online. */
    lastSeenAt: number | null;
    /** Factions that attacked this target inside the pile-on window. */
    recentAttackerFactions: readonly Faction[];
  };
  world: { aiInFlight: number; recentActionIds: readonly string[] };
  flags: {
    /** Human protection windows (cooldown, loss recovery, new-player, offline, pile-on) are an owner decision; off in today's game. */
    humanProtection: boolean;
    /** Require a purchased, available Officer for every genuine attack. */
    requireOfficer: boolean;
  };
}

export type AttackVerdict = { ok: true } | { ok: false; reason: AttackRule; allFailures: AttackRule[] };

export function authorizeAttack(s: AttackInput): AttackVerdict {
  const { now, attacker: a, target: t, world: w, flags: f } = s;
  const p = MILITARY_POLICY;
  const fails = new Set<AttackRule>();

  if (t.kind === "subplot") fails.add("SUBPLOT_TARGET");
  if (w.recentActionIds.includes(s.actionId)) fails.add("DUPLICATE_ACTION");
  const sameFaction = (t.ownerKind === "ai" && t.ownerFaction === a.faction) || (t.ownerKind === "human" && t.affiliation === a.faction);
  if (sameFaction) fails.add("AFFILIATED_TARGET");
  // Nobody is attacked down to nothing: the last plot is protected for AI and human targets alike.
  if (t.ownedCount <= 1) fails.add("LAST_PLOT");
  if (t.ownerKind === "ai") {
    if (t.recoveredAt !== null && now - t.recoveredAt < p.recoveryShieldMs) fails.add("RECOVERY_SHIELD");
  }
  if (a.lastAttackAt !== null && now - a.lastAttackAt < p.attackerCooldownMs) fails.add("ATTACKER_COOLDOWN");
  if (a.inFlight >= p.maxInFlightPerFaction) fails.add("FACTION_IN_FLIGHT_CAP");
  if (w.aiInFlight >= p.maxInFlightGlobal) fails.add("GLOBAL_IN_FLIGHT_CAP");
  if (a.resources.iron < p.attackCost.iron || a.resources.fuel < p.attackCost.fuel) fails.add("CANNOT_AFFORD");
  if (f.requireOfficer && a.officersAvailable < 1) fails.add("OFFICER_UNAVAILABLE");
  if (t.ownerKind === "human" && f.humanProtection) {
    if (t.lastAttackedAt !== null && now - t.lastAttackedAt < p.humanCooldownMs) fails.add("HUMAN_COOLDOWN");
    if (t.lastLostParcelAt !== null && now - t.lastLostParcelAt < p.humanLossRecoveryMs) fails.add("LOSS_RECOVERY");
    if (t.createdAt !== null && now - t.createdAt < p.newPlayerShieldMs) fails.add("NEW_PLAYER_SHIELD");
    if (t.lastSeenAt === null || now - t.lastSeenAt > p.offlineAfterMs) fails.add("OFFLINE_TARGET");
    if (t.recentAttackerFactions.some((x) => x !== a.faction)) fails.add("PILE_ON");
  }

  const ordered = RULE_ORDER.filter((r) => fails.has(r));
  return ordered.length ? { ok: false, reason: ordered[0], allFailures: ordered } : { ok: true };
}

// ── Officer purchasing (earned stock only: no mint, no wallet, no ASCEND) ───

export const OFFICER_RULES = { cost: { iron: 100, fuel: 50, crystal: 10 }, maxPerFaction: 3 } as const;

export function officerCommissionCost(): { iron: number; fuel: number; crystal: number } {
  return { ...OFFICER_RULES.cost };
}

export function canCommissionOfficer(
  stock: { iron: number; fuel: number; crystal: number },
  officersOwned: number,
): { ok: true } | { ok: false; reason: "OFFICER_LIMIT" | "CANNOT_AFFORD" } {
  if (officersOwned >= OFFICER_RULES.maxPerFaction) return { ok: false, reason: "OFFICER_LIMIT" };
  const c = OFFICER_RULES.cost;
  if (stock.iron < c.iron || stock.fuel < c.fuel || stock.crystal < c.crystal) return { ok: false, reason: "CANNOT_AFFORD" };
  return { ok: true };
}

// ── Territorial governance ──────────────────────────────────────────────────

export interface TerritoryPolicy {
  label: string;
  /** Fixed caps, or null when derived from `combinedShare`. */
  factionCap: number | null;
  combinedCap: number | null;
  /** Combined AI share of buyable land; each faction may hold a quarter of the combined cap. */
  combinedShare?: number;
  progressive: boolean;
  /** Stock that must remain after a purchase. */
  keep: { iron: number; fuel: number };
  minGapH: number;
  maxPerDay: number;
  /** Share of buyable land that must stay free for humans. */
  humanReserveShare: number;
}

export const TERRITORY_POLICIES: Record<"today" | "strict" | "progressive" | "humanFirst", TerritoryPolicy> = {
  today: { label: "today: per-faction cap of 25% of all 21,000 plots (5,250), flat 10 iron + 5 fuel", factionCap: 5250, combinedCap: Infinity, progressive: false, keep: { iron: 0, fuel: 0 }, minGapH: 0, maxPerDay: Infinity, humanReserveShare: 0 },
  strict: { label: "1,050 per faction, 3,150 combined, progressive cost, 6 h spacing, 4 a day", factionCap: 1050, combinedCap: 3150, progressive: true, keep: { iron: 30, fuel: 20 }, minGapH: 6, maxPerDay: 4, humanReserveShare: 0 },
  progressive: { label: "progressive cost only (today's caps)", factionCap: 5250, combinedCap: Infinity, progressive: true, keep: { iron: 30, fuel: 20 }, minGapH: 0, maxPerDay: Infinity, humanReserveShare: 0 },
  humanFirst: { label: "combined AI <= 25% of buyable land, faction <= a quarter of that, 50% free-land reserve, at most 6 a day 2 h apart (owner 2026-12-24)", factionCap: null, combinedCap: null, combinedShare: 0.25, progressive: true, keep: { iron: 30, fuel: 20 }, minGapH: 2, maxPerDay: 6, humanReserveShare: 0.5 },
};

export interface FactionLedger {
  plots: number;
  iron: number;
  fuel: number;
  /** Hour stamps (any monotonic hour clock) of this faction's expansions. */
  lastExpandH: number | null;
  expandedAtH: number[];
}

export interface WorldCounts {
  /** Non-water plots. */
  buyable: number;
  freeLand: number;
  aiPlots: number;
}

export function expansionCost(plots: number, progressive: boolean): { iron: number; fuel: number } {
  const m = progressive ? 1 + Math.floor(plots / 100) : 1;
  return { iron: 10 * m, fuel: 5 * m };
}

export function territoryCaps(policy: TerritoryPolicy, world: WorldCounts): { factionCap: number; combinedCap: number } {
  if (policy.combinedShare !== undefined) {
    const combinedCap = Math.floor(policy.combinedShare * world.buyable);
    return { factionCap: Math.floor(combinedCap / 4), combinedCap };
  }
  return { factionCap: policy.factionCap ?? Infinity, combinedCap: policy.combinedCap ?? Infinity };
}

export type ExpansionVerdict =
  | { ok: true; cost: { iron: number; fuel: number } }
  | { ok: false; reason: "NO_FREE_LAND" | "FACTION_CAP" | "COMBINED_CAP" | "HUMAN_RESERVE" | "SPACING" | "DAILY_LIMIT" | "CANNOT_AFFORD" };

/** Evaluation order is the reason order. A faction already above a cap is blocked from buying more and keeps what it has. */
export function mayExpand(f: FactionLedger, world: WorldCounts, nowH: number, policy: TerritoryPolicy): ExpansionVerdict {
  const { factionCap, combinedCap } = territoryCaps(policy, world);
  if (world.freeLand <= 0) return { ok: false, reason: "NO_FREE_LAND" };
  if (f.plots >= factionCap) return { ok: false, reason: "FACTION_CAP" };
  if (world.aiPlots >= combinedCap) return { ok: false, reason: "COMBINED_CAP" };
  if (world.freeLand - 1 < Math.ceil(policy.humanReserveShare * world.buyable)) return { ok: false, reason: "HUMAN_RESERVE" };
  if (f.lastExpandH !== null && nowH - f.lastExpandH < policy.minGapH) return { ok: false, reason: "SPACING" };
  if (f.expandedAtH.filter((h) => h <= nowH && nowH - h < 24).length >= policy.maxPerDay) return { ok: false, reason: "DAILY_LIMIT" };
  const cost = expansionCost(f.plots, policy.progressive);
  if (f.iron - cost.iron < policy.keep.iron || f.fuel - cost.fuel < policy.keep.fuel) return { ok: false, reason: "CANNOT_AFFORD" };
  return { ok: true, cost };
}
