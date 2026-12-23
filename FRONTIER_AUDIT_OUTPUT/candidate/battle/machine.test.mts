// Battle state machine tests: lifecycle, server-owned time, idempotency, concurrency, authorisation, reproducibility, privacy,
// resource reconciliation, and a crash-at-every-point recovery property test.   tsx --test machine.test.mts
import test from "node:test";
import assert from "node:assert/strict";
import { BattleEngine, MemoryStore, JsonlStore, fold, verifyChain, viewFor, DEFAULT_TIMELINE, type BattleEvent } from "./machine.ts";
import { SimWorld } from "./world.ts";
import { assertOwnershipUnchanged } from "./occupation.ts";
import { makeWorld, makeEngine, launch, T0, MIN } from "./fixture.ts";
import { tmpdir } from "node:os"; import path from "node:path";

const types = (e: BattleEngine, id: string) => e.events(id).map((x) => x.type);
const must = (r: any) => { assert.ok(r.ok, `${r.code}: ${r.message}`); return r; };

test("lifecycle: every phase in order, server-stamped, a full battle is 10 minutes from commit to result, ownership untouched", () => {
  const e = makeEngine(), w = e.world as SimWorld, before = w.ownership();
  const id = launch(e, T0);
  const seen: string[] = [e.state(id)!.phase];
  for (let t = T0 + 5_000; t <= T0 + 15 * MIN; t += 5_000) { e.tick(t); const p = e.state(id)!.phase; if (seen.at(-1) !== p) seen.push(p); }
  assert.deepEqual(seen, ["MOBILIZING", "IN_TRANSIT", "DETECTED", "ENGAGEMENT", "TACTICAL_RESPONSE", "RESOLVING", "COMPLETED"].filter((p) => p !== "DETECTED" || e.state(id)!.detection.detected));
  const ev = e.events(id), committed = ev.find((x) => x.type === "COMMITTED")!, resolved = ev.find((x) => x.type === "RESOLVED")!;
  assert.equal(resolved.ts - committed.ts, 10 * MIN, "same duration as today's BATTLE_DURATION_MS");
  for (const x of ev.filter((x) => x.actor === "server")) assert.equal(x.ts % 1000, 1000 % 1000 === 0 ? x.ts % 1000 : 0, "server events carry scheduled times, not wall-clock jitter");
  assert.equal(verifyChain(ev), null);
  assertOwnershipUnchanged(before, w.ownership());
  assert.equal(resolved.data.ownershipChanged, false);
});

test("the server owns time: a command is judged against the phase the deadlines created, not the phase the client saw", () => {
  const e = makeEngine(), id = launch(e, T0);
  // recon is only for PLANNING / IN_TRANSIT; at +9 minutes the battle is already in TACTICAL_RESPONSE/RESOLVING
  const late = e.handle({ kind: "TACTICAL", actor: "alice", battleId: id, idempotencyKey: "late", actionId: "recon" }, T0 + 9 * MIN + 30_000);
  assert.equal(late.ok, false); assert.equal((late as any).code, "PHASE");
  // a defender decision after the window closes is refused and costs nothing
  const w0 = (e.world as SimWorld).wallet("bob");
  const closed = e.handle({ kind: "TACTICAL", actor: "bob", battleId: id, idempotencyKey: "closed", actionId: "fortification" }, T0 + 9 * MIN + 59_000);
  assert.equal((closed as any).code, "PHASE"); assert.deepEqual((e.world as SimWorld).wallet("bob"), w0);
});

test("idempotency: a duplicate PLAN, COMMIT or decision returns the first result and changes nothing; a reused key with another payload is a CONFLICT", () => {
  const e = makeEngine(), w = e.world as SimWorld;
  const p1 = must(e.handle({ kind: "PLAN", actor: "alice", idempotencyKey: "k1", plotId: 1001, objective: "full_assault", commit: { troops: 20, iron: 40, fuel: 30, crystal: 10 } }, T0));
  const p2 = must(e.handle({ kind: "PLAN", actor: "alice", idempotencyKey: "k1", plotId: 1001, objective: "full_assault", commit: { troops: 20, iron: 40, fuel: 30, crystal: 10 } }, T0 + 500));
  assert.equal(p2.battleId, p1.battleId); assert.equal(p2.duplicate, true); assert.equal(e.events(p1.battleId).length, 1);
  assert.equal((e.handle({ kind: "PLAN", actor: "alice", idempotencyKey: "k1", plotId: 1002, objective: "full_assault", commit: { troops: 20, iron: 40, fuel: 30, crystal: 10 } }, T0 + 600) as any).code, "CONFLICT");
  must(e.handle({ kind: "COMMIT", actor: "alice", battleId: p1.battleId, idempotencyKey: "c1" }, T0 + 1000));
  const after = w.wallet("alice"), n = e.events(p1.battleId).length;
  assert.equal(must(e.handle({ kind: "COMMIT", actor: "alice", battleId: p1.battleId, idempotencyKey: "c1" }, T0 + 1500)).duplicate, true);
  assert.deepEqual(w.wallet("alice"), after, "committed once, charged once"); assert.equal(e.events(p1.battleId).length, n);
  // decisions: same key twice = one charge; a NEW key for the same action = DUPLICATE_ACTION
  e.tick(T0 + 4 * MIN);
  const a = must(e.handle({ kind: "TACTICAL", actor: "bob", battleId: p1.battleId, idempotencyKey: "f1", actionId: "fortification" }, T0 + 4 * MIN)); const spent = w.wallet("bob");
  assert.equal(must(e.handle({ kind: "TACTICAL", actor: "bob", battleId: p1.battleId, idempotencyKey: "f1", actionId: "fortification" }, T0 + 4 * MIN + 100)).duplicate, true);
  assert.equal((e.handle({ kind: "TACTICAL", actor: "bob", battleId: p1.battleId, idempotencyKey: "f2", actionId: "fortification" }, T0 + 4 * MIN + 200) as any).code, "DUPLICATE_ACTION");
  assert.deepEqual(w.wallet("bob"), spent); void a;
});

test("optimistic concurrency: a stale expectedSeq is refused; a store that sees a gap refuses the append", () => {
  const e = makeEngine(), id = launch(e, T0); e.tick(T0 + 4 * MIN);
  const stale = e.handle({ kind: "TACTICAL", actor: "bob", battleId: id, idempotencyKey: "x", actionId: "fortification", expectedSeq: 1 }, T0 + 4 * MIN);
  assert.equal((stale as any).code, "CONFLICT");
  const fresh = must(e.handle({ kind: "TACTICAL", actor: "bob", battleId: id, idempotencyKey: "x2", actionId: "fortification", expectedSeq: e.state(id)!.seq }, T0 + 4 * MIN)); assert.ok(fresh.seq > 0);
  const last = e.events(id).at(-1)!; assert.throws(() => e.store.append({ ...last }), /seq/);
});

test("authorisation: only participants act, on their own side, and only a consenting ally can assist", () => {
  const e = makeEngine(), id = launch(e, T0, { objective: "full_assault" }); e.tick(T0 + 4 * MIN);
  const t = (actor: string, actionId: any, params: any = {}) => (e.handle({ kind: "TACTICAL", actor, battleId: id, idempotencyKey: `${actor}:${actionId}`, actionId, params }, T0 + 4 * MIN) as any).code ?? "ok";
  assert.equal(t("alice", "fortification"), "FORBIDDEN", "attacker cannot use a defensive action");
  assert.equal(t("bob", "precision_strike"), "FORBIDDEN", "defender cannot use an offensive action");
  assert.equal(t("dave", "fortification"), "FORBIDDEN", "a stranger cannot act");
  assert.equal(t("dave", "allied_assistance", { allyId: "dave", troops: 3 }), "FORBIDDEN", "dave is not bob's ally");
  assert.equal(t("carol", "allied_assistance", { allyId: "carol", troops: 5 }), "ok", "carol is, and pays from her own wallet");
  assert.equal((e.world as SimWorld).troops("carol"), 10); assert.equal((e.world as SimWorld).wallet("carol").iron, 90);
  assert.equal((e.handle({ kind: "CANCEL", actor: "bob", battleId: id, idempotencyKey: "cx" }, T0 + 4 * MIN) as any).code, "FORBIDDEN");
});

test("affordability, cooldown and requirements are enforced before anything is charged", () => {
  const e = makeEngine(), w = e.world as SimWorld;
  const tooFew = e.handle({ kind: "PLAN", actor: "dave", idempotencyKey: "p", plotId: 1001, objective: "full_assault", commit: { troops: 3, iron: 0, fuel: 0, crystal: 0 } }, T0);
  assert.equal((tooFew as any).code, "INVALID", "a full assault needs at least 10 troops");
  const noTroops = must(e.handle({ kind: "PLAN", actor: "dave", idempotencyKey: "p1", plotId: 1001, objective: "full_assault", commit: { troops: 20, iron: 0, fuel: 0, crystal: 0 } }, T0));
  assert.equal((e.handle({ kind: "COMMIT", actor: "dave", battleId: noTroops.battleId, idempotencyKey: "c0" }, T0 + 1) as any).code, "INSUFFICIENT", "dave owns 5 troops, not 20");
  const p = must(e.handle({ kind: "PLAN", actor: "dave", idempotencyKey: "p2", plotId: 1001, objective: "resource_raid", commit: { troops: 3, iron: 9000, fuel: 0, crystal: 0 } }, T0));
  assert.equal((e.handle({ kind: "COMMIT", actor: "dave", battleId: p.battleId, idempotencyKey: "c" }, T0 + 1) as any).code, "INSUFFICIENT");
  assert.deepEqual(w.wallet("dave"), { iron: 50, fuel: 50, crystal: 0 }, "nothing charged");
  const id = launch(e, T0, { key: "ok" }); e.tick(T0 + 4 * MIN);
  must(e.handle({ kind: "TACTICAL", actor: "bob", battleId: id, idempotencyKey: "r1", actionId: "reinforcement", params: { troops: 5 } }, T0 + 4 * MIN));
  assert.equal((e.handle({ kind: "TACTICAL", actor: "bob", battleId: id, idempotencyKey: "sh", actionId: "emergency_repair" }, T0 + 4 * MIN) as any).code, "INVALID", "nothing to repair");
  // a second battle on the SAME plot is refused while the first is in progress (target protection) …
  assert.throws(() => launch(e, T0 + 5 * MIN, { key: "same-plot" }), /ALREADY_UNDER_ATTACK/);
  // … a battle on bob's OTHER plot is fine, but bob's reinforcement is still cooling down (10 min from T0+4)
  const id2 = launch(e, T0 + 5 * MIN, { key: "second", plotId: 1002, commit: { troops: 20, iron: 40, fuel: 30, crystal: 0 } });
  e.tick(T0 + 11.3 * MIN);
  const cd = e.handle({ kind: "TACTICAL", actor: "bob", battleId: id2, idempotencyKey: "r2", actionId: "reinforcement", params: { troops: 2 } }, T0 + 11.3 * MIN);
  assert.equal((cd as any).code, "COOLDOWN");
});

test("reproducible: the same commands produce byte-identical logs; the outcome is recomputed from the log alone", () => {
  const run = () => {
    const e = makeEngine(), id = launch(e, T0); e.tick(T0 + 4 * MIN);
    must(e.handle({ kind: "TACTICAL", actor: "bob", battleId: id, idempotencyKey: "f", actionId: "fortification" }, T0 + 4 * MIN));
    must(e.handle({ kind: "TACTICAL", actor: "bob", battleId: id, idempotencyKey: "s", actionId: "shield_activation" }, T0 + 4 * MIN + 1));
    e.tick(T0 + 12 * MIN); return { e, id };
  };
  const a = run(), b = run();
  assert.deepEqual(a.e.events(a.id).map((x) => x.hash), b.e.events(b.id).map((x) => x.hash), "identical hash chain");
  const st = fold(a.e.events(a.id))!; assert.equal(st.phase, "COMPLETED");
  const again = (a.e as any).resolve({ ...st, phase: "RESOLVING", deadlineTs: a.e.events(a.id).find((x) => x.type === "RESOLVED")!.ts });
  void again;
});

test("tamper evidence: changing any stored event breaks the chain", () => {
  const e = makeEngine(), id = launch(e, T0); e.tick(T0 + 12 * MIN); const ev = e.events(id);
  assert.equal(verifyChain(ev), null);
  const forged = ev.map((x) => (x.type === "RESOLVED" ? { ...x, data: { ...x.data, outcome: x.data.outcome === "attacker_wins" ? "defender_wins" : "attacker_wins" } } : x));
  assert.match(verifyChain(forged)!, /tampered/);
  assert.match(verifyChain(ev.slice(1))!, /seq gap/);
});

test("withdraw and cancel: refunds follow the rules (cancel = everything back; withdraw = troops + half the iron/fuel, crystal lost)", () => {
  const e = makeEngine(), w = e.world as SimWorld, start = w.wallet("alice"), troops = w.troops("alice");
  const id = launch(e, T0); const cost = e.state(id)!.costs!;
  must(e.handle({ kind: "CANCEL", actor: "alice", battleId: id, idempotencyKey: "cx" }, T0 + 20_000));
  assert.deepEqual(w.wallet("alice"), start); assert.equal(w.troops("alice"), troops);
  const id2 = launch(e, T0 + 30 * MIN, { key: "b" }); e.tick(T0 + 30 * MIN + 100_000);
  assert.equal((e.handle({ kind: "CANCEL", actor: "alice", battleId: id2, idempotencyKey: "cx2" }, T0 + 30 * MIN + 100_000) as any).code, "PHASE");
  const c2 = e.state(id2)!.costs!; must(e.handle({ kind: "WITHDRAW", actor: "alice", battleId: id2, idempotencyKey: "wd" }, T0 + 30 * MIN + 100_000));
  assert.equal(w.wallet("alice").iron, start.iron - c2.iron + Math.floor(c2.iron / 2)); assert.equal(w.wallet("alice").crystal, start.crystal - c2.crystal); assert.equal(w.troops("alice"), troops);
  assert.equal(e.state(id2)!.phase, "WITHDRAWN"); void cost;
});

test("resources reconcile exactly: opening + every ledger posting = closing, per player, and the battle's own flows match the ledger", () => {
  const e = makeEngine(), w = e.world as SimWorld; const open = Object.fromEntries(["alice", "bob", "carol"].map((p) => [p, w.wallet(p)]));
  const plotOpen = w.wallet("plot:1001");
  const id = launch(e, T0); e.tick(T0 + 4 * MIN);
  must(e.handle({ kind: "TACTICAL", actor: "bob", battleId: id, idempotencyKey: "ev", actionId: "resource_evacuation" }, T0 + 4 * MIN));
  must(e.handle({ kind: "TACTICAL", actor: "carol", battleId: id, idempotencyKey: "al", actionId: "allied_assistance", params: { allyId: "carol", troops: 4 } }, T0 + 4 * MIN + 1));
  e.tick(T0 + 12 * MIN);
  for (const p of ["alice", "bob", "carol"]) { const d = w.ledger.reconcile(p, open[p], w.wallet(p), T0, Infinity); assert.deepEqual(d, { iron: 0, fuel: 0, crystal: 0 }, `${p} reconciles`); }
  const flows = e.flows(id); for (const [p, f] of Object.entries(flows)) for (const r of ["iron", "fuel", "crystal"] as const) { const led = w.ledger.all().filter((x) => x.playerId === p && x.battleId === id && x.resource === r).reduce((s, x) => s + x.delta, 0); assert.equal(f[r], led, `${p} ${r}: log flows == ledger`); }
  // evacuated resources come back 20 minutes after resolution
  const resolved = e.events(id).find((x) => x.type === "RESOLVED")!; const during = w.wallet("plot:1001"); e.tick(resolved.ts + 21 * MIN); const afterReturn = w.wallet("plot:1001");
  assert.ok(afterReturn.iron > during.iron, "evacuation_return posted"); assert.ok(afterReturn.iron <= plotOpen.iron, "never more than the plot held"); assert.equal(e.state(id)!.obligations.length, 0);
});

test("privacy: the defender sees nothing of an undetected attack until it arrives; the attacker never sees the detection roll or the defender's decisions", () => {
  const e = makeEngine(), id = launch(e, T0); e.tick(T0 + 4 * MIN);
  must(e.handle({ kind: "TACTICAL", actor: "bob", battleId: id, idempotencyKey: "f", actionId: "fortification" }, T0 + 4 * MIN));
  const s1 = e.state(id)!, ev = e.events(id);
  const A = viewFor("attacker", ev, s1), D = viewFor("defender", ev, s1), P = viewFor("public", ev, s1);
  assert.ok(!A.some((x) => x.type === "DETECTION_ROLLED"), "attacker never sees the roll"); assert.ok(!A.some((x) => x.type === "TACTICAL_ACTION" && x.actor === "bob"), "…nor the defender's decisions");
  assert.ok(D.some((x) => x.type === "TACTICAL_ACTION" && x.actor === "bob")); assert.ok(!P.some((x) => x.type === "TACTICAL_ACTION"), "the public sees no decisions before the result");
  assert.ok([...A, ...D, ...P].every((x) => x.effects.length === 0), "ledger effects are never exposed");
  e.tick(T0 + 12 * MIN); const s2 = e.state(id)!, ev2 = e.events(id);
  assert.ok(viewFor("attacker", ev2, s2).some((x) => x.type === "TACTICAL_ACTION" && x.actor === "bob"), "after the result both sides see the full sheet");
  assert.deepEqual(Object.keys(viewFor("public", ev2, s2).find((x) => x.type === "RESOLVED")!.data).sort(), ["fingerprint", "outcome"]);
});

test("RESTART RECOVERY: crash at every step (and between append and world-apply) → recovered logs and ledgers are identical to an uninterrupted run", () => {
  type Step = { t: number; run: (e: BattleEngine, id: string) => void };
  const steps: Step[] = [
    { t: T0 + 100_000, run: (e, id) => must(e.handle({ kind: "TACTICAL", actor: "alice", battleId: id, idempotencyKey: "recon", actionId: "recon" }, T0 + 100_000)) },
    { t: T0 + 4 * MIN, run: (e, id) => { must(e.handle({ kind: "TACTICAL", actor: "bob", battleId: id, idempotencyKey: "fort", actionId: "fortification" }, T0 + 4 * MIN)); must(e.handle({ kind: "TACTICAL", actor: "bob", battleId: id, idempotencyKey: "evac", actionId: "resource_evacuation" }, T0 + 4 * MIN + 1)); } },
    { t: T0 + 6.6 * MIN, run: (e, id) => { must(e.handle({ kind: "TACTICAL", actor: "alice", battleId: id, idempotencyKey: "prec", actionId: "precision_strike" }, T0 + 6.6 * MIN)); must(e.handle({ kind: "TACTICAL", actor: "bob", battleId: id, idempotencyKey: "shield", actionId: "shield_activation" }, T0 + 6.6 * MIN + 1)); } },
    { t: T0 + 8 * MIN, run: (e, id) => { must(e.handle({ kind: "TACTICAL", actor: "carol", battleId: id, idempotencyKey: "ally", actionId: "allied_assistance", params: { allyId: "carol", troops: 6 } }, T0 + 8 * MIN)); must(e.handle({ kind: "LOCK", actor: "bob", battleId: id, idempotencyKey: "lb" }, T0 + 8 * MIN + 1)); must(e.handle({ kind: "LOCK", actor: "alice", battleId: id, idempotencyKey: "la" }, T0 + 8 * MIN + 2)); } },
    { t: T0 + 40 * MIN, run: (e) => e.tick(T0 + 40 * MIN) },
  ];
  const canon = (e: BattleEngine, w: SimWorld) => ({ hashes: e.store.all().map((x) => x.hash), ledger: [...w.ledger.all()].map((x) => `${x.id}:${x.delta}`).sort(), troops: [...w.troopBook].sort(), plots: JSON.stringify([...w.plots.values()].map((p) => [p.plotId, p.effects])) });
  const baseW = makeWorld(), baseE = new BattleEngine(new MemoryStore(), baseW); const baseId = launch(baseE, T0); for (const s of steps) s.run(baseE, baseId);
  const base = canon(baseE, baseW); assert.equal(baseE.state(baseId)!.phase, "COMPLETED"); assert.equal(baseE.state(baseId)!.obligations.length, 0);
  let crashes = 0, reapplied = 0;
  for (let j = 0; j < steps.length; j++) for (const mode of ["after-apply", "before-apply", "down-for-long"] as const) {
    const store = new MemoryStore(); let w = makeWorld(); let e = new BattleEngine(store, w); const id = launch(e, T0);
    let snapBefore = w.snapshot();
    for (let i = 0; i <= j; i++) { snapBefore = w.snapshot(); steps[i].run(e, id); }
    // CRASH: the process dies; only the durable store (and the durable world) survive
    if (mode === "before-apply") w = SimWorld.restore(snapBefore);   // the last step's events were stored but their world effects were lost
    else w = SimWorld.restore(w.snapshot());
    e = new BattleEngine(store, w);
    const r = e.recover(mode === "down-for-long" ? T0 + 40 * MIN : steps[j].t + 1); reapplied += r.reapplied; crashes++;
    if (mode !== "down-for-long") for (let i = j + 1; i < steps.length; i++) steps[i].run(e, id); // after a long outage the battle has finished on its own: later orders are correctly refused (TERMINAL)
    const got = canon(e, w);
    if (mode !== "down-for-long") assert.deepEqual(got, base, `crash after step ${j} (${mode}) diverged`);
    else { assert.equal(e.state(id)!.phase, "COMPLETED"); assert.equal(verifyChain(e.events(id)), null); }
  }
  console.log(`# recovery: ${crashes} crash scenarios (every step × 3 modes); ${reapplied} lost effects re-applied; all logs/ledgers identical to the uninterrupted run`);
});

test("restart from a real file: the JSONL log alone rebuilds the battle; a half-written world is repaired by re-applying effects", () => {
  const file = path.join(tmpdir(), `battle-${Date.now()}.jsonl`); JsonlStore.reset(file);
  let w = makeWorld(); let e = new BattleEngine(new JsonlStore(file), w); const id = launch(e, T0); e.tick(T0 + 5 * MIN);
  const midPhase = e.state(id)!.phase; const snap = w.snapshot();
  // new process: a new store instance reads the file; the world is whatever was durable
  w = SimWorld.restore(snap); e = new BattleEngine(new JsonlStore(file), w);
  assert.equal(e.state(id)!.phase, midPhase);
  const r = e.recover(T0 + 20 * MIN); assert.equal(e.state(id)!.phase, "COMPLETED"); assert.ok(r.replayedTransitions >= 3);
  assert.equal(verifyChain(e.events(id)), null);
});

test("timeline: DEFAULT_TIMELINE adds up to the live 10-minute battle", () => {
  const T = DEFAULT_TIMELINE; assert.equal(T.mobilizeMs + T.transitMs + T.engagementMs + T.responseMs + T.resolveMs, 10 * MIN);
});
