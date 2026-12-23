/**
 * Ownership / occupation / liberation and target protection — CANDIDATE, SIMULATION ONLY (Claude).
 *
 *  OWNERSHIP    the persistent owner of the underlying land (and its NFT). Changes only by sale or transfer. NO function in this
 *               module or in the battle engine can change it: `PlotLedger.ownerOf` is read-only and battles produce occupations.
 *  OCCUPATION   temporary strategic control after a won battle. The occupier gets a share of production and pays upkeep; it ends
 *               by time, by lapse (cannot pay) or by liberation.
 *  LIBERATION   the owner (or an ally) ends an occupation by military action (a won battle against the garrison) or strategic
 *               action (paying the ransom). Liberation and expiry both start a RECOVERY SHIELD for the owner.
 *
 * Protection: nothing in the live game stops the same attacker attacking the same weak plot again the moment the previous battle
 * resolves (plot #1211: 21 battles, always 41 vs 21, gaps of 10 min + a multiple of 2 min). `canTarget` is the proposed fix.
 */
import type { Resource } from "./ledger.ts";
import type { OffenseId } from "./actions.ts";

const MIN = 60_000, HOUR = 60 * MIN;
export const OCC = {
  durationMs: 24 * HOUR,
  /** Share of the plot's production the occupier receives while the occupation lasts (the owner keeps the rest). */
  occupierShare: 0.30,
  /** Garrison upkeep per 10 minutes, paid by the occupier. If unpaid the occupation lapses. */
  upkeepPer10Min: { fuel: 5, iron: 3 },
  /** Liberation by payment: this many hours of the occupier's upkeep, paid by the owner. */
  ransomHours: 2,
  /** After an occupation ends (by any route) the owner is protected from new occupations/sieges for this long. */
  recoveryShieldMs: 6 * HOUR,
} as const;

export interface Occupation {
  id: string; plotId: number; ownerId: string; occupierId: string; since: number; until: number; garrison: number;
  paidThrough: number; state: "occupied" | "liberated" | "expired" | "lapsed"; endedAt?: number; endedBy?: string;
}

/** Read-only view of who owns a plot. There is deliberately no setter in this module. */
export interface PlotOwnership { plotId: number; ownerId: string }

export function startOccupation(plot: PlotOwnership, occupierId: string, garrison: number, now: number, id: string): Occupation {
  if (occupierId === plot.ownerId) throw new Error("an owner cannot occupy their own plot");
  if (garrison < 1) throw new Error("an occupation needs a garrison");
  return { id, plotId: plot.plotId, ownerId: plot.ownerId, occupierId, since: now, until: now + OCC.durationMs, garrison, paidThrough: now, state: "occupied" };
}

/** Production split while occupied. The owner NEVER receives less than 70 %, and nothing is transferred to the occupier's wallet beyond its share. */
export function productionSplit(amount: number, occ: Occupation | null, now: number): { owner: number; occupier: number } {
  if (!occ || occ.state !== "occupied" || now >= occ.until) return { owner: amount, occupier: 0 };
  const occupier = Math.floor(amount * OCC.occupierShare);
  return { owner: amount - occupier, occupier };
}

/** Upkeep due since the last payment, in whole 10-minute periods. */
export function upkeepDue(occ: Occupation, now: number): { periods: number; cost: Record<"fuel" | "iron", number> } {
  const periods = occ.state === "occupied" ? Math.floor((Math.min(now, occ.until) - occ.paidThrough) / (10 * MIN)) : 0;
  return { periods, cost: { fuel: periods * OCC.upkeepPer10Min.fuel, iron: periods * OCC.upkeepPer10Min.iron } };
}
export function payUpkeep(occ: Occupation, periods: number): Occupation { return { ...occ, paidThrough: occ.paidThrough + periods * 10 * MIN }; }
export function lapse(occ: Occupation, now: number): Occupation { return { ...occ, state: "lapsed", endedAt: now, endedBy: "upkeep unpaid" }; }
export function expire(occ: Occupation, now: number): Occupation { return now >= occ.until && occ.state === "occupied" ? { ...occ, state: "expired", endedAt: occ.until, endedBy: "time" } : occ; }

export type LiberationRoute = "military" | "strategic";
/** Ends an occupation. Military: the caller proves a won battle against the garrison (battle id). Strategic: the owner pays the ransom. */
export function liberate(occ: Occupation, route: LiberationRoute, by: string, now: number, proof: { battleWon?: string; ransomPaid?: Record<"fuel" | "iron", number> }): Occupation {
  if (occ.state !== "occupied") throw new Error(`occupation is already ${occ.state}`);
  if (by !== occ.ownerId && !proof.battleWon) throw new Error("only the owner (or a winning ally battle) can liberate");
  if (route === "military" && !proof.battleWon) throw new Error("military liberation needs a won battle");
  if (route === "strategic") {
    const need = { fuel: OCC.ransomHours * 6 * OCC.upkeepPer10Min.fuel, iron: OCC.ransomHours * 6 * OCC.upkeepPer10Min.iron };
    const paid = proof.ransomPaid; if (!paid || paid.fuel < need.fuel || paid.iron < need.iron) throw new Error(`ransom needs ${need.fuel} fuel + ${need.iron} iron`);
  }
  return { ...occ, state: "liberated", endedAt: now, endedBy: `${route} by ${by}` };
}
export const recoveryShieldUntil = (occ: Occupation): number => (occ.endedAt ?? 0) + OCC.recoveryShieldMs;

/** The invariant the whole design rests on: ownership is identical before and after any occupation lifecycle. */
export function assertOwnershipUnchanged(before: PlotOwnership[], after: PlotOwnership[]): void {
  const m = new Map(before.map((p) => [p.plotId, p.ownerId]));
  for (const p of after) if (m.get(p.plotId) !== p.ownerId) throw new Error(`ownership of plot ${p.plotId} changed: ${m.get(p.plotId)} → ${p.ownerId}`);
}

// ── Target protection ────────────────────────────────────────────────────────────────────────────
export const PROTECTION = {
  /** Newly established civilization: no attacks of any kind for this long after the owner's first action. */
  newcomerMs: 72 * HOUR,
  /** An owner who has not acted for this long cannot be occupied, besieged or blockaded (raids are still budgeted below). */
  inactiveMs: 14 * 24 * HOUR,
  /** Per target plot, per rolling 24 h: at most this many resolved attacks from anybody, and at most `perAttacker` from one attacker. */
  budgetPer24h: 3, perAttackerPer24h: 2,
  /** After a lost defence the plot is shielded for 30 min × consecutive recent losses, capped. */
  shieldPerLossMs: 30 * MIN, shieldCapMs: 4 * HOUR,
} as const;

export interface RecentBattle { startTs: number; resolveTs: number; attackerId: string; outcome: "attacker_wins" | "defender_wins" | "pending" }
export interface TargetFacts {
  plotId: number; ownerId: string; ownerFirstActiveTs: number; ownerLastActiveTs: number; recent: RecentBattle[];
  occupation?: Occupation | null; /** the owner and the owner's allies: they may always liberate an occupied plot */ liberators?: string[]; recoveryShieldUntil?: number; /** an AI faction's recovery shield (ai-civilization.ts) */ factionShieldUntil?: number;
}
export type Verdict = { ok: true } | { ok: false; code: "NEWCOMER" | "INACTIVE" | "BUDGET" | "ATTACKER_BUDGET" | "RECOVERY_SHIELD" | "LOSS_SHIELD" | "OCCUPIED_BY_YOU" | "ALREADY_UNDER_ATTACK" | "FACTION_SHIELD"; reason: string; until?: number };

const HEAVY: ReadonlySet<OffenseId> = new Set<OffenseId>(["temporary_occupation", "siege", "blockade", "sabotage"]);

/** May `attackerId` start `objective` against this plot at `now`? Used for humans AND AI, identically. */
export function canTarget(attackerId: string, objective: OffenseId, t: TargetFacts, now: number): Verdict {
  if (t.recent.some((b) => b.outcome === "pending")) return { ok: false, code: "ALREADY_UNDER_ATTACK", reason: "a battle against this plot is already in progress" };
  // Liberation is never blocked by shields or budgets: the plot is occupied, so the owner (or an ally) is the one being wronged.
  if (t.occupation?.state === "occupied" && now < t.occupation.until && t.liberators?.includes(attackerId)) return { ok: true };
  if (t.factionShieldUntil && now < t.factionShieldUntil) return { ok: false, code: "FACTION_SHIELD", reason: "this faction is inside its recovery shield", until: t.factionShieldUntil };
  if (now - t.ownerFirstActiveTs < PROTECTION.newcomerMs) return { ok: false, code: "NEWCOMER", reason: "newly established civilization (72 h protection)", until: t.ownerFirstActiveTs + PROTECTION.newcomerMs };
  if (t.recoveryShieldUntil && now < t.recoveryShieldUntil && objective !== "recon") return { ok: false, code: "RECOVERY_SHIELD", reason: "the owner is recovering from an occupation", until: t.recoveryShieldUntil };
  if (HEAVY.has(objective) && now - t.ownerLastActiveTs > PROTECTION.inactiveMs) return { ok: false, code: "INACTIVE", reason: "inactive owners cannot be occupied, besieged, blockaded or sabotaged" };
  if (t.occupation?.state === "occupied" && t.occupation.occupierId === attackerId) return { ok: false, code: "OCCUPIED_BY_YOU", reason: "you already occupy this plot" };
  const day = t.recent.filter((b) => now - b.startTs < 24 * HOUR && b.outcome !== "pending");
  if (objective !== "recon") {
    if (day.length >= PROTECTION.budgetPer24h) return { ok: false, code: "BUDGET", reason: `this plot has already been attacked ${day.length} times in 24 h`, until: Math.min(...day.map((b) => b.startTs)) + 24 * HOUR };
    if (day.filter((b) => b.attackerId === attackerId).length >= PROTECTION.perAttackerPer24h) return { ok: false, code: "ATTACKER_BUDGET", reason: "you have attacked this plot twice in 24 h", until: Math.min(...day.filter((b) => b.attackerId === attackerId).map((b) => b.startTs)) + 24 * HOUR };
    const losses = consecutiveLosses(t.recent);
    const last = [...t.recent].filter((b) => b.outcome === "attacker_wins").sort((a, b) => b.resolveTs - a.resolveTs)[0];
    if (last && losses > 0) { const shield = Math.min(PROTECTION.shieldCapMs, losses * PROTECTION.shieldPerLossMs); if (now < last.resolveTs + shield) return { ok: false, code: "LOSS_SHIELD", reason: `the plot was just defeated (${losses} in a row): shielded for ${Math.round(shield / MIN)} min`, until: last.resolveTs + shield }; }
  }
  return { ok: true };
}
/** Consecutive defender defeats at the end of the recent history (within 24 h of the newest). */
export function consecutiveLosses(recent: RecentBattle[]): number {
  const done = recent.filter((b) => b.outcome !== "pending").sort((a, b) => a.resolveTs - b.resolveTs); let n = 0;
  for (let i = done.length - 1; i >= 0 && done[i].outcome === "attacker_wins"; i--) n++;
  return n;
}
