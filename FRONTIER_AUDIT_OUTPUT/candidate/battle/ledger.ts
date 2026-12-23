/**
 * Unified resource ledger — CANDIDATE (Claude). One append-only record of where every resource came from and where it went,
 * usable by the Command Center, the Commander Terminal and the War Room.
 *
 *  - Entries are IDEMPOTENT by id: posting the same entry twice is a no-op, so replaying battle events after a crash can never
 *    double-charge or double-credit anyone.
 *  - A balance is always the sum of its entries; `reconcile` proves opening + Σ entries == closing.
 *  - Every entry names its kind, the plot and/or battle it belongs to, and a human sentence ("why").
 */
export type Resource = "iron" | "fuel" | "crystal";
export const RESOURCES: Resource[] = ["iron", "fuel", "crystal"];

export type EntryKind =
  // sources
  | "mine" | "collect" | "building_output" | "faction_bonus" | "pillage_gain" | "battle_refund" | "evacuation_return" | "ally_transfer_in" | "starting_grant"
  // sinks
  | "battle_commit" | "tactical_cost" | "pillage_loss" | "upgrade_spend" | "evacuation_cost" | "repair_cost" | "standing_order_spend" | "ally_transfer_out" | "occupation_upkeep" | "storage_overflow" | "sabotage_loss" | "evacuation_out";

export const SOURCES: ReadonlySet<EntryKind> = new Set<EntryKind>(["mine", "collect", "building_output", "faction_bonus", "pillage_gain", "battle_refund", "evacuation_return", "ally_transfer_in", "starting_grant"]);

export interface LedgerEntry {
  id: string; ts: number; playerId: string; resource: Resource; delta: number; kind: EntryKind;
  battleId?: string; plotId?: number; why: string;
}

export class Ledger {
  private entries: LedgerEntry[] = [];
  private ids = new Set<string>();

  /** Returns true if posted, false if this id was already posted (idempotent no-op). Zero-value entries are not recorded. */
  post(e: LedgerEntry): boolean {
    if (this.ids.has(e.id)) return false;
    if (!Number.isFinite(e.delta)) throw new Error(`ledger: non-finite delta in ${e.id}`);
    if (SOURCES.has(e.kind) !== e.delta >= 0 && e.delta !== 0) throw new Error(`ledger: ${e.kind} must be a ${SOURCES.has(e.kind) ? "credit" : "debit"} (${e.id}, ${e.delta})`);
    this.ids.add(e.id);
    if (e.delta !== 0) this.entries.push(e);
    return true;
  }
  all(): readonly LedgerEntry[] { return this.entries; }
  balance(playerId: string, r: Resource): number { return this.entries.filter((e) => e.playerId === playerId && e.resource === r).reduce((s, e) => s + e.delta, 0); }
  wallet(playerId: string): Record<Resource, number> { return { iron: this.balance(playerId, "iron"), fuel: this.balance(playerId, "fuel"), crystal: this.balance(playerId, "crystal") }; }

  /** "Where did it come from, where did it go": per resource, per kind, with the entries behind each line. */
  summary(playerId: string, from = -Infinity, to = Infinity) {
    const rows = this.entries.filter((e) => e.playerId === playerId && e.ts >= from && e.ts <= to);
    const out = {} as Record<Resource, { sources: Record<string, number>; sinks: Record<string, number>; net: number }>;
    for (const r of RESOURCES) {
      const x = { sources: {} as Record<string, number>, sinks: {} as Record<string, number>, net: 0 };
      for (const e of rows.filter((e) => e.resource === r)) { const bucket = e.delta >= 0 ? x.sources : x.sinks; bucket[e.kind] = (bucket[e.kind] ?? 0) + Math.abs(e.delta); x.net += e.delta; }
      out[r] = x;
    }
    return out;
  }
  /** Opening + Σ entries must equal the closing balance. Returns the discrepancy (0 when reconciled). */
  reconcile(playerId: string, opening: Record<Resource, number>, closing: Record<Resource, number>, from: number, to: number) {
    const s = this.summary(playerId, from, to); const diff = {} as Record<Resource, number>;
    for (const r of RESOURCES) diff[r] = opening[r] + s[r].net - closing[r];
    return diff;
  }
  /** Plain-language statement for the Command Center. */
  statement(playerId: string, from = -Infinity, to = Infinity): string {
    const s = this.summary(playerId, from, to); const lines: string[] = [];
    for (const r of RESOURCES) {
      const inn = Object.entries(s[r].sources).map(([k, v]) => `${v} ${k.replace(/_/g, " ")}`).join(", ") || "nothing";
      const out = Object.entries(s[r].sinks).map(([k, v]) => `${v} ${k.replace(/_/g, " ")}`).join(", ") || "nothing";
      lines.push(`${r.toUpperCase()}: in ${inn}; out ${out}; net ${s[r].net >= 0 ? "+" : ""}${s[r].net}`);
    }
    return lines.join("\n");
  }
  /** Serialisable form (restart recovery of the ledger itself). */
  toJSON() { return this.entries; }
  static from(entries: readonly LedgerEntry[]): Ledger { const l = new Ledger(); for (const e of entries) l.post(e); return l; }
}
