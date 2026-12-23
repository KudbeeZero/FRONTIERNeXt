/**
 * Commander standing orders — CANDIDATE (Claude). Offline defensive behaviour a player configures in advance.
 *
 * What it is: a DETERMINISTIC RULE ENGINE. Given the same orders and the same battle it always produces the same decisions and the
 * same reasons. It is not a model, has no randomness and no learning.
 * What it can do: choose from the DEFENSIVE catalog (actions.ts), through the same command interface a player uses, within limits
 * the player set. Every executed decision is idempotent (key `so:<battle>:<action>`), spends from the in-game ledger as
 * `standing_order_spend` (visible in the resource statement) and is marked `via` in the battle log.
 * What it cannot do — by construction, and checked by a source scan in the tests: touch a wallet, a private key, a signing
 * function or the chain; spend beyond the per-battle / per-day limits or below the minimum reserve; act for a Commander other than
 * the one currently equipped; act on plots it was not given.
 */
import type { BattleEngine, Result } from "./machine.ts";
import { ACTIONS, DEFENSE_IDS, costOf, type ActionId, type DefenseId, type Decision, type Params } from "./actions.ts";
import type { Resource } from "./ledger.ts";

export type Doctrine = "hold_the_line" | "guardian" | "calculated_response" | "retaliation" | "preservation";
export interface Amounts { iron: number; fuel: number; crystal: number }
export interface Limits {
  perBattle: Amounts; perDay: Amounts; maxTroopsPerBattle: number;
  /** The wallet and troop floor: standing orders never spend below this. */
  minReserve: Amounts & { troops: number };
  maxActionsPerBattle: number;
}
export interface StandingOrders {
  playerId: string; /** must equal the Commander currently equipped (Codex's identity); otherwise the orders are suspended */ commanderId: string;
  doctrine: Doctrine; enabled: boolean; limits: Limits;
  /** Defence priorities, most important first. Defaults per doctrine apply when empty. */
  priorities: DefenseId[];
  /** Territories this doctrine treats as precious (guardian). Empty = none. */
  protectedPlots: number[];
  /** Extra actions allowed ONLY when the attacker's exact win probability is at least this. */
  emergency: { actions: DefenseId[]; whenAttackerWinProbabilityAtLeast: number };
  /** Calculated response: stop when the attacker's win probability is below this. Ignore actions that gain less than `minGain`. */
  target: number; minGain: number;
  /** Retaliation follow-up: propose (and optionally commit) a counter-operation after a lost defence. */
  retaliation?: { withinMs: number; maxTroops: number; minWinProbability: number; autoCommit: boolean };
  /** Lock the player's decisions after acting (shortens the response window). */
  lockAfterActing: boolean;
}

export const DEFAULT_LIMITS: Limits = { perBattle: { iron: 120, fuel: 60, crystal: 15 }, perDay: { iron: 300, fuel: 150, crystal: 30 }, maxTroopsPerBattle: 10, minReserve: { iron: 50, fuel: 30, crystal: 0, troops: 5 }, maxActionsPerBattle: 3 };
const PRIORITIES: Record<Doctrine, DefenseId[]> = {
  hold_the_line: ["fortification", "reinforcement", "shield_activation", "emergency_repair"],
  guardian: ["fortification", "shield_activation", "reinforcement", "emergency_repair", "allied_assistance"],
  calculated_response: ["fortification", "shield_activation", "reinforcement", "decoys", "emergency_repair"],
  retaliation: ["fortification", "counterattack", "emergency_repair"],
  preservation: ["resource_evacuation", "decoys", "emergency_repair"],
};
export const doctrineSummary: Record<Doctrine, string> = {
  hold_the_line: "Never gives ground: spends up to its limits on fortification, reinforcement and shields whenever any of your plots is attacked.",
  guardian: "Defends the territories you name with everything its limits allow; elsewhere it only does the cheap, safe things.",
  calculated_response: "Acts only when an action measurably lowers the attacker's exact win probability, cheapest effective action first; stops when the fight is safe or hopeless.",
  retaliation: "Fortifies cheaply, sorties against the attackers while the battle can still be turned, and may propose a counter-operation afterwards.",
  preservation: "Saves what can be saved: evacuates stored resources, uses decoys, repairs; never throws troops into a lost fight.",
};

export interface Trace { actionId: ActionId; params: Params; cost: Amounts & { troops: number }; before: number; after: number; verdict: "execute" | "skip"; reason: string }
export interface Plan { suspended?: string; baseline: number; steps: Trace[] }

const sum = (a: Amounts, b: Amounts): Amounts => ({ iron: a.iron + b.iron, fuel: a.fuel + b.fuel, crystal: a.crystal + b.crystal });
const within = (a: Amounts, cap: Amounts) => a.iron <= cap.iron && a.fuel <= cap.fuel && a.crystal <= cap.crystal;
const weight = (c: Amounts & { troops: number }) => c.iron + c.fuel + c.crystal * 2 + c.troops * 3;
const PHASES = new Set(["DETECTED", "ENGAGEMENT", "TACTICAL_RESPONSE"]);

/** Spent via standing orders by this player in the last 24 h (from the ledger: the player's own statement is the source of truth). */
export function spentToday(engine: BattleEngine, playerId: string, now: number): Amounts {
  const w = engine.world as any; if (!w.ledger) return { iron: 0, fuel: 0, crystal: 0 };
  const out: Amounts = { iron: 0, fuel: 0, crystal: 0 };
  for (const e of w.ledger.all()) if (e.playerId === playerId && e.kind === "standing_order_spend" && now - e.ts < 24 * 3_600_000) out[e.resource as Resource] += -e.delta;
  return out;
}
function spentInBattle(engine: BattleEngine, battleId: string, playerId: string): { amounts: Amounts; actions: number } {
  const amounts: Amounts = { iron: 0, fuel: 0, crystal: 0 }; let actions = 0;
  for (const e of engine.events(battleId)) if (e.type === "TACTICAL_ACTION" && e.data.via && e.actor === playerId) { actions++; for (const r of ["iron", "fuel", "crystal"] as Resource[]) amounts[r] += e.data.cost[r] ?? 0; }
  return { amounts, actions };
}

export function plan(engine: BattleEngine, o: StandingOrders, battleId: string, now: number): Plan {
  engine.tick(now); // the server owns time: judge the battle in the phase its deadlines have produced (idempotent)
  const s = engine.state(battleId); const w = engine.world;
  const none = (suspended: string): Plan => ({ suspended, baseline: 0, steps: [] });
  if (!s) return none("no such battle");
  if (!o.enabled) return none("standing orders are switched off");
  const cmd = w.commander(o.playerId);
  if (!cmd || cmd.id !== o.commanderId) return none(`orders belong to Commander ${o.commanderId}, but ${cmd?.id ?? "no Commander"} is equipped: suspended`);
  const mine = s.defender.playerId === o.playerId || s.defender.ownerId === o.playerId, ally = !mine && o.protectedPlots.includes(s.defender.plotId) && (w.isAlly(o.playerId, s.defender.ownerId) || w.isAlly(o.playerId, s.defender.playerId));
  if (!mine && !ally) return none("this battle is not against a plot these orders cover");
  if (!PHASES.has(s.phase)) return none(`nothing to decide in ${s.phase}`);
  const baseline = engine.previewForecast(battleId, [], now).forecast.winProbability;
  const steps: Trace[] = []; const L = o.limits;
  const done = spentInBattle(engine, battleId, o.playerId); let spent = { ...done.amounts }; let count = done.actions; const day = spentToday(engine, o.playerId, now);
  let wallet = { ...w.wallet(o.playerId) }; let troopsLeft = w.troops(o.playerId); let p = baseline; const extra: Decision[] = []; let seq = s.seq;
  const used = (id: ActionId) => s.decisions.some((d) => d.side === "defender" && d.actionId === id) || extra.some((d) => d.actionId === id);

  const protectedPlot = o.protectedPlots.includes(s.defender.plotId);
  let list: DefenseId[] = o.priorities.length ? [...o.priorities] : [...PRIORITIES[o.doctrine]];
  if (o.doctrine === "guardian" && !protectedPlot && !ally) list = list.filter((a) => a === "fortification" || a === "emergency_repair");
  if (o.doctrine === "guardian" && !ally) list = list.filter((a) => a !== "allied_assistance");
  if (ally) list = ["allied_assistance"]; // an ally can only ever send help; the engine refuses anything else on someone else's plot
  if (p >= o.emergency.whenAttackerWinProbabilityAtLeast) for (const a of o.emergency.actions) if (!list.includes(a)) list.push(a);

  const price = (id: DefenseId, troops?: number) => costOf(id, { troops, allyId: ally ? o.playerId : undefined });
  const feasible = (id: DefenseId, troops?: number): string | null => {
    const def = ACTIONS[id]; if (!def.phases.includes(s.phase)) return `not available in ${s.phase}`;
    if (used(id)) return "already used in this battle"; if (count >= L.maxActionsPerBattle) return "maxActionsPerBattle reached";
    if (w.cooldownUntil(o.playerId, id) > now) return "on cooldown";
    const plot = w.plot(s.defender.plotId)!; const has = (t: string) => t === "active_effect" ? plot.effects.some((e) => (e.kind === "emp" || e.kind === "sabotage") && e.startsAt <= now && now < e.expiresAt) : plot.improvements.some((i) => i.type === t && i.level > 0);
    const why = def.check?.({ has, troops: troopsLeft, params: { troops, allyId: o.playerId }, isAlly: ally }); if (why) return why;
    const c = price(id, troops);
    if (troops !== undefined && troops > L.maxTroopsPerBattle) return "limit: maxTroopsPerBattle";
    if (!within(sum(spent, c), L.perBattle)) return "limit: perBattle spend";
    if (!within(sum(sum(day, spent), c), L.perDay)) return "limit: perDay spend";
    if (wallet.iron - c.iron < L.minReserve.iron || wallet.fuel - c.fuel < L.minReserve.fuel || wallet.crystal - c.crystal < L.minReserve.crystal) return "limit: minimum reserve";
    if (troopsLeft - c.troops < L.minReserve.troops) return "limit: minimum troop reserve";
    return null;
  };
  const decide = (id: DefenseId, troops?: number): Decision => ({ side: "defender", actionId: id, params: troops === undefined ? {} : { troops, allyId: ally ? o.playerId : undefined }, by: o.playerId, seq: ++seq });
  const commit = (id: DefenseId, troops: number | undefined, reason: string) => {
    const c = price(id, troops), d = decide(id, troops), after = engine.previewForecast(battleId, [...extra, d], now).forecast.winProbability;
    steps.push({ actionId: id, params: d.params, cost: c, before: p, after, verdict: "execute", reason });
    extra.push(d); spent = sum(spent, c); wallet = { iron: wallet.iron - c.iron, fuel: wallet.fuel - c.fuel, crystal: wallet.crystal - c.crystal }; troopsLeft -= c.troops; count++; p = after;
  };
  const skip = (id: DefenseId, reason: string) => steps.push({ actionId: id, params: {}, cost: { iron: 0, fuel: 0, crystal: 0, troops: 0 }, before: p, after: p, verdict: "skip", reason });
  const troopFor = (id: DefenseId): number[] => (id === "reinforcement" || id === "counterattack" || id === "allied_assistance" ? Array.from({ length: Math.min(L.maxTroopsPerBattle, 20) }, (_, i) => i + 1) : [undefined as any]);

  if (o.doctrine === "calculated_response") {
    // exact-forecast greedy: cheapest option that moves the attacker's win probability by at least minGain; stop at target
    if (baseline < o.target) { skip("fortification", `attacker's win probability ${pc(baseline)} is already below the ${pc(o.target)} target: nothing to spend`); return { baseline, steps }; }
    for (;;) {
      if (p < o.target) break;
      let best: { id: DefenseId; troops?: number; gain: number; w: number } | null = null;
      for (const id of list) { if (feasible(id, id === "reinforcement" || id === "counterattack" || id === "allied_assistance" ? 1 : undefined)) continue;
        for (const t of troopFor(id)) { if (feasible(id, t)) break; const after = engine.previewForecast(battleId, [...extra, decide(id, t)], now).forecast.winProbability, gain = p - after, c = price(id, t);
          if (gain >= o.minGain) { const cand = { id, troops: t, gain, w: weight(c) }; if (!best || cand.w < best.w || (cand.w === best.w && cand.gain > best.gain)) best = cand; break; } } }
      if (!best) break;
      commit(best.id, best.troops, `lowers the attacker's win probability ${pc(p)} → ${pc(p - best.gain)} for ${weight(price(best.id, best.troops))} cost-weight (cheapest option with gain ≥ ${pc(o.minGain)})`);
    }
    if (!steps.length) skip("fortification", `no available action lowers the attacker's ${pc(p)} by ${pc(o.minGain)} or more within your limits: nothing is spent on a fight that cannot be changed`);
    return { baseline, steps };
  }

  for (const id of list) {
    if (o.doctrine === "preservation" && p <= 0.15 && id !== "emergency_repair") { skip(id, `attacker's win probability is only ${pc(p)}: nothing to save`); continue; }
    if (o.doctrine === "retaliation" && id === "counterattack" && p < 0.3) { skip(id, `attacker's win probability ${pc(p)} is below 30 %: a sortie would be wasted`); continue; }
    if (o.doctrine === "preservation" && (id === "reinforcement" || id === "counterattack")) { skip(id, "preservation never throws troops into a fight"); continue; }
    let troops: number | undefined = undefined;
    if (troopFor(id)[0] !== undefined) { troops = Math.max(0, Math.min(L.maxTroopsPerBattle, troopsLeft - L.minReserve.troops)); if (id === "counterattack" && troops < 3) troops = 3; }
    const why = troops === 0 ? "no troops above the reserve" : feasible(id, troops); if (why) { skip(id, why); continue; }
    commit(id, troops, o.doctrine === "hold_the_line" ? "hold the line: spend up to the limits" : o.doctrine === "guardian" ? (protectedPlot ? "guardian: protected territory" : "guardian: cheap safe action on an unprotected plot") : o.doctrine === "preservation" ? "preservation: save what can be saved" : "retaliation: fortify and sortie");
  }
  return { baseline, steps };
}
const pc = (x: number) => `${Math.round(x * 100)} %`;

/** Execute a plan through the normal command interface. Idempotent: running it twice charges once. */
export function run(engine: BattleEngine, o: StandingOrders, battleId: string, now: number): { plan: Plan; results: Result[] } {
  const p = plan(engine, o, battleId, now); const results: Result[] = [];
  for (const st of p.steps.filter((x) => x.verdict === "execute")) results.push(engine.handle({ kind: "TACTICAL", actor: o.playerId, battleId, idempotencyKey: `so:${battleId}:${st.actionId}`, actionId: st.actionId, params: st.params, via: o.doctrine }, now));
  if (o.lockAfterActing && engine.state(battleId)?.phase === "TACTICAL_RESPONSE") results.push(engine.handle({ kind: "LOCK", actor: o.playerId, battleId, idempotencyKey: `so:${battleId}:lock` }, now));
  return { plan: p, results };
}

export interface Proposal { plotId: number; objective: "resource_raid" | "full_assault"; commit: { troops: number; iron: number; fuel: number; crystal: number }; reason: string; autoCommitted: boolean; battleId?: string }
/** After a LOST defence under the retaliation doctrine: propose (and only if the player allowed it, start) a counter-operation against the attacker's origin plot. */
export function followUp(engine: BattleEngine, o: StandingOrders, battleId: string, now: number): Proposal | { none: string } {
  const s = engine.state(battleId), r = o.retaliation; if (!s || !r || o.doctrine !== "retaliation" || !o.enabled) return { none: "retaliation is not configured" };
  if (s.phase !== "COMPLETED" || s.result?.outcome !== "attacker_wins" || s.defender.playerId !== o.playerId) return { none: "no lost defence to answer" };
  const resolvedAt = engine.events(battleId).find((e) => e.type === "RESOLVED")!.ts; if (now - resolvedAt > r.withinMs) return { none: "the retaliation window has passed" };
  const target = s.attacker.sourcePlotId; if (target == null) return { none: "the attack did not name an origin plot" };
  const w = engine.world, c = w.commander(o.playerId); if (!c || c.id !== o.commanderId) return { none: "Commander mismatch" };
  const troops = Math.min(r.maxTroops, Math.max(0, w.troops(o.playerId) - o.limits.minReserve.troops)); if (troops < 1) return { none: "no troops above the reserve" };
  const objective = troops >= 10 ? "full_assault" : "resource_raid", commit = { troops, iron: Math.min(40, o.limits.perBattle.iron), fuel: Math.min(30, o.limits.perBattle.fuel), crystal: 0 };
  const prop: Proposal = { plotId: target, objective, commit, reason: `answers battle ${battleId}: ${troops} troops against the plot the attack came from`, autoCommitted: false };
  if (!r.autoCommit) return prop;
  const key = `so:retaliation:${battleId}`, pl = engine.handle({ kind: "PLAN", actor: o.playerId, idempotencyKey: key, plotId: target, objective, commit }, now);
  if (!pl.ok) return { none: `plan refused: ${pl.code} ${pl.message}` };
  const cm = engine.handle({ kind: "COMMIT", actor: o.playerId, battleId: pl.battleId, idempotencyKey: key + ":commit" }, now);
  return cm.ok ? { ...prop, autoCommitted: true, battleId: pl.battleId } : { none: `commit refused: ${cm.code} ${cm.message}` };
}

export const ALL_DOCTRINES: Doctrine[] = ["hold_the_line", "guardian", "calculated_response", "retaliation", "preservation"];
export const defaultOrders = (playerId: string, commanderId: string, doctrine: Doctrine): StandingOrders => ({
  playerId, commanderId, doctrine, enabled: true, limits: DEFAULT_LIMITS, priorities: [], protectedPlots: [], emergency: { actions: [], whenAttackerWinProbabilityAtLeast: 0.9 },
  target: 0.2, minGain: 0.05, lockAfterActing: false,
  ...(doctrine === "retaliation" ? { retaliation: { withinMs: 2 * 3_600_000, maxTroops: 10, minWinProbability: 0.6, autoCommit: false } } : {}),
});
void DEFENSE_IDS;
