/**
 * Simulation world — CANDIDATE (Claude). Stands in for the database during tests and demos. It implements the ports the battle
 * engine needs and applies world effects IDEMPOTENTLY: every effect carries an id derived from its event, applying an id twice is
 * a no-op, so replaying events after a crash can never double-charge, double-credit or double-apply anything.
 *
 * Battles can change this world in exactly these ways and no others: ledger postings, troop counts, timed plot effects, morale,
 * occupation records. There is NO effect that changes a plot's owner.
 */
import { Ledger, type LedgerEntry } from "./ledger.ts";
import type { CommanderRef, Improvement, TimedEffectLite } from "./calc.ts";
import { type Occupation, startOccupation, liberate, expire, lapse, upkeepDue, payUpkeep, type PlotOwnership, recoveryShieldUntil, type TargetFacts, type RecentBattle } from "./occupation.ts";
import type { SplashPlot } from "./siege.ts";

export type WorldEffect =
  | { id: string; kind: "ledger"; entry: LedgerEntry }
  | { id: string; kind: "troops"; playerId: string; delta: number; why: string }
  | { id: string; kind: "plot_effect"; plotId: number; effect: TimedEffectLite }
  | { id: string; kind: "clear_effects"; plotId: number; kinds: TimedEffectLite["kind"][] }
  | { id: string; kind: "morale"; playerId: string; until: number; losses: number }
  | { id: string; kind: "occupy"; plotId: number; occupierId: string; garrison: number; occId: string; ts: number }
  | { id: string; kind: "liberate"; plotId: number; by: string; battleId: string; ts: number }
  | { id: string; kind: "cooldown"; playerId: string; actionId: string; until: number };

export interface PlotView {
  plotId: number; ownerId: string; biome: string; baseDefenceLevel: number; improvements: Improvement[]; effects: TimedEffectLite[];
  stored: { iron: number; fuel: number; crystal: number }; lat: number; lng: number;
}
export interface WorldPorts {
  commander(playerId: string): CommanderRef | null;
  plot(plotId: number): PlotView | undefined;
  /** Who defends the plot right now: the occupier while occupied, otherwise the owner. */
  controller(plotId: number, now: number): string | undefined;
  garrison(plotId: number, now: number): number;
  wallet(playerId: string): { iron: number; fuel: number; crystal: number };
  troops(playerId: string): number;
  moraleActive(playerId: string, now: number): boolean;
  consecutiveLosses(playerId: string): number;
  isAlly(a: string, b: string): boolean;
  cooldownUntil(playerId: string, actionId: string): number;
  splashCandidates(): SplashPlot[];
  targetFacts(plotId: number, now: number): TargetFacts | undefined;
  apply(effects: readonly WorldEffect[]): number;
}

export class SimWorld implements WorldPorts {
  ledger = new Ledger();
  plots = new Map<number, SimPlotState>();
  commanders = new Map<string, CommanderRef>();
  troopBook = new Map<string, number>();
  moraleUntil = new Map<string, number>();
  lossStreak = new Map<string, number>();
  allies = new Set<string>();
  cooldowns = new Map<string, number>();
  occupations = new Map<string, Occupation>();
  firstActive = new Map<string, number>();
  lastActive = new Map<string, number>();
  history: (RecentBattle & { plotId: number })[] = [];
  private applied = new Set<string>();

  addPlot(p: Omit<SimPlotState, "effects"> & { effects?: TimedEffectLite[]; stored?: { iron: number; fuel: number; crystal: number } }) {
    this.plots.set(p.plotId, { ...p, effects: p.effects ?? [] });
    for (const r of ["iron", "fuel", "crystal"] as const) if (p.stored?.[r]) this.ledger.post({ id: `seed:plot:${p.plotId}:${r}`, ts: 0, playerId: `plot:${p.plotId}`, resource: r, delta: p.stored[r], kind: "starting_grant", plotId: p.plotId, why: "starting stock" });
  }
  grant(playerId: string, w: { iron?: number; fuel?: number; crystal?: number }, troops = 0) {
    for (const r of ["iron", "fuel", "crystal"] as const) if (w[r]) this.ledger.post({ id: `seed:${playerId}:${r}`, ts: 0, playerId, resource: r, delta: w[r]!, kind: "starting_grant", why: "starting stock" });
    if (troops) this.troopBook.set(playerId, troops);
    this.firstActive.set(playerId, this.firstActive.get(playerId) ?? 0);
  }
  ally(a: string, b: string) { this.allies.add([a, b].sort().join("|")); }

  // ── ports
  commander(p: string) { return this.commanders.get(p) ?? null; }
  plot(plotId: number): PlotView | undefined { const p = this.plots.get(plotId); if (!p) return undefined; const s = this.ledger.wallet(`plot:${plotId}`); return { ...p, effects: p.effects.map((e) => ({ ...e })), improvements: p.improvements.map((i) => ({ ...i })), stored: s }; }
  private occFor(plotId: number, now: number): Occupation | undefined { return [...this.occupations.values()].find((o) => o.plotId === plotId && o.state === "occupied" && now < o.until); }
  controller(plotId: number, now: number) { return this.occFor(plotId, now)?.occupierId ?? this.plots.get(plotId)?.ownerId; }
  garrison(plotId: number, now: number) { return this.occFor(plotId, now)?.garrison ?? 0; }
  wallet(p: string) { return this.ledger.wallet(p); }
  troops(p: string) { return this.troopBook.get(p) ?? 0; }
  moraleActive(p: string, now: number) { return (this.moraleUntil.get(p) ?? 0) > now; }
  consecutiveLosses(p: string) { return this.lossStreak.get(p) ?? 0; }
  isAlly(a: string, b: string) { return this.allies.has([a, b].sort().join("|")); }
  cooldownUntil(p: string, a: string) { return this.cooldowns.get(`${p}|${a}`) ?? 0; }
  splashCandidates(): SplashPlot[] { return [...this.plots.values()].map((p) => ({ id: String(p.plotId), plotId: p.plotId, ownerId: p.ownerId, lat: p.lat, lng: p.lng })); }
  ownership(): PlotOwnership[] { return [...this.plots.values()].map((p) => ({ plotId: p.plotId, ownerId: p.ownerId })); }
  targetFacts(plotId: number, now: number): TargetFacts | undefined {
    const p = this.plots.get(plotId); if (!p) return undefined; const occ = this.occFor(plotId, now);
    const ended = [...this.occupations.values()].filter((o) => o.plotId === plotId && o.endedAt).sort((a, b) => (b.endedAt ?? 0) - (a.endedAt ?? 0))[0];
    return { plotId, ownerId: p.ownerId, ownerFirstActiveTs: this.firstActive.get(p.ownerId) ?? 0, ownerLastActiveTs: this.lastActive.get(p.ownerId) ?? now, recent: this.history.filter((h) => h.plotId === plotId), occupation: occ ?? null, liberators: [p.ownerId, ...[...this.allies].flatMap((k) => k.split("|")).filter((x) => x !== p.ownerId && this.isAlly(x, p.ownerId))], recoveryShieldUntil: ended ? recoveryShieldUntil(ended) : undefined };
  }
  recordBattle(plotId: number, b: RecentBattle) { this.history.push({ ...b, plotId }); }

  /** Apply effects; returns how many were NEW (already-applied ids are skipped). */
  apply(effects: readonly WorldEffect[]): number {
    let n = 0;
    for (const e of effects) {
      if (this.applied.has(e.id)) continue; this.applied.add(e.id); n++;
      switch (e.kind) {
        case "ledger": this.ledger.post(e.entry); break;
        case "troops": this.troopBook.set(e.playerId, (this.troopBook.get(e.playerId) ?? 0) + e.delta); if ((this.troopBook.get(e.playerId) ?? 0) < 0) throw new Error(`troops of ${e.playerId} went negative (${e.id})`); break;
        case "plot_effect": { const p = this.plots.get(e.plotId)!; const same = p.effects.findIndex((x) => x.kind === e.effect.kind && x.expiresAt > e.effect.startsAt); if (same >= 0) p.effects[same] = { ...p.effects[same], expiresAt: Math.max(p.effects[same].expiresAt, e.effect.expiresAt), magnitude: e.effect.magnitude ?? p.effects[same].magnitude }; else p.effects.push(e.effect); break; }
        case "clear_effects": { const p = this.plots.get(e.plotId)!; p.effects = p.effects.filter((x) => !e.kinds.includes(x.kind)); break; }
        case "morale": this.moraleUntil.set(e.playerId, Math.max(this.moraleUntil.get(e.playerId) ?? 0, e.until)); this.lossStreak.set(e.playerId, e.losses); break;
        case "occupy": { const p = this.plots.get(e.plotId)!; this.occupations.set(e.occId, startOccupation({ plotId: e.plotId, ownerId: p.ownerId }, e.occupierId, e.garrison, e.ts, e.occId)); break; }
        case "liberate": { const o = [...this.occupations.values()].find((x) => x.plotId === e.plotId && x.state === "occupied"); if (o) this.occupations.set(o.id, liberate(o, "military", e.by, e.ts, { battleWon: e.battleId })); break; }
        case "cooldown": this.cooldowns.set(`${e.playerId}|${e.actionId}`, Math.max(this.cooldowns.get(`${e.playerId}|${e.actionId}`) ?? 0, e.until)); break;
      }
    }
    return n;
  }

  /** Housekeeping the server does on a timer: expire/lapse occupations and charge upkeep (idempotent per period). */
  settleOccupations(now: number): WorldEffect[] {
    const out: WorldEffect[] = [];
    for (const o of [...this.occupations.values()]) {
      if (o.state !== "occupied") continue;
      const due = upkeepDue(o, now);
      if (due.periods > 0) {
        const w = this.wallet(o.occupierId);
        if (w.fuel < due.cost.fuel || w.iron < due.cost.iron) { this.occupations.set(o.id, lapse(o, now)); continue; }
        for (const r of ["fuel", "iron"] as const) out.push({ id: `upkeep:${o.id}:${o.paidThrough}:${r}`, kind: "ledger", entry: { id: `upkeep:${o.id}:${o.paidThrough}:${r}`, ts: now, playerId: o.occupierId, resource: r, delta: -due.cost[r], kind: "occupation_upkeep", plotId: o.plotId, why: `garrison upkeep, ${due.periods} × 10 min` } });
        this.occupations.set(o.id, payUpkeep(o, due.periods));
      }
      const x = expire(this.occupations.get(o.id)!, now); this.occupations.set(o.id, x);
    }
    this.apply(out); return out;
  }

  snapshot() { return JSON.stringify({ ledger: this.ledger.toJSON(), plots: [...this.plots.entries()], troops: [...this.troopBook], morale: [...this.moraleUntil], loss: [...this.lossStreak], cd: [...this.cooldowns], occ: [...this.occupations], applied: [...this.applied], hist: this.history, fa: [...this.firstActive], la: [...this.lastActive], cmd: [...this.commanders], al: [...this.allies] }); }
  static restore(json: string): SimWorld {
    const j = JSON.parse(json), w = new SimWorld();
    w.ledger = Ledger.from(j.ledger); w.plots = new Map(j.plots); w.troopBook = new Map(j.troops); w.moraleUntil = new Map(j.morale); w.lossStreak = new Map(j.loss); w.cooldowns = new Map(j.cd);
    w.occupations = new Map(j.occ); (w as any).applied = new Set(j.applied); w.history = j.hist; w.firstActive = new Map(j.fa); w.lastActive = new Map(j.la); w.commanders = new Map(j.cmd); w.allies = new Set(j.al);
    return w;
  }
}
export interface SimPlotState { plotId: number; ownerId: string; biome: string; baseDefenceLevel: number; improvements: Improvement[]; effects: TimedEffectLite[]; lat: number; lng: number }
