/**
 * Authoritative battle state machine — CANDIDATE (Claude). Event-sourced, server-controlled, restart-safe.
 *
 *   PLANNING → MOBILIZING → IN_TRANSIT → [DETECTED] → ENGAGEMENT → TACTICAL_RESPONSE → RESOLVING → COMPLETED
 *   PLANNING|MOBILIZING → CANCELLED        IN_TRANSIT|DETECTED|ENGAGEMENT → WITHDRAWN
 *
 *  - STATE IS A FOLD of an append-only, hash-chained event log (`fold`). Nothing else is persisted; recovery = fold + re-apply.
 *  - THE SERVER OWNS TIME. Every transition is an event stamped with its scheduled deadline, produced by `tick(now)`. A command
 *    that arrives after a deadline is judged against the phase the deadline created. After a restart `tick` replays the missed
 *    transitions with their original timestamps, so a crashed run and an uninterrupted run write IDENTICAL logs.
 *  - COMMANDS ARE IDEMPOTENT. The same idempotency key + same payload returns the first result; the same key with a different
 *    payload is a CONFLICT. One decision per action per side. `expectedSeq` gives optimistic concurrency.
 *  - OUTCOMES ARE REPRODUCIBLE. RESOLVING reads only the facts snapshotted into the log, the decisions in the log and the seed
 *    derived from the battle id. The browser never decides anything: it renders events.
 *  - WORLD EFFECTS ride on events with unique ids and are applied idempotently (world.ts), so replay never double-charges.
 *  - A battle can never change a plot's owner. It can produce pillage, timed effects, morale and an OCCUPATION.
 */
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import * as K from "./calc.ts";
import { ACTIONS, OFFENSE_IDS, costOf, interpret, type ActionId, type Decision, type OffenseId, type Params, type Phase, type Side } from "./actions.ts";
import { canTarget, consecutiveLosses, type RecentBattle } from "./occupation.ts";
import { siegeSplash } from "./siege.ts";
import type { WorldEffect, WorldPorts } from "./world.ts";
import type { EntryKind, Resource } from "./ledger.ts";

// ── Timeline (a full battle from COMMIT to RESOLVED = 10 minutes, the same as today's BATTLE_DURATION_MS) ──
export interface Timeline { planningMs: number; mobilizeMs: number; transitMs: number; engagementMs: number; responseMs: number; resolveMs: number }
export const DEFAULT_TIMELINE: Timeline = { planningMs: 300_000, mobilizeMs: 60_000, transitMs: 300_000, engagementMs: 60_000, responseMs: 150_000, resolveMs: 30_000 };
export const TERMINAL: ReadonlySet<Phase> = new Set<Phase>(["COMPLETED", "WITHDRAWN", "CANCELLED"]);

export type EventType = "PLANNED" | "COMMITTED" | "TRANSIT_STARTED" | "DETECTION_ROLLED" | "ENGAGEMENT_STARTED" | "RESPONSE_OPENED" | "TACTICAL_ACTION" | "SIDE_LOCKED"
  | "RESOLUTION_STARTED" | "RESOLVED" | "OBLIGATION_DUE" | "WITHDRAWN" | "CANCELLED";
export interface BattleEvent { id: string; battleId: string; seq: number; ts: number; type: EventType; actor: string; data: any; effects: WorldEffect[]; key?: string; keyHash?: string; prev: string; hash: string }

export interface BattleState {
  id: string; rulesId: K.RulesId; seed: number; createdTs: number; phase: Phase; deadlineTs: number | null; timeline: Timeline;
  attacker: { playerId: string; commander: K.CommanderRef | null; commit: K.Commit; objective: OffenseId; sourcePlotId: number | null };
  defender: { playerId: string; ownerId: string; commander: K.CommanderRef | null; plotId: number; subplotId: number | null };
  transitStartTs?: number; arrivalTs?: number; detection: { rolled: boolean; detected: boolean };
  decisions: Decision[]; locks: Record<Side, boolean>; facts?: any; result?: any; obligations: { id: string; dueTs: number; effects: WorldEffect[] }[];
  costs?: Record<Resource, number>; keys: Record<string, string>; seq: number; lastHash: string; endedBy?: string;
}

// ── Store ──────────────────────────────────────────────────────────────────────────────────────────
export class StoreConflict extends Error {}
export interface EventStore { append(e: BattleEvent): void; forBattle(id: string): BattleEvent[]; battleIds(): string[]; all(): BattleEvent[] }
export class MemoryStore implements EventStore {
  protected byBattle = new Map<string, BattleEvent[]>();
  append(e: BattleEvent) { const l = this.byBattle.get(e.battleId) ?? []; if (e.seq !== l.length + 1) throw new StoreConflict(`seq ${e.seq} but log has ${l.length}`); l.push(e); this.byBattle.set(e.battleId, l); }
  forBattle(id: string) { return [...(this.byBattle.get(id) ?? [])]; }
  battleIds() { return [...this.byBattle.keys()]; }
  all() { return [...this.byBattle.values()].flat(); }
}
/** Durable store: one JSON line per event, fsync-free for the candidate (the real server writes to Postgres in the same transaction as the world effects). */
export class JsonlStore extends MemoryStore {
  constructor(private path: string) { super(); if (existsSync(path)) for (const line of readFileSync(path, "utf8").split("\n")) if (line.trim()) { const e = JSON.parse(line) as BattleEvent; const l = this.byBattle.get(e.battleId) ?? []; l.push(e); this.byBattle.set(e.battleId, l); } }
  append(e: BattleEvent) { super.append(e); appendFileSync(this.path, JSON.stringify(e) + "\n"); }
  static reset(path: string) { writeFileSync(path, ""); }
}

// ── Hash chain ────────────────────────────────────────────────────────────────────────────────────
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const hashEvent = (e: Omit<BattleEvent, "hash">) => sha(`${e.prev}|${e.battleId}|${e.seq}|${e.ts}|${e.type}|${e.actor}|${JSON.stringify(e.data)}|${JSON.stringify(e.effects)}`);
export function verifyChain(events: readonly BattleEvent[]): string | null {
  let prev = "GENESIS";
  for (const [i, e] of events.entries()) { if (e.seq !== i + 1) return `seq gap at ${i + 1}`; if (e.prev !== prev) return `broken link at seq ${e.seq}`; if (hashEvent(e) !== e.hash) return `tampered event at seq ${e.seq}`; prev = e.hash; }
  return null;
}

// ── Reducer ───────────────────────────────────────────────────────────────────────────────────────
export function fold(events: readonly BattleEvent[]): BattleState | null {
  let s: BattleState | null = null;
  for (const e of events) s = step(s, e);
  return s;
}
function step(s: BattleState | null, e: BattleEvent): BattleState {
  if (e.type === "PLANNED") {
    const d = e.data;
    return { id: e.battleId, rulesId: d.rulesId, seed: d.seed, createdTs: e.ts, phase: "PLANNING", deadlineTs: e.ts + d.timeline.planningMs, timeline: d.timeline,
      attacker: { playerId: d.attackerId, commander: d.attackerCommander, commit: d.commit, objective: d.objective, sourcePlotId: d.sourcePlotId ?? null },
      defender: { playerId: d.defenderId, ownerId: d.ownerId, commander: null, plotId: d.plotId, subplotId: d.subplotId ?? null },
      detection: { rolled: false, detected: false }, decisions: [], locks: { attacker: false, defender: false }, obligations: [], keys: e.key ? { [e.key]: e.keyHash! } : {}, seq: e.seq, lastHash: e.hash };
  }
  const n: BattleState = { ...s!, decisions: [...s!.decisions], locks: { ...s!.locks }, keys: { ...s!.keys }, detection: { ...s!.detection }, obligations: [...s!.obligations], seq: e.seq, lastHash: e.hash };
  if (e.key) n.keys[e.key] = e.keyHash!;
  const T = n.timeline;
  switch (e.type) {
    case "COMMITTED": n.phase = "MOBILIZING"; n.deadlineTs = e.ts + T.mobilizeMs; n.costs = e.data.costs; n.decisions.push({ side: "attacker", actionId: n.attacker.objective, params: {}, by: n.attacker.playerId, seq: e.seq }); break;
    case "TRANSIT_STARTED": n.phase = "IN_TRANSIT"; n.transitStartTs = e.ts; n.arrivalTs = e.ts + T.transitMs; n.deadlineTs = e.ts + Math.floor(T.transitMs / 2); break;
    case "DETECTION_ROLLED": n.detection = { rolled: true, detected: e.data.detected }; if (e.data.detected) n.phase = "DETECTED"; n.deadlineTs = n.arrivalTs!; break;
    case "ENGAGEMENT_STARTED": n.phase = "ENGAGEMENT"; n.defender.commander = e.data.defenderCommander; n.deadlineTs = e.ts + T.engagementMs; break;
    case "RESPONSE_OPENED": n.phase = "TACTICAL_RESPONSE"; n.deadlineTs = e.ts + T.responseMs; break;
    case "TACTICAL_ACTION": n.decisions.push({ side: e.data.side, actionId: e.data.actionId, params: e.data.params, by: e.actor, seq: e.seq }); break;
    case "SIDE_LOCKED": n.locks[e.data.side as Side] = true; if (n.locks.attacker && n.locks.defender && n.phase === "TACTICAL_RESPONSE") n.deadlineTs = e.ts; break;
    case "RESOLUTION_STARTED": n.phase = "RESOLVING"; n.facts = e.data.facts; n.deadlineTs = e.ts + T.resolveMs; break;
    case "RESOLVED": n.phase = "COMPLETED"; n.result = e.data; n.obligations = e.data.obligations ?? []; n.deadlineTs = n.obligations.length ? Math.min(...n.obligations.map((o) => o.dueTs)) : null; break;
    case "OBLIGATION_DUE": n.obligations = n.obligations.filter((o) => o.id !== e.data.obligationId); n.deadlineTs = n.obligations.length ? Math.min(...n.obligations.map((o) => o.dueTs)) : null; break;
    case "WITHDRAWN": n.phase = "WITHDRAWN"; n.deadlineTs = null; n.endedBy = e.actor; break;
    case "CANCELLED": n.phase = "CANCELLED"; n.deadlineTs = null; n.endedBy = e.data.reason; break;
  }
  return n;
}

// ── Commands ──────────────────────────────────────────────────────────────────────────────────────
export type Command =
  | { kind: "PLAN"; actor: string; idempotencyKey: string; plotId: number; subplotId?: number | null; objective: OffenseId; commit: K.Commit; sourcePlotId?: number }
  | { kind: "COMMIT" | "CANCEL" | "WITHDRAW" | "LOCK"; actor: string; battleId: string; idempotencyKey: string; expectedSeq?: number }
  | { kind: "TACTICAL"; actor: string; battleId: string; idempotencyKey: string; actionId: ActionId; params?: Params; expectedSeq?: number; /** set only by the standing-orders runner: marks the spend and the event as executed on the player's behalf */ via?: string };
export type ErrorCode = "NOT_FOUND" | "FORBIDDEN" | "PHASE" | "DUPLICATE_ACTION" | "COOLDOWN" | "INSUFFICIENT" | "INVALID" | "PROTECTED" | "CONFLICT" | "TERMINAL" | "LOCKED";
export type Result = { ok: true; battleId: string; seq: number; duplicate: boolean; events: BattleEvent[] } | { ok: false; code: ErrorCode; message: string };
const fail = (code: ErrorCode, message: string): Result => ({ ok: false, code, message });

/** THE calculation (pure). The engine, every forecast and the replay verifier all call this one function. */
export function battleCalc(s: Pick<BattleState, "rulesId" | "detection">, attacker: K.AttackerFacts, defender: K.DefenderFacts, garrison: number, decisions: readonly Decision[], ts: number) {
  const interp = interpret(decisions, K.K.biome[defender.plot.biome] ?? 1, s.detection.detected);
  const def: K.DefenderFacts = interp.flags.clearEffects ? { ...defender, plot: { ...defender.plot, effects: defender.plot.effects.filter((e) => e.kind !== "emp" && e.kind !== "sabotage") } } : defender;
  const mods = [...interp.mods];
  if (garrison > 0) mods.push({ id: "defence:garrison", label: `Occupation garrison ${garrison} troops ×10`, side: "defence", op: "add", value: garrison * 10 });
  const rules = K.RULESETS[s.rulesId];
  return { interp, calc: K.computeBattle(attacker, def, ts, rules, rules.tacticalModifiers ? mods : []) };
}

export class BattleEngine {
  private states = new Map<string, BattleState>();
  constructor(readonly store: EventStore, readonly world: WorldPorts, readonly rules: K.BattleRules = K.AUTHORITATIVE_V2) { this.reload(); }

  // ── recovery ──────────────────────────────────────────────────────────────────────────────────
  private reload() { this.states.clear(); for (const id of this.store.battleIds()) { const ev = this.store.forBattle(id); const bad = verifyChain(ev); if (bad) throw new Error(`battle ${id}: ${bad}`); this.states.set(id, fold(ev)!); } }
  /** After a restart: verify every chain, rebuild state, re-apply every event's effects (idempotent), then run the transitions that fell due while down. */
  recover(now: number): { battles: number; reapplied: number; replayedTransitions: number } {
    this.reload(); let reapplied = 0;
    for (const e of this.store.all().sort((a, b) => a.ts - b.ts || a.seq - b.seq)) reapplied += this.world.apply(e.effects);
    const before = this.store.all().length; this.tick(now);
    return { battles: this.states.size, reapplied, replayedTransitions: this.store.all().length - before };
  }
  state(id: string): BattleState | undefined { return this.states.get(id); }
  events(id: string): BattleEvent[] { return this.store.forBattle(id); }

  // ── low-level append ──────────────────────────────────────────────────────────────────────────
  private emit(id: string, type: EventType, ts: number, actor: string, data: any, effects: WorldEffect[] = [], key?: string, keyHash?: string): BattleEvent {
    const s = this.states.get(id); const seq = (s?.seq ?? 0) + 1; const prev = s?.lastHash ?? "GENESIS";
    const fx = effects.map((f, i) => ({ ...f, id: `${id}:${seq}:${i}:${f.id}` })) as WorldEffect[];
    const fixed = fx.map((f) => (f.kind === "ledger" ? { ...f, entry: { ...f.entry, id: f.id } } : f)) as WorldEffect[];
    const base = { id: `${id}:${seq}`, battleId: id, seq, ts, type, actor, data, effects: fixed, key, keyHash, prev };
    const ev: BattleEvent = { ...base, hash: hashEvent(base) };
    this.store.append(ev);                       // durable first …
    this.states.set(id, step(s ?? null, ev));    // … then state …
    this.world.apply(ev.effects);                // … then the world (idempotent: recover() re-applies if we died here)
    return ev;
  }

  // ── time ──────────────────────────────────────────────────────────────────────────────────────
  /** Run every transition whose deadline is ≤ now, earliest first, stamping each with its scheduled time. Idempotent. */
  tick(now: number): BattleEvent[] {
    const out: BattleEvent[] = [];
    for (;;) {
      const due = [...this.states.values()].filter((s) => s.deadlineTs !== null && s.deadlineTs <= now).sort((a, b) => a.deadlineTs! - b.deadlineTs! || (a.id < b.id ? -1 : 1))[0];
      if (!due) return out;
      out.push(this.advance(due));
    }
  }
  private advance(s: BattleState): BattleEvent {
    const ts = s.deadlineTs!, id = s.id;
    switch (s.phase) {
      case "PLANNING": return this.emit(id, "CANCELLED", ts, "server", { reason: "planning_expired" });
      case "MOBILIZING": return this.emit(id, "TRANSIT_STARTED", ts, "server", {});
      case "IN_TRANSIT": case "DETECTED":
        if (!s.detection.rolled) {
          const plot = this.world.plot(s.defender.plotId), radar = !!plot?.improvements.some((i) => i.type === "radar" && i.level > 0);
          const recon = s.decisions.some((d) => d.actionId === "recon"), chance = radar ? 0.75 : 0.15, roll = K.mulberry32(K.hashSeed(s.seed, "detect"))();
          const forced = recon && radar; return this.emit(id, "DETECTION_ROLLED", ts, "server", { radar, chance, roll, forced, detected: forced || roll < chance });
        }
        return this.emit(id, "ENGAGEMENT_STARTED", ts, "server", { defenderCommander: this.world.commander(s.defender.playerId) });
      case "ENGAGEMENT": return this.emit(id, "RESPONSE_OPENED", ts, "server", { windowMs: s.timeline.responseMs });
      case "TACTICAL_RESPONSE": return this.emit(id, "RESOLUTION_STARTED", ts, "server", { facts: this.snapshotFacts(s, ts) });
      case "RESOLVING": return this.resolve(s);
      case "COMPLETED": { const o = [...s.obligations].sort((a, b) => a.dueTs - b.dueTs)[0]; return this.emit(id, "OBLIGATION_DUE", o.dueTs, "server", { obligationId: o.id }, o.effects.map((f) => (f.kind === "ledger" ? { ...f, entry: { ...f.entry, ts: o.dueTs } } : f))); }
      default: throw new Error(`no transition from ${s.phase}`);
    }
  }

  /** Everything the resolver may read, frozen into the log at the moment the response window closes. */
  private snapshotFacts(s: BattleState, ts: number) {
    const plot = this.world.plot(s.defender.plotId)!;
    const siege = s.decisions.some((d) => d.actionId === "siege");
    const allies = [...new Set(this.world.splashCandidates().map((p) => p.ownerId).filter((o): o is string => !!o && this.world.isAlly(s.attacker.playerId, o)))];
    return {
      attacker: { playerId: s.attacker.playerId, commander: s.attacker.commander, commit: s.attacker.commit, moraleDebuffActive: this.world.moraleActive(s.attacker.playerId, ts) } as K.AttackerFacts,
      defender: { playerId: s.defender.playerId, commander: s.defender.commander, plot: { plotId: plot.plotId, biome: plot.biome, baseDefenceLevel: plot.baseDefenceLevel, improvements: plot.improvements, effects: plot.effects } } as K.DefenderFacts,
      stored: plot.stored, garrison: this.world.garrison(plot.plotId, ts), liberation: s.defender.playerId !== s.defender.ownerId && s.attacker.playerId === s.defender.ownerId,
      splash: siege ? siegeSplash({ id: String(plot.plotId), lat: plot.lat, lng: plot.lng }, this.world.splashCandidates(), s.attacker.playerId, allies).map((p) => p.plotId) : [],
      defenderConsecutiveLosses: this.world.consecutiveLosses(s.defender.playerId),
    };
  }

  // ── resolution ────────────────────────────────────────────────────────────────────────────────
  private resolve(s: BattleState): BattleEvent {
    const ts = s.deadlineTs!, f = s.facts, id = s.id, evId = `${id}:${s.seq + 1}`;
    const { calc, interp } = this.buildCalc(s, f.attacker, f.defender, f.garrison, s.decisions, ts);
    const flags = interp.flags;
    const res = K.resolveFromPowers(calc.attack.total, calc.defence.total, s.seed);
    const win = res.outcome === "attacker_wins", T = s.attacker.commit.troops, fx: WorldEffect[] = [], plotId = s.defender.plotId, obligations: BattleState["obligations"] = [];
    const L = (playerId: string, resource: Resource, delta: number, kind: EntryKind, why: string, tag: string): WorldEffect => ({ id: tag, kind: "ledger", entry: { id: tag, ts, playerId, resource, delta, kind, battleId: id, plotId, why } });
    const notes = [...interp.notes];

    // attacker troops
    const garrison = win && flags.occupy ? Math.max(1, Math.floor(T * (flags.garrison ?? 0.5))) : 0;
    const lossFrac = win ? 0 : (flags.troopLossOnDefeat ?? 0.5), lost = Math.ceil(T * lossFrac), back = T - lost - garrison;
    if (back > 0) fx.push({ id: "atk_troops_back", kind: "troops", playerId: s.attacker.playerId, delta: back, why: `troops return (${win ? "victory" : `${lost} lost`})` });
    // defender-side troops (reinforcement, counterattack, allies)
    for (const d of s.decisions.filter((d) => d.side === "defender" && (d.params.troops ?? 0) > 0)) {
      const sent = d.params.troops ?? 0, lostD = win ? Math.ceil(sent * (d.actionId === "counterattack" ? 1 : 0.5)) : 0; // the defence LOSING costs it troops
      if (sent - lostD > 0) fx.push({ id: `def_troops_back:${d.actionId}`, kind: "troops", playerId: d.by, delta: sent - lostD, why: `${d.actionId} troops return` });
    }
    // pillage
    const stored = f.stored as Record<Resource, number>; let pillaged: Record<Resource, number> = { iron: 0, fuel: 0, crystal: 0 };
    const evac = flags.evacuate ?? 0;
    if (evac > 0) for (const r of ["iron", "fuel", "crystal"] as Resource[]) { const out = Math.floor(stored[r] * evac); if (out > 0) { fx.push(L(`plot:${plotId}`, r, -out, "evacuation_out", "resources evacuated before the attack", `evac_out:${r}`)); obligations.push({ id: `evac_return:${r}`, dueTs: ts + ACTIONS.resource_evacuation.durationMs, effects: [L(`plot:${plotId}`, r, out, "evacuation_return", "evacuated resources returned", `evac_back:${r}`)] }); } }
    if (win && !flags.noPillage) {
      const rate = flags.pillageRate ?? K.K.pillageRate;
      for (const r of ["iron", "fuel", "crystal"] as Resource[]) { const p = Math.floor(Math.floor(stored[r] * (1 - evac)) * rate); pillaged[r] = p; if (p > 0) { fx.push(L(`plot:${plotId}`, r, -p, "pillage_loss", `pillaged by ${s.attacker.playerId}`, `pillage_loss:${r}`)); fx.push(L(s.attacker.playerId, r, p, "pillage_gain", `pillaged plot #${plotId}`, `pillage_gain:${r}`)); } }
    }
    // timed effects on the target (never base values)
    if (win && !flags.noDefenceDamage) fx.push({ id: "damage", kind: "plot_effect", plotId, effect: { kind: "damage", startsAt: ts, expiresAt: ts + 30 * 60_000, magnitude: flags.structureDamage ? 0.8 : 0.5 } });
    if (win && flags.sabotage) fx.push({ id: "sabotage", kind: "plot_effect", plotId, effect: { kind: "sabotage", startsAt: ts, expiresAt: ts + ACTIONS.sabotage.durationMs } });
    if (flags.siege) { fx.push({ id: "siege", kind: "plot_effect", plotId, effect: { kind: "siege", startsAt: ts, expiresAt: ts + ACTIONS.siege.durationMs } }); for (const sp of f.splash as number[]) fx.push({ id: `splash:${sp}`, kind: "plot_effect", plotId: sp, effect: { kind: "damage", startsAt: ts, expiresAt: ts + ACTIONS.siege.durationMs, magnitude: 0.75 } }); }
    if (win && flags.blockade) fx.push({ id: "blockade", kind: "plot_effect", plotId, effect: { kind: "blockade", startsAt: ts, expiresAt: ts + ACTIONS.blockade.durationMs } });
    if (flags.clearEffects) fx.push({ id: "repair", kind: "clear_effects", plotId, kinds: ["emp", "sabotage"] });
    if (win && flags.occupy) fx.push({ id: "occupy", kind: "occupy", plotId, occupierId: s.attacker.playerId, garrison, occId: `occ_${id}`, ts });
    if (win && f.liberation) fx.push({ id: "liberate", kind: "liberate", plotId, by: s.attacker.playerId, battleId: id, ts });
    // morale
    const streak = (f.defenderConsecutiveLosses ?? 0) + 1;
    if (win) fx.push({ id: "morale_def", kind: "morale", playerId: s.defender.playerId, until: ts + 15 * 60_000 * (1 + 0.5 * (streak - 1)), losses: streak });
    else fx.push({ id: "morale_atk", kind: "morale", playerId: s.attacker.playerId, until: ts + 15 * 60_000 * (flags.extraMoraleOnDefeat ? 2 : 1), losses: 0 });
    if (win) fx.push({ id: "morale_reset", kind: "morale", playerId: s.attacker.playerId, until: 0, losses: 0 });

    const data = { outcome: res.outcome, randFactor: res.randFactor, calc, resolution: res, pillaged, notes, flags, fingerprint: K.calcFingerprint(calc), occupied: win && !!flags.occupy, liberated: win && f.liberation,
      ownershipChanged: false /* by construction: no effect kind changes an owner */, obligations, sheet: K.explainBattle(calc, res) };
    void evId;
    return this.emit(id, "RESOLVED", ts, "server", data, fx);
  }

  /** THE calculation: used by resolve() and by every forecast, so a preview can never disagree with the result. */
  private buildCalc(s: BattleState, attacker: K.AttackerFacts, defender: K.DefenderFacts, garrison: number, decisions: readonly Decision[], ts: number) { return battleCalc(s, attacker, defender, garrison, decisions, ts); }
  /** Read-only: the exact calculation and forecast if `extra` decisions were added now. Pure; writes nothing. */
  previewForecast(id: string, extra: readonly Decision[], now: number) {
    const s = this.states.get(id); if (!s) throw new Error("no such battle"); const plot = this.world.plot(s.defender.plotId)!;
    const attacker: K.AttackerFacts = { playerId: s.attacker.playerId, commander: s.attacker.commander, commit: s.attacker.commit, moraleDebuffActive: this.world.moraleActive(s.attacker.playerId, now) };
    const defender: K.DefenderFacts = { playerId: s.defender.playerId, commander: s.defender.commander ?? this.world.commander(s.defender.playerId), plot: { plotId: plot.plotId, biome: plot.biome, baseDefenceLevel: plot.baseDefenceLevel, improvements: plot.improvements, effects: plot.effects } };
    // before COMMIT the objective is not yet a recorded decision, but a forecast must include it
    const objective: Decision[] = s.decisions.some((d) => d.side === "attacker" && d.actionId === s.attacker.objective) ? [] : [{ side: "attacker", actionId: s.attacker.objective, params: {}, by: s.attacker.playerId, seq: 0 }];
    return this.buildCalc(s, attacker, defender, this.world.garrison(plot.plotId, now), [...s.decisions, ...objective, ...extra], now).calc;
  }

  // ── commands ──────────────────────────────────────────────────────────────────────────────────
  handle(cmd: Command, now: number): Result {
    const payloadHash = sha(JSON.stringify(cmd, (k, v) => (k === "expectedSeq" ? undefined : v)));
    if (cmd.kind === "PLAN") return this.plan(cmd, now, payloadHash);
    const s0 = this.states.get(cmd.battleId); if (!s0) return fail("NOT_FOUND", "no such battle");
    this.tick(now);                                   // judge the command against the phase the deadlines have created
    const s = this.states.get(cmd.battleId)!;
    const prior = s.keys[cmd.idempotencyKey];
    if (prior !== undefined) return prior === payloadHash ? { ok: true, battleId: s.id, seq: s.seq, duplicate: true, events: [] } : fail("CONFLICT", "idempotency key reused with a different request");
    if (TERMINAL.has(s.phase)) return fail("TERMINAL", `battle is ${s.phase}`);
    if (cmd.expectedSeq !== undefined && cmd.expectedSeq !== s.seq) return fail("CONFLICT", `expected seq ${cmd.expectedSeq}, battle is at ${s.seq}`);
    try {
      switch (cmd.kind) {
        case "COMMIT": return this.commit(s, cmd, now, payloadHash);
        case "CANCEL": return this.cancel(s, cmd, now, payloadHash);
        case "WITHDRAW": return this.withdraw(s, cmd, now, payloadHash);
        case "LOCK": return this.lock(s, cmd, now, payloadHash);
        case "TACTICAL": return this.tactical(s, cmd, now, payloadHash);
      }
    } catch (e) { if (e instanceof StoreConflict) return fail("CONFLICT", "concurrent update"); throw e; }
  }
  private ok(id: string, ev: BattleEvent[]): Result { return { ok: true, battleId: id, seq: this.states.get(id)!.seq, duplicate: false, events: ev }; }

  private plan(cmd: Extract<Command, { kind: "PLAN" }>, now: number, payloadHash: string): Result {
    const battleId = "bat_" + sha(cmd.idempotencyKey).slice(0, 12), ex = this.states.get(battleId);
    if (ex) return ex.keys[cmd.idempotencyKey] === payloadHash ? { ok: true, battleId, seq: ex.seq, duplicate: true, events: [] } : fail("CONFLICT", "idempotency key reused with a different request");
    const plot = this.world.plot(cmd.plotId); if (!plot) return fail("NOT_FOUND", "no such plot");
    const controller = this.world.controller(cmd.plotId, now)!;
    if (controller === cmd.actor) return fail("INVALID", "you cannot attack a plot you control");
    if (!OFFENSE_IDS.includes(cmd.objective) || cmd.objective === "recon") return fail("INVALID", "objective must be an offensive battle action");
    const c = cmd.commit; if (![c.troops, c.iron, c.fuel, c.crystal].every((x) => Number.isInteger(x) && x >= 0) || c.troops < 1) return fail("INVALID", "commitment must be whole numbers with at least 1 troop");
    const why = ACTIONS[cmd.objective].check?.({ has: () => false, troops: c.troops, params: {} }); if (why) return fail("INVALID", why);
    const tf = this.world.targetFacts(cmd.plotId, now)!; const v = canTarget(cmd.actor, cmd.objective, { ...tf, recent: this.recentFor(cmd.plotId) }, now);
    if (!v.ok) return fail("PROTECTED", `${v.code}: ${v.reason}`);
    const ev = this.emit(battleId, "PLANNED", now, cmd.actor, { rulesId: this.rules.id, seed: K.hashSeed(battleId, now), timeline: DEFAULT_TIMELINE, attackerId: cmd.actor, attackerCommander: this.world.commander(cmd.actor), defenderId: controller, ownerId: plot.ownerId, plotId: cmd.plotId, subplotId: cmd.subplotId ?? null, objective: cmd.objective, commit: c, sourcePlotId: cmd.sourcePlotId ?? null }, [], cmd.idempotencyKey, payloadHash);
    return this.ok(battleId, [ev]);
  }

  private commit(s: BattleState, cmd: any, now: number, h: string): Result {
    if (cmd.actor !== s.attacker.playerId) return fail("FORBIDDEN", "only the attacker commits");
    if (s.phase !== "PLANNING") return fail("PHASE", `cannot commit in ${s.phase}`);
    const obj = costOf(s.attacker.objective, {}), c = s.attacker.commit;
    const costs: Record<Resource, number> = { iron: c.iron + obj.iron, fuel: c.fuel + obj.fuel, crystal: c.crystal + obj.crystal }, w = this.world.wallet(cmd.actor);
    if (w.iron < costs.iron || w.fuel < costs.fuel || w.crystal < costs.crystal) return fail("INSUFFICIENT", `needs ${costs.iron} iron, ${costs.fuel} fuel, ${costs.crystal} crystal`);
    if (this.world.troops(cmd.actor) < c.troops + obj.troops) return fail("INSUFFICIENT", `needs ${c.troops + obj.troops} troops`);
    const tf = this.world.targetFacts(s.defender.plotId, now)!; const v = canTarget(cmd.actor, s.attacker.objective, { ...tf, recent: this.recentFor(s.defender.plotId) }, now);
    if (!v.ok) return fail("PROTECTED", `${v.code}: ${v.reason}`);
    const fx: WorldEffect[] = (["iron", "fuel", "crystal"] as Resource[]).filter((r) => costs[r] > 0).map((r) => ({ id: `commit:${r}`, kind: "ledger", entry: { id: "", ts: now, playerId: cmd.actor, resource: r, delta: -costs[r], kind: "battle_commit" as EntryKind, battleId: s.id, plotId: s.defender.plotId, why: `committed to battle ${s.id}` } }));
    fx.push({ id: "commit:troops", kind: "troops", playerId: cmd.actor, delta: -(c.troops + obj.troops), why: "troops committed" });
    return this.ok(s.id, [this.emit(s.id, "COMMITTED", now, cmd.actor, { costs, troops: c.troops + obj.troops }, fx, cmd.idempotencyKey, h)]);
  }

  private refunds(s: BattleState, ts: number, frac: { troops: number; resources: number }, tag: string): WorldEffect[] {
    const fx: WorldEffect[] = []; const c = s.costs!;
    for (const r of ["iron", "fuel", "crystal"] as Resource[]) { const amt = Math.floor((r === "crystal" && frac.resources < 1 ? 0 : c[r]) * frac.resources); if (amt > 0) fx.push({ id: `${tag}:${r}`, kind: "ledger", entry: { id: "", ts, playerId: s.attacker.playerId, resource: r, delta: amt, kind: "battle_refund", battleId: s.id, plotId: s.defender.plotId, why: `${tag} refund` } }); }
    const t = Math.floor(s.attacker.commit.troops * frac.troops); if (t > 0) fx.push({ id: `${tag}:troops`, kind: "troops", playerId: s.attacker.playerId, delta: t, why: `${tag}: troops return` });
    return fx;
  }
  private cancel(s: BattleState, cmd: any, now: number, h: string): Result {
    if (cmd.actor !== s.attacker.playerId) return fail("FORBIDDEN", "only the attacker cancels");
    if (s.phase !== "PLANNING" && s.phase !== "MOBILIZING") return fail("PHASE", `cannot cancel in ${s.phase} (use withdraw once forces are moving)`);
    const fx = s.phase === "MOBILIZING" ? this.refunds(s, now, { troops: 1, resources: 1 }, "cancel") : [];
    return this.ok(s.id, [this.emit(s.id, "CANCELLED", now, cmd.actor, { reason: "cancelled_by_attacker" }, fx, cmd.idempotencyKey, h)]);
  }
  private withdraw(s: BattleState, cmd: any, now: number, h: string): Result {
    if (cmd.actor !== s.attacker.playerId) return fail("FORBIDDEN", "only the attacker withdraws");
    if (!["IN_TRANSIT", "DETECTED", "ENGAGEMENT"].includes(s.phase)) return fail("PHASE", `cannot withdraw in ${s.phase}`);
    return this.ok(s.id, [this.emit(s.id, "WITHDRAWN", now, cmd.actor, { refundedTroops: "100%", refundedResources: "50% iron/fuel, crystal lost" }, this.refunds(s, now, { troops: 1, resources: 0.5 }, "withdraw"), cmd.idempotencyKey, h)]);
  }
  private lock(s: BattleState, cmd: any, now: number, h: string): Result {
    const side: Side | null = cmd.actor === s.attacker.playerId ? "attacker" : cmd.actor === s.defender.playerId || cmd.actor === s.defender.ownerId ? "defender" : null;
    if (!side) return fail("FORBIDDEN", "not a participant");
    if (s.phase !== "TACTICAL_RESPONSE") return fail("PHASE", "decisions can only be locked during the response window");
    if (s.locks[side]) return fail("LOCKED", "already locked");
    return this.ok(s.id, [this.emit(s.id, "SIDE_LOCKED", now, cmd.actor, { side }, [], cmd.idempotencyKey, h)]);
  }
  private tactical(s: BattleState, cmd: Extract<Command, { kind: "TACTICAL" }>, now: number, h: string): Result {
    const def = ACTIONS[cmd.actionId]; if (!def) return fail("INVALID", "unknown action");
    const params = cmd.params ?? {};
    const isAttacker = cmd.actor === s.attacker.playerId, isDefender = cmd.actor === s.defender.playerId || cmd.actor === s.defender.ownerId;
    const isAlly = cmd.actionId === "allied_assistance" && !isAttacker && !isDefender && params.allyId === cmd.actor && (this.world.isAlly(cmd.actor, s.defender.ownerId) || this.world.isAlly(cmd.actor, s.defender.playerId));
    const side: Side | null = def.side === "offense" ? (isAttacker ? "attacker" : null) : isDefender || isAlly ? "defender" : null;
    if (!side) return fail("FORBIDDEN", `${cmd.actor} cannot take ${def.name} in this battle`);
    if (!def.phases.includes(s.phase)) return fail("PHASE", `${def.name} is not available in ${s.phase}`);
    if (s.locks[side]) return fail("LOCKED", "your decisions are locked");
    if (s.decisions.some((d) => d.actionId === cmd.actionId && d.side === side)) return fail("DUPLICATE_ACTION", `${def.name} was already used in this battle`);
    const payer = cmd.actor, plot = this.world.plot(s.defender.plotId)!;
    const has = (t: string) => t === "active_effect" ? plot.effects.some((e) => (e.kind === "emp" || e.kind === "sabotage") && e.startsAt <= now && now < e.expiresAt) : plot.improvements.some((i) => i.type === t && i.level > 0);
    const why = def.check?.({ has, troops: side === "attacker" ? s.attacker.commit.troops : this.world.troops(payer), params, isAlly });
    if (why) return fail("INVALID", why);
    if (this.world.cooldownUntil(payer, cmd.actionId) > now) return fail("COOLDOWN", `${def.name} is on cooldown until ${new Date(this.world.cooldownUntil(payer, cmd.actionId)).toISOString()}`);
    const cost = costOf(cmd.actionId, params), w = this.world.wallet(payer);
    if (w.iron < cost.iron || w.fuel < cost.fuel || w.crystal < cost.crystal || this.world.troops(payer) < cost.troops) return fail("INSUFFICIENT", `${def.name} costs ${cost.iron} iron, ${cost.fuel} fuel, ${cost.crystal} crystal, ${cost.troops} troops`);
    const fx: WorldEffect[] = (["iron", "fuel", "crystal"] as Resource[]).filter((r) => cost[r] > 0).map((r) => ({ id: `cost:${r}`, kind: "ledger", entry: { id: "", ts: now, playerId: payer, resource: r, delta: -cost[r], kind: (cmd.via ? "standing_order_spend" : "tactical_cost") as EntryKind, battleId: s.id, plotId: s.defender.plotId, why: `${def.name} in battle ${s.id}${cmd.via ? ` (standing orders: ${cmd.via})` : ""}` } }));
    if (cost.troops > 0) fx.push({ id: "cost:troops", kind: "troops", playerId: payer, delta: -cost.troops, why: def.name });
    fx.push({ id: "cooldown", kind: "cooldown", playerId: payer, actionId: cmd.actionId, until: now + def.cooldownMs });
    let report: any = undefined;
    if (cmd.actionId === "recon") { // an honest report unless decoys are already up
      const fakes = s.decisions.some((d) => d.actionId === "decoys"), c = this.previewForecast(s.id, [], now);
      report = { defence: fakes ? { ...c.defence, total: c.defence.total * 0.8, falsified: true } : c.defence, forecast: c.forecast.winProbability, visibleTo: s.attacker.playerId };
    }
    return this.ok(s.id, [this.emit(s.id, "TACTICAL_ACTION", now, cmd.actor, { side, actionId: cmd.actionId, params, cost, report, via: cmd.via }, fx, cmd.idempotencyKey, h)]);
  }

  // ── read models ───────────────────────────────────────────────────────────────────────────────
  recentFor(plotId: number): RecentBattle[] {
    const out: RecentBattle[] = [];
    for (const s of this.states.values()) {
      if (s.defender.plotId !== plotId || ["CANCELLED", "WITHDRAWN", "PLANNING"].includes(s.phase)) continue;
      const r = s.result ? this.store.forBattle(s.id).find((e) => e.type === "RESOLVED") : undefined;
      out.push({ startTs: s.createdTs, resolveTs: r?.ts ?? 0, attackerId: s.attacker.playerId, outcome: s.result ? s.result.outcome : "pending" });
    }
    return out;
  }
  /** Per player, per resource: everything this battle moved, from the log (reconcile against the ledger). */
  flows(battleId: string): Record<string, Record<Resource, number>> {
    const out: Record<string, Record<Resource, number>> = {};
    for (const e of this.store.forBattle(battleId)) for (const f of [...e.effects, ...(e.type === "RESOLVED" ? [] : [])]) if (f.kind === "ledger") { const o = (out[f.entry.playerId] ??= { iron: 0, fuel: 0, crystal: 0 }); o[f.entry.resource] += f.entry.delta; }
    return out;
  }
}

/**
 * Privacy: what each role may see of a battle's log. Effects (ledger postings) are never exposed. Before RESOLVED:
 *  - the attacker sees its own orders, never the detection roll, and never the defender's decisions;
 *  - the defender sees NOTHING until the attack is DETECTED (or it arrives: ENGAGEMENT), then the attacker's identity only;
 *  - the public sees only the arrival and the window opening. After RESOLVED the full calculation sheet is shown to both sides, the outcome to everyone.
 */
export type Role = "attacker" | "defender" | "public";
export function viewFor(role: Role, events: readonly BattleEvent[], s: BattleState): BattleEvent[] {
  const done = s.phase === "COMPLETED";
  const show = (e: BattleEvent): any | null => {
    switch (e.type) {
      case "PLANNED": case "COMMITTED": case "TRANSIT_STARTED":
        if (role === "attacker") return e.data;
        return done || (role === "defender" && s.detection.detected) ? { plotId: s.defender.plotId, objective: s.attacker.objective, attackerId: role === "defender" ? s.attacker.playerId : undefined } : null;
      case "DETECTION_ROLLED": return role === "defender" && e.data.detected ? { detected: true } : null;
      case "ENGAGEMENT_STARTED": return role === "defender" ? { attackerId: s.attacker.playerId } : {};
      case "RESPONSE_OPENED": return { windowMs: e.data.windowMs };
      case "SIDE_LOCKED": return { side: e.data.side };
      case "RESOLUTION_STARTED": return {};
      case "TACTICAL_ACTION": { const own = e.data.side === role; if (!own && !done) return null; if (role === "public") return { side: e.data.side, actionId: e.data.actionId }; return e.data.report && role !== "attacker" ? { ...e.data, report: undefined } : e.data; }
      case "RESOLVED": return role === "public" ? { outcome: e.data.outcome, fingerprint: e.data.fingerprint } : e.data;
      case "OBLIGATION_DUE": return role === "public" ? null : { obligationId: e.data.obligationId };
      case "WITHDRAWN": return role === "attacker" || (role === "defender" && s.detection.detected) ? e.data : null;
      case "CANCELLED": return role === "attacker" ? e.data : null;
    }
  };
  return events.flatMap((e) => { const d = show(e); return d === null ? [] : [{ ...e, data: d, effects: [] }]; });
}
