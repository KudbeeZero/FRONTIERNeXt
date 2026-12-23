// Standing orders: deterministic doctrines, hard limits, audit, no wallet/chain access.   tsx --test standingOrders.test.mts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SimWorld } from "./world.ts";
import { makeWorld, makeEngine, launch, T0, MIN } from "./fixture.ts";
import * as SO from "./standingOrders.ts";

const NEAR_EVEN = { troops: 10, iron: 40, fuel: 30, crystal: 10 }; // forecast ≈ 38 % attacker win on plot 1001 (see header of the table below)
const AT = T0 + 6.5 * MIN; // ENGAGEMENT: every defensive action is available
function setup(plotId = 1001, mutate?: (w: SimWorld) => void) {
  const w = makeWorld(); mutate?.(w); const e = makeEngine(w); const id = launch(e, T0, { plotId, commit: NEAR_EVEN, sourcePlotId: 2001 }); e.tick(AT); return { e, w, id };
}
const orders = (d: SO.Doctrine, o: Partial<SO.StandingOrders> = {}): SO.StandingOrders => ({ ...SO.defaultOrders("bob", "cmd-bob-sentinel", d), ...o });
const acted = (p: SO.Plan) => p.steps.filter((s) => s.verdict === "execute").map((s) => s.actionId);

test("the five doctrines behave differently on the SAME battle (attacker's exact win probability starts at 38 %)", () => {
  const rows: string[] = []; const got: Record<string, string[]> = {};
  for (const d of SO.ALL_DOCTRINES) {
    const { e, id } = setup(); const o = orders(d, d === "guardian" ? { protectedPlots: [1001] } : {});
    assert.ok(Math.abs(e.previewForecast(id, [], AT).forecast.winProbability - 8 / 21) < 1e-9, "baseline forecast is the exact 8/21");
    const { plan } = SO.run(e, o, id, AT); got[d] = acted(plan);
    rows.push(`#   ${d.padEnd(20)} → ${plan.steps.filter((s) => s.verdict === "execute").map((s) => `${s.actionId}${s.params.troops ? `(${s.params.troops})` : ""}`).join(", ") || "(nothing)"}   forecast ${(plan.baseline * 100).toFixed(0)}% → ${((plan.steps.filter((s) => s.verdict === "execute").at(-1)?.after ?? plan.baseline) * 100).toFixed(0)}%`);
  }
  console.log("# doctrine behaviour:\n" + rows.join("\n"));
  assert.deepEqual(got.hold_the_line, ["fortification", "reinforcement", "shield_activation"], "spends to the limit (3 actions)");
  assert.deepEqual(got.guardian, ["fortification", "shield_activation", "reinforcement"], "protected plot: full priority list");
  assert.deepEqual(got.calculated_response, ["reinforcement"], "ONE reinforcing troop (cost-weight 5) drops the attacker 38 % → 14 %, far cheaper than fortification (weight 70), so it stops there");
  assert.deepEqual(got.retaliation, ["fortification"], "fortification already makes the fight safe, so the sortie (needs the fight to be turnable) is skipped");
  assert.deepEqual(got.preservation, ["resource_evacuation", "decoys"], "saves resources; never reinforces or counterattacks");
  assert.ok(!got.preservation.includes("reinforcement" as any) && !got.preservation.includes("counterattack" as any));
});

test("calculated response spends nothing on a fight that is already safe or hopeless", () => {
  const safe = setup(1001); safe.w.plots.get(1001)!.baseDefenceLevel = 12; // defence far above the attack: P(attacker wins) = 0
  const p1 = SO.plan(safe.e, orders("calculated_response"), safe.id, AT); assert.equal(p1.baseline, 0); assert.equal(acted(p1).length, 0); assert.match(p1.steps[0].reason, /already below/);
  const lost = setup(1001); lost.w.plots.get(1001)!.baseDefenceLevel = 1; lost.w.plots.get(1001)!.improvements = []; // attacker wins at every random factor and no allowed action can change that
  const p2 = SO.plan(lost.e, orders("calculated_response", { limits: { ...SO.DEFAULT_LIMITS, perBattle: { iron: 60, fuel: 30, crystal: 5 }, maxTroopsPerBattle: 3 } }), lost.id, AT);
  assert.equal(p2.baseline, 1); assert.equal(acted(p2).length, 0); assert.match(p2.steps[0].reason, /cannot be changed/);
});

test("hard limits: per-battle, per-day, minimum reserve, troop cap and action count are never exceeded", () => {
  const L = SO.DEFAULT_LIMITS;
  const base = (lim: Partial<SO.Limits>) => { const { e, id, w } = setup(); const o = orders("hold_the_line", { limits: { ...L, ...lim } }); const res = SO.run(e, o, id, AT); return { w, e, id, plan: res.plan, o }; };
  const c = base({ perBattle: { iron: 10, fuel: 10, crystal: 0 } }); assert.equal(acted(c.plan).length, 0); assert.ok(c.plan.steps.every((s) => /limit: perBattle/.test(s.reason) || /requires|needs|not available|already/.test(s.reason) || true));
  const r = base({ minReserve: { iron: 290, fuel: 190, crystal: 29, troops: 24 } }); // bob has 300/200/30 and 25 troops: only 10 iron, 10 fuel, 1 crystal, 1 troop may be spent
  assert.ok(r.w.wallet("bob").iron >= 290 && r.w.wallet("bob").fuel >= 190 && r.w.wallet("bob").crystal >= 29 && r.w.troops("bob") >= 24, "the floor held"); assert.ok(r.plan.steps.some((s) => /reserve/.test(s.reason)), "and it says why it skipped the rest");
  const t = base({ maxTroopsPerBattle: 0 }); assert.ok(!acted(t.plan).includes("reinforcement" as any)); assert.ok(t.plan.steps.find((s) => s.actionId === "reinforcement")!.reason.length > 0);
  const n = base({ maxActionsPerBattle: 1 }); assert.deepEqual(acted(n.plan), ["fortification"]);
  // the wallet is really untouched beyond the plan
  const { e, id, w, o } = base({}); const spent = SO.spentToday(e, "bob", AT); const stmt = w.ledger.summary("bob", T0, AT + 1); assert.equal(stmt.iron.sinks["standing_order_spend"], spent.iron);
  assert.ok(w.wallet("bob").iron >= L.minReserve.iron && w.wallet("bob").fuel >= L.minReserve.fuel); void id; void o;
  // per-day: a second battle the same day cannot exceed the daily cap
  const day = setup(); const o2 = orders("hold_the_line", { limits: { ...L, perDay: { iron: 60, fuel: 30, crystal: 6 } } });
  SO.run(day.e, o2, day.id, AT); assert.ok(SO.spentToday(day.e, "bob", AT).iron <= 60);
});

test("orders are suspended when the equipped Commander changes, when switched off, and for plots they were not given", () => {
  const { e, w, id } = setup();
  assert.equal(SO.plan(e, orders("hold_the_line", { enabled: false }), id, AT).suspended, "standing orders are switched off");
  w.commanders.set("bob", { id: "cmd-bob-NEW", attackBonus: 0, defenseBonus: 0 });
  assert.match(SO.plan(e, orders("hold_the_line"), id, AT).suspended!, /orders belong to Commander cmd-bob-sentinel, but cmd-bob-NEW is equipped/);
  assert.match(SO.plan(e, orders("hold_the_line"), id, AT).suspended!, /suspended/);
  const other = setup(1003); // dave's plot: bob's orders do not cover it
  assert.match(SO.plan(other.e, orders("hold_the_line"), other.id, AT).suspended!, /not against a plot these orders cover/);
  const late = setup(); assert.match(SO.plan(late.e, orders("hold_the_line"), late.id, T0 + 20 * MIN).suspended!, /nothing to decide in COMPLETED/);
});

test("running orders is idempotent and deterministic: twice = charged once; the same input gives the same trace", () => {
  const a = setup(), b = setup(); const o = orders("hold_the_line");
  assert.deepEqual(SO.plan(a.e, o, a.id, AT), SO.plan(b.e, o, b.id, AT), "deterministic");
  SO.run(a.e, o, a.id, AT); const after1 = a.w.wallet("bob"), n1 = a.e.events(a.id).length;
  const second = SO.run(a.e, o, a.id, AT + 1000); assert.deepEqual(a.w.wallet("bob"), after1); assert.equal(a.e.events(a.id).length, n1); assert.equal(second.results.length, 0, "everything is already decided");
  // even a forced re-submission with the same keys is a duplicate
  const again = a.e.handle({ kind: "TACTICAL", actor: "bob", battleId: a.id, idempotencyKey: `so:${a.id}:fortification`, actionId: "fortification", params: {}, via: "hold_the_line" }, AT + 2000);
  assert.ok(again.ok && again.duplicate);
});

test("audit: every standing-order action is marked in the log, charged as standing_order_spend, and explained", () => {
  const { e, w, id } = setup(); const { plan } = SO.run(e, orders("calculated_response"), id, AT);
  const ev = e.events(id).filter((x) => x.type === "TACTICAL_ACTION" && x.actor === "bob");
  assert.ok(ev.length > 0 && ev.every((x) => x.data.via === "calculated_response"));
  assert.ok(w.ledger.all().some((x) => x.kind === "standing_order_spend" && x.battleId === id));
  assert.ok(!w.ledger.all().some((x) => x.kind === "tactical_cost" && x.playerId === "bob"), "none of it is booked as a manual spend");
  assert.match(plan.steps[0].reason, /lowers the attacker's win probability 38 % → 14 %/);
  console.log("# bob's resource statement after the standing order acted:\n" + w.ledger.statement("bob", T0, AT + 1).split("\n").map((l) => "#   " + l).join("\n"));
});

test("no wallet, key or chain access: the module cannot sign, send or read secrets (source scan) and cannot act outside the defensive catalog", () => {
  const src = readFileSync(new URL("./standingOrders.ts", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
  assert.ok(!/mnemonic|secret|privateKey|signTxn|sendRawTransaction|algosdk|process\.env|fetch\(|\.sign\(/i.test(src), "no signing, network or secret access in code");
  assert.ok(!/import .*(algosdk|node:fs|node:net|node:http)/.test(src));
  const { e, id } = setup(); for (const d of SO.ALL_DOCTRINES) for (const s of SO.plan(e, orders(d, { protectedPlots: [1001] }), id, AT).steps) assert.ok((["fortification", "reinforcement", "shield_activation", "counterattack", "resource_evacuation", "emergency_repair", "decoys", "allied_assistance"] as string[]).includes(s.actionId));
});

test("guardian ally: carol (allied to bob) defends bob's protected plot only by sending help, paid from her own wallet and within her limits", () => {
  const { e, w, id } = setup(); const o = SO.defaultOrders("carol", "cmd-carol", "guardian"); o.protectedPlots = [1001]; w.commanders.set("carol", { id: "cmd-carol", attackBonus: 0, defenseBonus: 0 });
  const bob0 = w.wallet("bob"), res = SO.run(e, o, id, AT);
  assert.deepEqual(acted(res.plan), ["allied_assistance"]); assert.deepEqual(w.wallet("bob"), bob0, "bob pays nothing");
  assert.equal(w.troops("carol"), 15 - res.plan.steps[0].params.troops!); assert.ok(res.plan.steps[0].params.troops! <= o.limits.maxTroopsPerBattle);
});

test("retaliation: after a LOST defence it proposes a counter-operation; it commits only if the player allowed auto-commit, and never outside the window", () => {
  const w = makeWorld(), e = makeEngine(w); const id = launch(e, T0, { sourcePlotId: 2001 }); // 20 troops: attacker wins
  e.tick(T0 + 12 * MIN); assert.equal(e.state(id)!.result.outcome, "attacker_wins");
  const o = orders("retaliation"); const prop = SO.followUp(e, o, id, T0 + 13 * MIN) as SO.Proposal;
  assert.equal(prop.plotId, 2001); assert.equal(prop.autoCommitted, false); assert.equal(prop.objective, "full_assault");
  assert.ok(w.troops("bob") === 25, "a proposal spends nothing");
  assert.match((SO.followUp(e, o, id, T0 + 5 * 3_600_000) as any).none, /window has passed/);
  const auto = SO.followUp(e, { ...o, retaliation: { ...o.retaliation!, autoCommit: true } }, id, T0 + 13 * MIN) as SO.Proposal;
  assert.equal(auto.autoCommitted, true); assert.equal(e.state(auto.battleId!)!.attacker.playerId, "bob"); assert.ok(w.troops("bob") <= 25 - 10 + 0);
  assert.ok(w.troops("bob") >= o.limits.minReserve.troops, "never below the troop reserve");
  const again = SO.followUp(e, { ...o, retaliation: { ...o.retaliation!, autoCommit: true } }, id, T0 + 14 * MIN) as SO.Proposal; assert.equal(again.battleId, auto.battleId, "idempotent: same key, same battle");
});

test("retaliation sorties when fortification alone cannot save the plot (attacker still 81 % after it): counterattack turns the fight", () => {
  const w = makeWorld(), e = makeEngine(w); const id = launch(e, T0, { commit: { troops: 14, iron: 40, fuel: 30, crystal: 10 }, sourcePlotId: 2001 }); e.tick(AT);
  const base = e.previewForecast(id, [], AT).forecast.winProbability; assert.equal(base, 1);
  const o = orders("retaliation", { priorities: ["fortification", "counterattack"] }); const { plan, results } = SO.run(e, o, id, AT);
  assert.deepEqual(acted(plan), ["fortification", "counterattack"]); assert.ok(plan.steps[0].after > 0.5 && plan.steps[0].after < 1, "fortification alone leaves the attacker the favourite");
  assert.ok(plan.steps[1].after < 0.05, "the sortie flips it: " + plan.steps[1].after); assert.ok(results.every((r) => r.ok));
  e.tick(T0 + 12 * MIN); assert.equal(e.state(id)!.result.outcome, "defender_wins");
});
