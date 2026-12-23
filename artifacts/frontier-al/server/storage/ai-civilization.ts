/**
 * AI civilization rules — CANDIDATE (Claude), owner-approved direction 2026-12-23:
 *   "All four factions must be capable of expansion, construction, resource production and warfare.
 *    Zero-territory factions recover on a suitable never-owned territory, preferably near their historical homeland.
 *    Never confiscate player land. Never overwrite another faction's land. No unlimited free expansion.
 *    Documented recovery cooldown. Recovery events in world history. No immediate repeated elimination.
 *    Preserve distinct faction personalities."
 * Pure and deterministic (time and randomness are injected). Integration target: server/storage/ai-engine.ts.
 * Builds on aiSpatial.ts (grid) and aiExpansion.ts (expansion targets, outcome log).
 */
import { PlotGrid, sphereDistance } from "./ai-spatial";
import type { AiPlot, Behavior } from "./ai-expansion";

/** Seeded homelands (server/storage/seeder.ts AI_PLOTS, in faction order NEXUS-7, KRONOS, VANGUARD, SPECTRE). */
export const HOMELAND_PLOT_ID: Readonly<Record<string, number>> = { "NEXUS-7": 5250, KRONOS: 10500, VANGUARD: 15750, SPECTRE: 20000 };

/** Every number the owner may want to tune, in one place. */
export const POLICY = {
  recovery: {
    /** After a recovery, the same faction cannot recover again for this long. */
    cooldownMs: 30 * 60_000,
    /** After a recovery the faction's plots cannot be attacked by other AI factions for this long. */
    shieldMs: 30 * 60_000,
    /** At most this many recoveries per faction per rolling window (a faction that keeps being eliminated by players waits). */
    maxPerWindow: 3,
    windowMs: 24 * 60 * 60_000,
    /** Search outward from the homeland (radians) until a suitable plot exists. */
    searchRadii: [0.05, 0.1, 0.2, 0.4, 0.8] as readonly number[],
    /** "Suitable": real resources and room to grow. */
    minRichness: 50,
    minOpenNeighbours: 8,
    neighbourRange: 0.08,
  },
  /** Land is no longer free for the AI: each expansion costs resources (the AI pays nothing today). */
  expansionCost: { iron: 10, fuel: 5 },
  /** A faction never spends below one attack's cost on construction (a fortifying faction could never afford a strike). */
  attackReserve: { iron: 30, fuel: 20 },
  /** No faction may hold more than this share of all plots (stops one AI swallowing the world). */
  maxLandShare: 0.25,
  totalPlots: 21_000,
  /** A (plot, upgrade) the server refused is not retried for this long. */
  failedBuildBackoffMs: 6 * 60 * 60_000,
} as const;

export interface Resources { iron: number; fuel: number }
const canPay = (have: Resources, cost: Resources, keep: Resources = { iron: 0, fuel: 0 }) => have.iron - cost.iron >= keep.iron && have.fuel - cost.fuel >= keep.fuel;

/**
 * Unowned, for sale, and with no ownership history. A plot released after a raid keeps its
 * capture time and handover count, so recovery never re-founds on land someone just held.
 */
export const isNeverOwned = (p: AiPlot): boolean =>
  !p.ownerId && p.purchasePriceAlgo != null && p.biome !== "water" && p.capturedAt == null && !(p.handoverCount && p.handoverCount > 0);

export function openNeighbours(p: AiPlot, grid: PlotGrid, range: number = POLICY.recovery.neighbourRange): number {
  let n = 0;
  for (const q of grid.near(p.lat, p.lng, range) as AiPlot[]) if (q.id !== p.id && isNeverOwned(q)) n++;
  return n;
}

// ── Recovery ─────────────────────────────────────────────────────────────────────────────
export type RecoveryPlan =
  | { ok: true; plot: AiPlot; distanceToHome: number; richness: number; openNeighbours: number; radius: number; marginal: boolean }
  | { ok: false; reason: string };

export interface RecoveryInput {
  faction: string;
  ownedCount: number;
  now: number;
  /** Timestamps (ms) of this faction's earlier recoveries, from world history. */
  pastRecoveries: readonly number[];
  homeland: AiPlot | null;
  grid: PlotGrid;
}

/**
 * Where (and whether) a faction with no territory may re-found itself.
 * Never touches an owned plot: candidates are filtered to never-owned land.
 */
export function planRecovery(i: RecoveryInput): RecoveryPlan {
  const R = POLICY.recovery;
  if (i.ownedCount > 0) return { ok: false, reason: "faction still holds territory" };
  const last = i.pastRecoveries.length ? Math.max(...i.pastRecoveries) : -Infinity;
  if (i.now - last < R.cooldownMs) return { ok: false, reason: `recovery cooldown (${Math.ceil((R.cooldownMs - (i.now - last)) / 60_000)} min left)` };
  if (i.pastRecoveries.filter((t) => i.now - t < R.windowMs).length >= R.maxPerWindow) return { ok: false, reason: `recovery limit reached (${R.maxPerWindow} per 24 h)` };
  if (!i.homeland) return { ok: false, reason: "no homeland plot known for this faction" };

  const by = (a: AiPlot, b: AiPlot) => sphereDistance(i.homeland!.lat, i.homeland!.lng, a.lat, a.lng) - sphereDistance(i.homeland!.lat, i.homeland!.lng, b.lat, b.lng) || b.richness - a.richness || a.plotId - b.plotId;
  let marginal: AiPlot | null = null; let marginalRadius = 0;
  for (const radius of R.searchRadii) {
    const free = (i.grid.near(i.homeland.lat, i.homeland.lng, radius) as AiPlot[]).filter(isNeverOwned).sort(by);
    if (!free.length) continue;
    if (!marginal) { marginal = free[0]; marginalRadius = radius; }
    for (const p of free) { // nearest first: stop at the first plot with real resources and room to grow
      if (p.richness < R.minRichness) continue;
      const open = openNeighbours(p, i.grid);
      if (open >= R.minOpenNeighbours) return { ok: true, plot: p, distanceToHome: sphereDistance(i.homeland.lat, i.homeland.lng, p.lat, p.lng), richness: p.richness, openNeighbours: open, radius, marginal: false };
    }
  }
  if (marginal) return { ok: true, plot: marginal, distanceToHome: sphereDistance(i.homeland.lat, i.homeland.lng, marginal.lat, marginal.lng), richness: marginal.richness, openNeighbours: openNeighbours(marginal, i.grid), radius: marginalRadius, marginal: true };
  return { ok: false, reason: "no never-owned land within the search radius" };
}

/** The line written to world history. A fixed prefix lets the next turn read the cooldown back from the event log. */
export const RECOVERY_EVENT_PREFIX = "[RECOVERY]";
export const recoveryEventText = (faction: string, p: Extract<RecoveryPlan, { ok: true }>): string =>
  `${RECOVERY_EVENT_PREFIX} ${faction} re-established itself on never-owned plot #${p.plot.plotId} ` +
  `(${((p.distanceToHome * 180) / Math.PI).toFixed(1)}° from its homeland, richness ${p.richness}, ${p.openNeighbours} open neighbours${p.marginal ? ", marginal site" : ""})`;

// ── Protection against immediate repeated elimination ────────────────────────────────────
export interface ProtectionState {
  now: number;
  /** ownerId → plots held (all owners). */
  plotCount: ReadonlyMap<string, number>;
  /** AI ownerId → time of its latest recovery. */
  recoveredAt: ReadonlyMap<string, number>;
}
export type AttackVerdict = { ok: true } | { ok: false; reason: "LAST_PLOT" | "RECOVERY_SHIELD" };

/**
 * May an AI faction attack this plot? Only AI-owned targets are protected; player land is governed by the game's own rules,
 * and human attackers are not restricted here (owner decision pending).
 */
export function aiMayAttack(target: { ownerId: string | null; ownerType: string | null }, s: ProtectionState): AttackVerdict {
  if (!target.ownerId || target.ownerType !== "ai") return { ok: true };
  const since = s.recoveredAt.get(target.ownerId);
  if (since != null && s.now - since < POLICY.recovery.shieldMs) return { ok: false, reason: "RECOVERY_SHIELD" };
  if ((s.plotCount.get(target.ownerId) ?? 0) <= 1) return { ok: false, reason: "LAST_PLOT" };
  return { ok: true };
}

// ── Expansion and construction budgets ───────────────────────────────────────────────────
export const mayExpand = (res: Resources, ownedCount: number): { ok: boolean; reason?: string } => {
  if (ownedCount / POLICY.totalPlots >= POLICY.maxLandShare) return { ok: false, reason: `land share cap (${POLICY.maxLandShare * 100}%)` };
  if (!canPay(res, POLICY.expansionCost)) return { ok: false, reason: "cannot afford the expansion cost" };
  return { ok: true };
};

export type UpgradeType = "defense" | "yield" | "mine" | "bunker";
export const UPGRADE_COST: Readonly<Record<UpgradeType, Resources>> = { defense: { iron: 50, fuel: 25 }, yield: { iron: 75, fuel: 50 }, mine: { iron: 100, fuel: 75 }, bunker: { iron: 150, fuel: 100 } };

/** What each personality builds, in order of preference. Everyone can build; they differ in what they value. */
export const BUILD_PREFERENCE: Readonly<Record<Behavior, readonly UpgradeType[]>> = {
  defensive: ["defense", "bunker", "yield"],   // KRONOS: fortress first
  economic: ["yield", "mine", "defense"],       // SPECTRE: production first
  expansionist: ["yield", "defense"],           // NEXUS-7: pays for growth, shields the frontier
  raider: ["yield", "mine"],                    // VANGUARD: keeps lean, fights with what it mines
};
export const MAX_DEFENSE_BUILT = 5;
/** Production and bunker builds per plot (they have no server cap): spread investment instead of stacking one plot forever. */
export const MAX_BUILDS_PER_PLOT = 3;

export interface BuildChoice { parcelId: string; plotId: number; type: UpgradeType }
/** Memory of refused builds, so a maxed plot is not retried every turn. */
export class BuildLedger {
  private until = new Map<string, number>();
  private built = new Map<string, number>();
  refuse(parcelId: string, type: UpgradeType, now: number): void { this.until.set(`${parcelId}|${type}`, now + POLICY.failedBuildBackoffMs); }
  blocked(parcelId: string, type: UpgradeType, now: number): boolean { return (this.until.get(`${parcelId}|${type}`) ?? 0) > now; }
  recordBuild(parcelId: string, type: UpgradeType): void { const k = `${parcelId}|${type}`; this.built.set(k, (this.built.get(k) ?? 0) + 1); }
  saturated(parcelId: string, type: UpgradeType): boolean { return (this.built.get(`${parcelId}|${type}`) ?? 0) >= MAX_BUILDS_PER_PLOT; }
}

/** First affordable, not-recently-refused upgrade by this personality's preference. Always keeps one attack in reserve. */
export function chooseBuild(b: Behavior, owned: readonly AiPlot[], res: Resources, ledger: BuildLedger, now: number): BuildChoice | null {
  for (const type of BUILD_PREFERENCE[b]) {
    if (!canPay(res, UPGRADE_COST[type], POLICY.attackReserve)) continue;
    const pool = owned.filter((p) => !ledger.blocked(p.id, type, now) &&
      (type === "defense" ? p.defenseLevel < MAX_DEFENSE_BUILT : !ledger.saturated(p.id, type)));
    if (!pool.length) continue;
    // defence goes where it is weakest, production where land is richest
    const pick = type === "defense" ? pool.reduce((a, c) => (c.defenseLevel < a.defenseLevel ? c : a)) : pool.reduce((a, c) => (c.richness > a.richness ? c : a));
    return { parcelId: pick.id, plotId: pick.plotId, type };
  }
  return null;
}

// ── Turn plan: same capabilities for everyone, different priorities ──────────────────────
export type Step = "recover" | "attack" | "expand" | "build";
/**
 * Today (ai-engine.ts): attack, then expand only for expansionist and economic; KRONOS also fortifies inside its attack step.
 * Proposed: every personality can do all four; the order is the personality.
 */
export const TURN_PLAN: Readonly<Record<Behavior, readonly Step[]>> = {
  expansionist: ["attack", "expand", "build"],  // NEXUS-7: strike weak neighbours, otherwise grow, then invest
  raider: ["attack", "expand", "build"],        // VANGUARD: raids first (reach and targets differ), grows toward the front
  defensive: ["attack", "build", "expand"],     // KRONOS: counterattack, fortify, then grow compactly
  // SPECTRE: strikes once stockpiled (its existing resource floor gates that), otherwise invests in yield, then grows on the richest land.
  // "Build first" was tried and rejected: a faction with spare resources could always afford some upgrade and would never fight.
  economic: ["attack", "build", "expand"],
};
/**
 * "Investors" (build before expand) alternate: after a build they try to expand before building again. Without this, a rich faction
 * (SPECTRE holds ~8,000 iron) always has an affordable upgrade and never expands (measured: 816 plots, 0 expansions in 26 min).
 */
export const INVESTORS: ReadonlySet<Behavior> = new Set<Behavior>(["defensive", "economic"]);
/** "Growers" (expand before building) still invest: after this many expansions in a row they build once. */
export const GROWER_BUILD_EVERY = 4;
/**
 * What a faction did lately, kept in memory by the engine. Counted independently of attacks: an attack between a build and
 * an expansion must not reset the pattern (measured: a SPECTRE that attacks every other turn never expanded when the rule
 * was "the previous action was a build").
 */
export interface Rhythm { sinceBuild: number; sinceExpand: number }
export const advance = (r: Rhythm | undefined, step: Step): Rhythm => {
  const b = r?.sinceBuild ?? 0, e = r?.sinceExpand ?? 0;
  return step === "build" ? { sinceBuild: 0, sinceExpand: e + 1 } : step === "expand" ? { sinceBuild: b + 1, sinceExpand: 0 } : { sinceBuild: b, sinceExpand: e };
};
const GROW = TURN_PLAN.expansionist, INVEST = TURN_PLAN.defensive; // the two orders; each personality starts from its own row
export const turnPlan = (b: Behavior, ownedCount: number, r?: Rhythm): readonly Step[] =>
  ownedCount === 0 ? ["recover"]
    : INVESTORS.has(b) ? ((r?.sinceExpand ?? 0) >= 1 ? GROW : TURN_PLAN[b])
      : (r?.sinceBuild ?? 0) >= GROWER_BUILD_EVERY ? INVEST : TURN_PLAN[b];
