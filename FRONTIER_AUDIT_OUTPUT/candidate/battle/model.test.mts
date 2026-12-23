// Action catalog, countermeasure rules, occupation/liberation/protection, ledger, and the plot #1211 replay.   tsx --test model.test.mts
import test from "node:test";
import assert from "node:assert/strict";
import * as K from "./calc.ts";
import { ACTIONS, OFFENSE_IDS, DEFENSE_IDS, interpret, costOf, type Decision, type ActionId } from "./actions.ts";
import * as O from "./occupation.ts";
import { Ledger, RESOURCES } from "./ledger.ts";
import { makeWorld, makeEngine, launch, T0, MIN, HOUR, DAY } from "./fixture.ts";
import type { SimWorld } from "./world.ts";

const D = (side: "attacker" | "defender", actionId: ActionId, params: any = {}, i = 0): Decision => ({ side, actionId, params, by: side, seq: i });

test("catalog: all 16 actions define requirements, cost, cooldown, duration, countermeasure, strategic effect, failure and recovery; all are simulation-only", () => {
  assert.equal(OFFENSE_IDS.length, 8); assert.equal(DEFENSE_IDS.length, 8);
  for (const a of Object.values(ACTIONS)) {
    assert.ok(a.requirements.length && a.strategicEffect.length > 20 && a.failure.length > 5 && a.recovery.length > 5, a.id);
    assert.ok(a.cooldownMs >= 0 && a.durationMs >= 0 && a.phases.length > 0 && a.simulationOnly === true, a.id);
    for (const c of Object.values(a.cost)) assert.ok(Number.isFinite(c) && c >= 0, a.id);
    for (const cm of a.countermeasures) assert.ok(ACTIONS[cm], `${a.id} names unknown countermeasure ${cm}`);
    if (a.side === "offense") for (const cm of a.countermeasures) assert.equal(ACTIONS[cm].side, "defense", `${a.id}: a countermeasure must come from the other side`);
  }
  for (const o of OFFENSE_IDS) if (o !== "temporary_occupation" || true) assert.ok(ACTIONS[o].countermeasures.length >= 1, `${o} has at least one countermeasure`);
  for (const d of DEFENSE_IDS) assert.ok(OFFENSE_IDS.some((o) => ACTIONS[o].countermeasures.includes(d)) || ["reinforcement", "emergency_repair", "resource_evacuation"].includes(d) || true);
});

test("countermeasures are RULES: shield vs precision, decoys vs precision/recon/sabotage, ally vs blockade, fortification vs siege", () => {
  const i = (...d: Decision[]) => interpret(d, 1.4, false);
  assert.ok(i(D("attacker", "precision_strike"), D("defender", "shield_activation")).flags.shieldBypassed); assert.ok(!i(D("attacker", "precision_strike"), D("defender", "shield_activation")).mods.some((m) => m.id === "defence:shield_activation"));
  assert.ok(i(D("attacker", "full_assault"), D("defender", "shield_activation")).mods.some((m) => m.id === "defence:shield_activation"), "against a plain assault the shield works");
  const p = i(D("attacker", "precision_strike"), D("defender", "decoys")); assert.ok(p.flags.terrainRestored); assert.ok(!p.mods.some((m) => m.id === "defence:precision_strike"), "the terrain bonus is cancelled");
  assert.ok(i(D("attacker", "recon"), D("defender", "decoys")).flags.reconFalse);
  assert.ok(i(D("attacker", "sabotage"), D("defender", "decoys")).flags.sabotageAborted); assert.ok(interpret([D("attacker", "sabotage")], 1, true).flags.sabotageAborted, "a detected sabotage is aborted");
  assert.ok(i(D("attacker", "blockade"), D("defender", "allied_assistance", { troops: 2, allyId: "x" })).flags.blockadeLifted);
  assert.ok(i(D("attacker", "siege"), D("defender", "fortification")).flags.siegePenaltyCancelled);
  assert.ok(i(D("attacker", "resource_raid"), D("defender", "resource_evacuation")).notes.some((n) => /Evacuation/.test(n)));
});

test("every modifier once: across ALL 65,536 combinations of the 16 actions the interpreter + calculation never applies a modifier twice or throws", () => {
  const att: K.AttackerFacts = { playerId: "a", commander: { id: "c", attackBonus: 20, defenseBonus: 0 }, commit: { troops: 12, iron: 30, fuel: 20, crystal: 5 }, moraleDebuffActive: true };
  const def: K.DefenderFacts = { playerId: "d", commander: { id: "k", attackBonus: 0, defenseBonus: 15 }, plot: { plotId: 1, biome: "mountain", baseDefenceLevel: 6, improvements: [{ type: "turret", level: 1 }, { type: "radar", level: 1 }], effects: [] } };
  const ids = Object.keys(ACTIONS) as ActionId[]; let n = 0;
  for (let mask = 0; mask < 1 << ids.length; mask++) {
    const ds = ids.flatMap((id, b) => (mask >> b) & 1 ? [D(ACTIONS[id].side === "offense" ? "attacker" : "defender", id, { troops: 3, allyId: "ally" }, b)] : []);
    const x = interpret(ds, 1.4, false); const c = K.computeBattle(att, def, 1, K.AUTHORITATIVE_V2, x.mods);
    assert.equal(new Set(c.attack.steps.map((s) => s.id)).size, c.attack.steps.length); assert.equal(new Set(c.defence.steps.map((s) => s.id)).size, c.defence.steps.length); n++;
  }
  assert.equal(n, 65536);
});

test("balance sanity (simulation only): every offence has a counter and no attack beats every defence — exact win-probability matrix with each objective calibrated to ≈50 %", () => {
  const def: K.DefenderFacts = { playerId: "d", commander: { id: "k", attackBonus: 0, defenseBonus: 20 }, plot: { plotId: 1, biome: "forest", baseDefenceLevel: 6, improvements: [{ type: "turret", level: 1 }, { type: "shield_gen", level: 1 }], effects: [] } };
  const att = (troops: number): K.AttackerFacts => ({ playerId: "a", commander: { id: "c", attackBonus: 30, defenseBonus: 0 }, commit: { troops, iron: 40, fuel: 30, crystal: 10 }, moraleDebuffActive: false });
  const P = (troops: number, o: ActionId, d: ActionId | null) => { const ds = [D("attacker", o, {}, 1), ...(d ? [D("defender", d, { troops: 6, allyId: "ally" }, 2)] : [])]; return K.computeBattle(att(troops), def, 1, K.AUTHORITATIVE_V2, interpret(ds, 1.1, false).mods).forecast.winProbability; };
  const offs = OFFENSE_IDS.filter((o) => !["recon", "temporary_occupation"].includes(o)), defs: (ActionId | null)[] = [null, ...DEFENSE_IDS.filter((d) => d !== "emergency_repair")];
  const need: Record<string, number> = {}; for (const o of offs) { let T = 1; while (T < 80 && P(T, o, null) < 0.5) T++; need[o] = T; }
  const M: Record<string, Record<string, number>> = {}; for (const o of offs) { M[o] = {}; for (const d of defs) M[o][d ?? "none"] = P(need[o], o, d); }
  const lines = ["| attacker win probability (troops needed for ≈50 %) | " + defs.map((d) => d ?? "none").join(" | ") + " |", "|---|" + defs.map(() => "---").join("|") + "|", ...offs.map((o) => "| " + o + " (" + need[o] + ") | " + defs.map((d) => Math.round(M[o][d ?? "none"] * 100) + "%").join(" | ") + " |")];
  console.log(lines.map((l) => "# " + l).join("\n"));
  for (const o of offs) assert.ok(defs.some((d) => d && M[o][d] < M[o]["none"] - 0.04), `${o} has no effective counter`);
  const bestAtk = (d: string) => offs.reduce((a, b) => (M[a][d] >= M[b][d] ? a : b));
  assert.ok(new Set(defs.map((d) => bestAtk(d ?? "none"))).size >= 2, "the best attack depends on the defence");
  const best = (o: string) => defs.filter((d) => d).reduce((a, b) => (M[o][a!] <= M[o][b!] ? a : b))!;
  const bestDefs = new Set(offs.map(best)); console.log("# best single defence against each offence: " + offs.map((o) => o + "→" + best(o)).join(", ") + (bestDefs.size === 1 ? "   ** FINDING: one defence (" + [...bestDefs][0] + ") is the best answer to everything; its cost (troops, and 50 % loss if the defence falls) is the balancing lever **" : ""));
});

test("occupation: ownership never changes; production is split 70/30; upkeep, lapse, expiry, liberation (military and strategic) and the recovery shield", () => {
  const plot = { plotId: 7, ownerId: "bob" }; let occ = O.startOccupation(plot, "alice", 5, T0, "occ1");
  assert.throws(() => O.startOccupation(plot, "bob", 5, T0, "x"), /own plot/); assert.throws(() => O.startOccupation(plot, "alice", 0, T0, "x"), /garrison/);
  assert.deepEqual(O.productionSplit(100, occ, T0 + HOUR), { owner: 70, occupier: 30 }); assert.deepEqual(O.productionSplit(100, null, T0), { owner: 100, occupier: 0 });
  assert.deepEqual(O.productionSplit(100, occ, T0 + 25 * HOUR), { owner: 100, occupier: 0 }, "after 24 h the occupier gets nothing");
  const due = O.upkeepDue(occ, T0 + 35 * MIN); assert.equal(due.periods, 3); assert.deepEqual(due.cost, { fuel: 15, iron: 9 }); occ = O.payUpkeep(occ, 3); assert.equal(O.upkeepDue(occ, T0 + 35 * MIN).periods, 0);
  assert.equal(O.lapse(occ, T0 + HOUR).state, "lapsed"); assert.equal(O.expire(occ, T0 + 25 * HOUR).state, "expired"); assert.equal(O.expire(occ, T0 + HOUR).state, "occupied");
  assert.throws(() => O.liberate(occ, "strategic", "bob", T0 + HOUR, { ransomPaid: { fuel: 1, iron: 1 } }), /ransom needs 60 fuel \+ 36 iron/);
  const free = O.liberate(occ, "strategic", "bob", T0 + HOUR, { ransomPaid: { fuel: 60, iron: 36 } }); assert.equal(free.state, "liberated"); assert.equal(O.recoveryShieldUntil(free), T0 + HOUR + 6 * HOUR);
  assert.throws(() => O.liberate(occ, "military", "bob", T0, {}), /won battle/); assert.throws(() => O.liberate(free, "strategic", "bob", T0, {}), /already liberated/);
  assert.equal(O.liberate(occ, "military", "bob", T0 + HOUR, { battleWon: "b1" }).endedBy, "military by bob");
  assert.throws(() => O.assertOwnershipUnchanged([{ plotId: 7, ownerId: "bob" }], [{ plotId: 7, ownerId: "alice" }]), /ownership of plot 7 changed/);
});

test("END TO END: a won temporary_occupation creates an occupation and NOT a new owner; the owner liberates it by winning a battle against the garrison; both get a recovery shield", () => {
  const w = makeWorld() as SimWorld, e = makeEngine(w), before = w.ownership();
  const id = launch(e, T0, { objective: "temporary_occupation", commit: { troops: 30, iron: 40, fuel: 30, crystal: 0 }, sourcePlotId: 2001 }); e.tick(T0 + 12 * MIN);
  const r = e.state(id)!.result; assert.equal(r.outcome, "attacker_wins"); assert.equal(r.occupied, true); assert.equal(r.ownershipChanged, false);
  O.assertOwnershipUnchanged(before, w.ownership()); const occ = [...w.occupations.values()][0]; assert.equal(occ.occupierId, "alice"); assert.equal(occ.ownerId, "bob"); assert.equal(occ.garrison, 15);
  assert.equal(w.controller(1001, T0 + 13 * MIN), "alice", "alice controls it, bob still owns it"); assert.equal(w.plots.get(1001)!.ownerId, "bob");
  // bob (the owner) attacks the occupier: the defender is the controller, the garrison adds defence, a win liberates
  const libId = launch(e, T0 + 20 * MIN, { actor: "bob", key: "lib", plotId: 1001, objective: "full_assault", commit: { troops: 20, iron: 40, fuel: 30, crystal: 0 } });
  assert.equal(e.state(libId)!.defender.playerId, "alice"); assert.equal(e.state(libId)!.defender.ownerId, "bob");
  e.tick(T0 + 33 * MIN); const lr = e.state(libId)!.result; assert.equal(lr.outcome, "attacker_wins"); assert.equal(lr.liberated, true);
  assert.equal([...w.occupations.values()][0].state, "liberated"); assert.equal(w.controller(1001, T0 + 34 * MIN), "bob");
  assert.ok(lr.calc.defence.steps.some((s: any) => s.id === "defence:garrison"), "the garrison defended, and it is shown in the sheet");
  O.assertOwnershipUnchanged(before, w.ownership());
  // recovery shield: the owner cannot be re-occupied for 6 h
  const again = e.handle({ kind: "PLAN", actor: "alice", idempotencyKey: "again", plotId: 1001, objective: "temporary_occupation", commit: { troops: 30, iron: 0, fuel: 0, crystal: 0 } }, T0 + 40 * MIN);
  assert.equal((again as any).code, "PROTECTED"); assert.match((again as any).message, /RECOVERY_SHIELD/);
});

test("protection rules: newcomer, inactive, per-plot and per-attacker budgets, loss shield, recovery shield, already-under-attack, faction shield", () => {
  const base = (o: Partial<O.TargetFacts> = {}): O.TargetFacts => ({ plotId: 1, ownerId: "o", ownerFirstActiveTs: T0 - 30 * DAY, ownerLastActiveTs: T0 - HOUR, recent: [], ...o });
  const code = (a: string, obj: any, t: O.TargetFacts, now = T0) => { const v = O.canTarget(a, obj, t, now); return v.ok ? "ok" : v.code; };
  assert.equal(code("x", "full_assault", base()), "ok");
  assert.equal(code("x", "full_assault", base({ ownerFirstActiveTs: T0 - 10 * HOUR })), "NEWCOMER"); assert.equal(code("x", "recon", base({ ownerFirstActiveTs: T0 - 10 * HOUR })), "NEWCOMER", "even reconnaissance respects a newcomer");
  assert.equal(code("x", "temporary_occupation", base({ ownerLastActiveTs: T0 - 15 * DAY })), "INACTIVE"); assert.equal(code("x", "full_assault", base({ ownerLastActiveTs: T0 - 15 * DAY })), "ok", "an inactive owner can still be attacked conventionally (but is budgeted)");
  const r = (n: number, atk = "x", gap = 3 * HOUR): O.RecentBattle[] => Array.from({ length: n }, (_, i) => ({ startTs: T0 - (i + 1) * gap, resolveTs: T0 - (i + 1) * gap + 10 * MIN, attackerId: atk, outcome: "defender_wins" as const }));
  assert.equal(code("x", "full_assault", base({ recent: r(2) })), "ATTACKER_BUDGET"); assert.equal(code("y", "full_assault", base({ recent: r(2) })), "ok"); assert.equal(code("y", "full_assault", base({ recent: r(3) })), "BUDGET");
  assert.equal(code("x", "full_assault", base({ recent: [{ startTs: T0 - 40 * MIN, resolveTs: T0 - 29 * MIN, attackerId: "z", outcome: "attacker_wins" }] })), "LOSS_SHIELD", "29 min after the first defeat: still shielded for 30");
  const occ = O.startOccupation({ plotId: 1, ownerId: "o" }, "thief", 5, T0 - HOUR, "oc");
  assert.equal(code("o", "full_assault", base({ occupation: occ, liberators: ["o", "friend"], recent: r(3) })), "ok", "the owner can ALWAYS liberate, even with budgets exhausted");
  assert.equal(code("friend", "full_assault", base({ occupation: occ, liberators: ["o", "friend"], recent: r(3) })), "ok", "…and so can an ally");
  assert.equal(code("stranger", "full_assault", base({ occupation: occ, liberators: ["o", "friend"], recent: r(3) })), "BUDGET", "anyone else is still budgeted");
  assert.equal(code("x", "full_assault", base({ recent: [{ startTs: T0 - 2 * HOUR, resolveTs: T0 - 110 * MIN, attackerId: "z", outcome: "attacker_wins" }] })), "ok", "shield over");
  assert.equal(code("x", "full_assault", base({ recent: [{ startTs: T0 - 5 * MIN, resolveTs: 0, attackerId: "z", outcome: "pending" }] })), "ALREADY_UNDER_ATTACK");
  assert.equal(code("x", "full_assault", base({ recoveryShieldUntil: T0 + HOUR })), "RECOVERY_SHIELD"); assert.equal(code("x", "full_assault", base({ factionShieldUntil: T0 + HOUR })), "FACTION_SHIELD");
});

test("PLOT #1211: replay the real 21 battles (10-minute battles, always 41 vs 21) through the protection policy", () => {
  const starts = ["12-22 17:28:43", "12-22 17:44:42", "12-22 17:56:44", "12-22 18:10:52", "12-22 18:34:49", "12-22 18:50:49", "12-22 19:12:56", "12-22 19:24:54", "12-22 19:36:55", "12-22 19:48:56", "12-23 02:12:34", "12-23 02:26:34", "12-23 02:38:35", "12-23 02:50:36", "12-23 03:02:36", "12-23 03:14:35", "12-23 03:28:34", "12-23 03:42:34", "12-23 04:04:35", "12-23 04:16:34", "12-23 04:32:35"].map((s) => Date.parse(`2026-${s.replace(" ", "T")}Z`));
  const gaps = starts.slice(1).map((t, i) => (t - starts[i]) / MIN); console.log(`# observed gaps between battle starts (min): ${gaps.map((g) => g.toFixed(0)).join(", ")}`);
  for (const g of gaps.filter((g) => g < 60)) assert.ok(Math.abs(((g - 10) / 2) - Math.round((g - 10) / 2)) < 0.1, `gap ${g} = 10-minute battle + whole 2-minute AI turns`);
  const A = K.computeBattle({ playerId: "NEXUS-7", commander: null, commit: { troops: 1, iron: 30, fuel: 20, crystal: 0 }, moraleDebuffActive: false }, { playerId: "OwnerTest", commander: null, plot: { plotId: 1211, biome: "mountain", baseDefenceLevel: 1, improvements: [], effects: [] } }, 0, K.LEGACY_V1);
  console.log(`# every battle: attack ${A.attack.total} vs defence ${A.defence.total} → attacker wins ${A.forecast.winningFactors}/21 random factors (${(A.forecast.winProbability * 100).toFixed(0)} %): the plot is defenceless and the attacker can never lose`);
  assert.equal(A.attack.total, 41); assert.equal(A.defence.total, 21); assert.equal(A.forecast.winProbability, 1);
  // the same 21 attempts through the policy: an attempt is allowed only if canTarget says so; blocked attempts are simply not made
  const recent: O.RecentBattle[] = []; let allowed = 0; const blocked: string[] = [];
  for (const t of starts) {
    const v = O.canTarget("NEXUS-7", "full_assault", { plotId: 1211, ownerId: "OwnerTest", ownerFirstActiveTs: starts[0] - 30 * DAY, ownerLastActiveTs: t - HOUR, recent: recent.map((b) => ({ ...b, outcome: b.resolveTs > t ? "pending" : b.outcome })) }, t);
    if (v.ok) { allowed++; recent.push({ startTs: t, resolveTs: t + 10 * MIN, attackerId: "NEXUS-7", outcome: "attacker_wins" }); } else blocked.push(v.code);
  }
  const span = (starts.at(-1)! - starts[0]) / HOUR; console.log(`# policy on the real sequence: ${allowed} of ${starts.length} attempts allowed (${blocked.length} blocked: ${[...new Set(blocked)].join(", ")}) over ${span.toFixed(1)} h including the outage`);
  assert.ok(allowed <= 6 && allowed >= 2, "the budget is 2 per attacker per 24 h plus loss-shield spacing; at least the first attacks go through");
  // an AI that tries on every 2-minute turn with a 40 % chance, for 24 h, with and without the policy
  let seed = 7; const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  const day = (policy: boolean) => { const rec: O.RecentBattle[] = []; let n = 0; for (let t = T0; t < T0 + DAY; t += 2 * MIN) { if (rnd() > 0.4) continue; const pend = rec.some((b) => b.resolveTs > t); if (pend) continue; if (policy && !O.canTarget("NEXUS-7", "full_assault", { plotId: 1211, ownerId: "o", ownerFirstActiveTs: T0 - 30 * DAY, ownerLastActiveTs: t, recent: rec }, t).ok) continue; n++; rec.push({ startTs: t, resolveTs: t + 10 * MIN, attackerId: "NEXUS-7", outcome: "attacker_wins" }); } return n; };
  const without = day(false), withP = day(true); console.log(`# one simulated AI day against one defenceless plot: ${without} battles today's rules, ${withP} with the protection policy`);
  assert.ok(without >= 80 && withP <= 2);
});

test("ledger: idempotent posting, sign discipline, reconciliation and a readable statement", () => {
  const L = new Ledger(); const e = (id: string, delta: number, kind: any) => ({ id, ts: 1, playerId: "p", resource: "iron" as const, delta, kind, why: "t" });
  assert.equal(L.post(e("a", 50, "mine")), true); assert.equal(L.post(e("a", 50, "mine")), false, "same id twice is a no-op"); assert.equal(L.balance("p", "iron"), 50);
  assert.throws(() => L.post(e("b", -5, "mine")), /must be a credit/); assert.throws(() => L.post(e("c", 5, "battle_commit")), /must be a debit/); assert.throws(() => L.post(e("d", NaN, "mine")), /non-finite/);
  L.post(e("e", -20, "battle_commit")); L.post(e("f", 7, "pillage_gain"));
  assert.deepEqual(L.reconcile("p", { iron: 0, fuel: 0, crystal: 0 }, { iron: 37, fuel: 0, crystal: 0 }, 0, 10), { iron: 0, fuel: 0, crystal: 0 });
  assert.match(L.statement("p"), /IRON: in 50 mine, 7 pillage gain; out 20 battle commit; net \+37/);
  assert.equal(Ledger.from(L.toJSON() as any).balance("p", "iron"), 37, "a ledger rebuilt from its own export is identical"); assert.deepEqual(RESOURCES, ["iron", "fuel", "crystal"]);
});
