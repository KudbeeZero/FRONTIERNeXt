/**
 * AI faction corrections — CANDIDATE (Claude). Pure and deterministic (randomness and time are injected).
 * Integration target: server/storage/ai-engine.ts (db and mem stores both call it). Companion: aiSpatial.ts.
 *
 * Fixes, each with a test in aiExpansion.test.mts:
 *  1. Every behaviour can expand. Today only "expansionist" and "economic" call tryExpand (ai-engine.ts:289-292),
 *     so KRONOS ("defensive") and VANGUARD ("raider") stay at their starting plot forever.
 *  2. A faction with zero plots can recover: it claims a never-owned plot. No human or other faction's
 *     territory is ever taken or reset (owner rule).
 *  3. Failures are not silent: every refused or failed action returns a reason, and a throttled log line.
 *  4. Range scans use the spatial grid (aiSpatial.ts) — same results, far cheaper at 21,000 plots.
 */
import { PlotGrid, sphereDistance, type Plot as GridPlot } from "./ai-spatial";

export type Behavior = "expansionist" | "raider" | "defensive" | "economic";
export interface AiPlot extends GridPlot {
  plotId: number; purchasePriceAlgo: number | null; richness: number; defenseLevel: number;
  /** Ownership history markers; either one set means the plot has been owned before. */
  capturedAt?: number | null; handoverCount?: number | null;
}

export const EXPANSION_RANGE = 0.08; // ai-engine.ts:455 (radians)

/** Today's rule (ai-engine.ts:289-292). */
export const currentCanExpand = (b: Behavior): boolean => b === "expansionist" || b === "economic";
/** Proposed: all four factions expand; behaviour only changes WHERE (scoreTarget), not whether. */
export const canExpand = (_b: Behavior): boolean => true;

/** Unowned, purchasable, non-water plots within range of any plot the faction owns. */
export function expansionTargets(owned: AiPlot[], grid: PlotGrid, range = EXPANSION_RANGE): AiPlot[] {
  const seen = new Set<string>(); const out: AiPlot[] = [];
  for (const o of owned) for (const p of grid.near(o.lat, o.lng, range) as AiPlot[]) {
    if (p.ownerId || p.purchasePriceAlgo == null || p.biome === "water" || seen.has(p.id)) continue;
    seen.add(p.id); out.push(p);
  }
  return out;
}

/** Behaviour-flavoured preference. Higher wins. Deterministic given its inputs. */
export function scoreTarget(b: Behavior, p: AiPlot, owned: AiPlot[], nearestEnemy: { lat: number; lng: number } | null): number {
  const centre = owned.length ? { lat: owned.reduce((s, o) => s + o.lat, 0) / owned.length, lng: owned.reduce((s, o) => s + o.lng, 0) / owned.length } : { lat: p.lat, lng: p.lng };
  switch (b) {
    case "economic": return p.richness;                                                     // richest land first
    case "defensive": return -sphereDistance(centre.lat, centre.lng, p.lat, p.lng);         // stay compact, close to home
    case "raider": return nearestEnemy ? -sphereDistance(nearestEnemy.lat, nearestEnemy.lng, p.lat, p.lng) : p.richness; // push toward the frontier
    default: return 0;                                                                      // expansionist: uniform random (today's behaviour)
  }
}

/** Pick one target. `rand` is in [0,1). Ties and the expansionist case are decided by rand, so tests can fix it. */
export function chooseExpansionTarget(b: Behavior, targets: AiPlot[], owned: AiPlot[], nearestEnemy: { lat: number; lng: number } | null, rand: number): AiPlot | null {
  if (!targets.length) return null;
  if (b === "expansionist") return targets[Math.min(targets.length - 1, Math.floor(rand * targets.length))];
  const ranked = targets.map((p) => ({ p, s: scoreTarget(b, p, owned, nearestEnemy) })).sort((a, c) => c.s - a.s || a.p.plotId - c.p.plotId);
  const top = ranked.filter((r) => r.s === ranked[0].s);
  return top[Math.min(top.length - 1, Math.floor(rand * top.length))].p;
}

/** FNV-1a, 32-bit — stable across platforms. */
const hash = (s: string) => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h >>> 0; };

/**
 * A faction with no plots re-enters the world on a never-owned land plot. Deterministic per faction name,
 * so factions start in different places, and nothing owned by anyone is touched.
 * Returns null when no unowned land exists (reported by the caller, not ignored).
 */
export function pickRespawnPlot(factionName: string, plots: readonly AiPlot[]): AiPlot | null {
  let best: AiPlot | null = null; let bestKey = Infinity;
  for (const p of plots) {
    if (p.ownerId || p.biome === "water") continue;
    const key = hash(`${factionName}:${p.plotId}`);
    if (key < bestKey) { bestKey = key; best = p; }
  }
  return best;
}

// ── Failures are visible ─────────────────────────────────────────────────────────────────
export type AiAction = "expand" | "attack" | "fortify" | "mine" | "collect" | "respawn";
export interface AiOutcome { ok: boolean; action: AiAction; faction: string; reason?: string; plotId?: number }

/** Collects outcomes per turn; logs a reason at most once per (faction, action, reason) per window. */
export class AiOutcomeLog {
  private lastLogged = new Map<string, number>();
  readonly counts = new Map<string, number>();
  constructor(private readonly windowMs = 10 * 60_000, private readonly sink: (line: string) => void = console.warn) {}
  record(o: AiOutcome, now: number): void {
    const key = `${o.faction}|${o.action}|${o.ok ? "ok" : o.reason ?? "unknown"}`;
    this.counts.set(key, (this.counts.get(key) ?? 0) + 1);
    if (o.ok) return;
    const last = this.lastLogged.get(key) ?? -Infinity;
    if (now - last >= this.windowMs) { this.lastLogged.set(key, now); this.sink(`[ai] ${o.faction} ${o.action} failed: ${o.reason ?? "unknown"}${o.plotId != null ? ` (plot ${o.plotId})` : ""} (${this.counts.get(key)}× so far)`); }
  }
  summary(): Record<string, number> { return Object.fromEntries(this.counts); }
}
/** Wrap an AI action so a thrown error becomes a visible outcome instead of an empty catch. */
export async function attempt(faction: string, action: AiAction, run: () => Promise<{ plotId?: number } | void>, log: AiOutcomeLog, now: number): Promise<boolean> {
  try { const r = await run(); log.record({ ok: true, action, faction, plotId: (r as { plotId?: number } | undefined)?.plotId }, now); return true; }
  catch (e) { log.record({ ok: false, action, faction, reason: e instanceof Error ? e.message.slice(0, 120) : String(e).slice(0, 120) }, now); return false; }
}
