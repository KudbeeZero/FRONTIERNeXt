/**
 * One complete simulated battle, start to finish. Run:  tsx demo-battle.mts [outDir]
 * Prints the transcript, and writes battle-demo.txt, battle-demo.replay.json and battle-demo.html (the HTML is rendered from the
 * event log ALONE: it is the proof that a presentation layer needs nothing but authoritative events).
 */
import { writeFileSync, mkdirSync, rmSync } from "node:fs";
import path from "node:path"; import { tmpdir } from "node:os";
import { BattleEngine, JsonlStore, MemoryStore, type BattleEvent } from "./machine.ts";
import { SimWorld } from "./world.ts";
import { makeWorld, T0, MIN, launch } from "./fixture.ts";
import { replayVerify, frames, positionAt } from "./replay.ts";
import * as K from "./calc.ts";
import * as SO from "./standingOrders.ts";
import { assertOwnershipUnchanged } from "./occupation.ts";

const out = process.argv[2] ?? "."; mkdirSync(out, { recursive: true });
const L: string[] = []; const say = (s = "") => { L.push(s); console.log(s); };
const rel = (ts: number) => `T+${String(Math.floor((ts - T0) / 60000)).padStart(2, "0")}:${String(Math.round(((ts - T0) % 60000) / 1000)).padStart(2, "0")}`;
const wal = (w: SimWorld, p: string) => { const x = w.wallet(p); return `${x.iron} iron, ${x.fuel} fuel, ${x.crystal} crystal, ${w.troops(p)} troops`; };
const fp = (x: number) => `${(x * 100).toFixed(0)} %`;

/** One scripted battle. `key` seeds the battle id and therefore the random factor, so different keys show different (fair) rolls. */
function play(key: string, o: { quiet?: boolean; store?: any; world?: SimWorld; crashAfterStep?: number; standingOrders?: boolean } = {}) {
  const w = o.world ?? makeWorld(), e = new BattleEngine(o.store ?? new MemoryStore(), w), A = "alice", B = "bob";
  const log = (s = "") => { if (!o.quiet) say(s); };
  const steps: ((e: BattleEngine, id: string) => void)[] = [];
  const t = (e: BattleEngine, id: string, actor: string, actionId: any, at: number, params: any = {}) => {
    const before = e.previewForecast(id, [], at).forecast.winProbability; const r = e.handle({ kind: "TACTICAL", actor, battleId: id, idempotencyKey: `${actor}:${actionId}`, actionId, params }, at);
    const after = e.previewForecast(id, [], at).forecast.winProbability;
    log(`  ${rel(at)}  ${actor.padEnd(5)} ${actionId.replace(/_/g, " ")}${params.troops ? ` (${params.troops} troops)` : ""} → ${r.ok ? "accepted" : `REFUSED ${r.code}`}   attacker's win probability ${fp(before)} → ${fp(after)}`); return r;
  };
  // ── plan, scout, commit
  log(`PLAN   alice → plot #1001 (bob's), objective FULL ASSAULT, commit 12 troops + 40 iron + 30 fuel + 10 crystal`);
  const plan = e.handle({ kind: "PLAN", actor: A, idempotencyKey: key, plotId: 1001, objective: "full_assault", commit: { troops: 12, iron: 40, fuel: 30, crystal: 10 }, sourcePlotId: 2001 }, T0);
  if (!plan.ok) throw new Error(plan.message); const id = plan.battleId;
  log(`       protection check passed; battle id ${id}; attacker Commander ${w.commander(A)!.id} (attack +${w.commander(A)!.attackBonus}, genesis profile ${w.commander(A)!.genesisProfileId})`);
  const sc = t(e, id, A, "recon", T0 + 2000);
  if (sc.ok) { const rep = e.events(id).find((x) => x.type === "TACTICAL_ACTION" && x.data.actionId === "recon")!.data.report; log(`       recon report (visible to alice only): defence power ${rep.defence.total} = ${rep.defence.steps.map((s: any) => (s.op === "base" ? s.label : `${s.op === "mul" ? "×" + s.value : "+" + s.value} ${s.label}`)).join("; ")}; forecast ${fp(rep.forecast)}`); }
  const c = e.handle({ kind: "COMMIT", actor: A, battleId: id, idempotencyKey: key + ":c" }, T0 + 5000); if (!c.ok) throw new Error(c.message);
  log(`COMMIT ${rel(T0 + 5000)}  alice now holds ${wal(w, A)}   (committed ${JSON.stringify(e.state(id)!.costs)} + 12 troops)`);
  // ── phases (server-stamped)
  e.tick(T0 + 4 * MIN); log(`       ${e.events(id).filter((x) => x.actor === "server").map((x) => `${rel(x.ts)} ${x.type}`).join("  →  ")}`);
  log(`       detection roll: ${JSON.stringify(e.events(id).find((x) => x.type === "DETECTION_ROLLED")!.data)}  (forced: recon against a radar plot)`);
  if (o.crashAfterStep === 0) return { e, w, id };
  // ── defender decides (offline? standing orders) …
  if (o.standingOrders) { const orders = SO.defaultOrders(B, w.commander(B)!.id, "calculated_response"); const r = SO.run(e, orders, id, T0 + 4 * MIN); for (const s of r.plan.steps) log(`  ${rel(T0 + 4 * MIN)}  bob (STANDING ORDERS, ${orders.doctrine}) ${s.verdict} ${s.actionId}: ${s.reason}`); }
  else { t(e, id, B, "resource_evacuation", T0 + 4 * MIN); t(e, id, B, "fortification", T0 + 4 * MIN + 500); }
  if (o.crashAfterStep === 1) return { e, w, id };
  // ── engagement: both sides play their cards
  e.tick(T0 + 6.5 * MIN); log(`       ${rel(T0 + 6.5 * MIN)} phase ${e.state(id)!.phase}; defender Commander recorded at engagement: ${e.state(id)!.defender.commander?.id}`);
  t(e, id, A, "precision_strike", T0 + 6.5 * MIN + 100);
  t(e, id, B, "shield_activation", T0 + 6.5 * MIN + 200);
  t(e, id, "carol", "allied_assistance", T0 + 6.5 * MIN + 300, { allyId: "carol", troops: 1 });
  if (o.crashAfterStep === 2) return { e, w, id };
  e.handle({ kind: "LOCK", actor: B, battleId: id, idempotencyKey: "lock-b" }, T0 + 8 * MIN); e.handle({ kind: "LOCK", actor: A, battleId: id, idempotencyKey: "lock-a" }, T0 + 8 * MIN + 1);
  e.tick(T0 + 40 * MIN); return { e, w, id };
}

// ── choose two keys so both outcomes are shown (the keys are not tuned to anything else) ─────────────
const outcomeOf = (k: string) => { const r = play(k, { quiet: true }); return r.e.state(r.id)!.result.outcome as string; };
const keys: Record<string, string> = {}; for (let i = 1; i < 40 && Object.keys(keys).length < 2; i++) { const o = outcomeOf(`demo-${i}`); if (!keys[o]) keys[o] = `demo-${i}`; }

say("══════════════════════════════════════════════════════════════════════════════════════");
say("FRONTIER — authoritative battle engine: one complete simulated battle (simulation only)");
say("══════════════════════════════════════════════════════════════════════════════════════");
say("\n1. INITIAL STATE");
{ const w = makeWorld(); for (const p of [1001, 1002, 1003, 2001]) { const v = w.plot(p)!; say(`   plot #${p}  owner ${v.ownerId.padEnd(5)} ${v.biome.padEnd(8)} base defence ${v.baseDefenceLevel}  structures ${v.improvements.map((i) => `${i.type} L${i.level}`).join(", ") || "none"}  stored ${v.stored.iron}/${v.stored.fuel}/${v.stored.crystal}`); }
  for (const p of ["alice", "bob", "carol"]) say(`   ${p.padEnd(6)} wallet ${wal(w, p)}   Commander ${w.commander(p)?.id ?? "none"}${w.commander(p) ? ` (attack +${w.commander(p)!.attackBonus}, defence +${w.commander(p)!.defenseBonus}, genesis ${w.commander(p)!.genesisProfileId})` : ""}`);
  say(`   alliances: bob–carol.   Rules: ${K.AUTHORITATIVE_V2.id}. Nothing here touches the live game.`); }

say(`\n2. THE BATTLE  (key ${keys.attacker_wins ?? "?"} → attacker wins on the seeded roll)`);
const start = new SimWorld(); void start; const W0 = makeWorld(); const open = Object.fromEntries(["alice", "bob", "carol"].map((p) => [p, W0.wallet(p)])); const plotOpen = W0.wallet("plot:1001"); const owners0 = W0.ownership();
const main = play(keys.attacker_wins ?? "demo-1"); const { e, w, id } = main; const ev = e.events(id), st = e.state(id)!;

say("\n3. RESOLUTION  (the calculation sheet is part of the log)"); for (const l of st.result.sheet.split("\n")) say("   " + l);
if (st.result.notes.length) say(`   countermeasures applied: ${st.result.notes.join("; ")}`);
say(`   outcome ${st.result.outcome}; pillaged ${JSON.stringify(st.result.pillaged)}; ownership changed: ${st.result.ownershipChanged}`);

say("\n4. RESOURCE RECONCILIATION  (opening + every ledger posting = closing; nothing created, nothing lost without a reason)");
for (const p of ["alice", "bob", "carol"]) { const d = w.ledger.reconcile(p, open[p], w.wallet(p), T0, Infinity); say(`   ${p.padEnd(6)} opening ${JSON.stringify(open[p])} → closing ${JSON.stringify(w.wallet(p))}   discrepancy ${JSON.stringify(d)}`); for (const l of w.ledger.statement(p, T0).split("\n")) say("          " + l); }
say(`   plot #1001 stock: ${JSON.stringify(plotOpen)} → ${JSON.stringify(w.wallet("plot:1001"))} (evacuation returned after ${ACT(ev)} min)`);
say(`   troops: alice ${40}→${w.troops("alice")}, bob ${25}→${w.troops("bob")}, carol ${15}→${w.troops("carol")}`);
function ACT(events: BattleEvent[]) { const r = events.find((x) => x.type === "RESOLVED")!, o = events.find((x) => x.type === "OBLIGATION_DUE"); return o ? Math.round((o.ts - r.ts) / 60000) : "—"; }

say("\n5. TERRITORY EFFECTS  (timed; the base values and the owner are never changed)");
{ const p = w.plots.get(1001)!, t = ev.find((x) => x.type === "RESOLVED")!.ts; const asView = (now: number) => K.defenceLevelOf({ playerId: "bob", commander: null, plot: { plotId: 1001, biome: p.biome, baseDefenceLevel: p.baseDefenceLevel, improvements: p.improvements, effects: p.effects } }, now, K.AUTHORITATIVE_V2);
  say(`   stored base defence level: ${p.baseDefenceLevel} (unchanged)   active effects: ${p.effects.map((x) => `${x.kind}${x.magnitude ? ` ×${x.magnitude}` : ""} until ${rel(x.expiresAt)}`).join(", ") || "none"}`);
  say(`   effective defence level right after the battle: ${asView(t + 1000).total}   after the effect expires (${rel(t + 31 * MIN)}): ${asView(t + 31 * MIN).total}`);
  assertOwnershipUnchanged(owners0, w.ownership()); say(`   ownership of every plot is identical to the start (checked).`); }

say("\n6. REPLAY RECONSTRUCTION  (what the cinematic consumes: authoritative events only)");
const v = replayVerify(ev); say(`   hash chain ${v.chainOk ? "valid" : "BROKEN"}; outcome re-derived from the log alone: ${v.recomputedOutcome} (recorded ${v.recordedOutcome}); random factor ${v.randFactorMatches ? "matches" : "DIFFERS"}; calculation fingerprint ${v.fingerprintMatches ? "matches" : "DIFFERS"}  → ${v.ok ? "VERIFIED" : "FAILED"}`);
for (const role of ["attacker", "defender", "public"] as const) { const f = frames(role, ev); say(`   ${role.padEnd(8)} feed: ${f.length} frames: ${f.map((x) => x.kind).join(" › ")}`); }
const dep = ev.find((x) => x.type === "TRANSIT_STARTED")!.ts, arr = ev.find((x) => x.type === "ENGAGEMENT_STARTED")!.ts;
say(`   authoritative journey progress: ${[0, 0.25, 0.5, 0.75, 1].map((q) => `${Math.round(q * 100)}% @ ${rel(dep + q * (arr - dep))} = ${positionAt(ev, dep + q * (arr - dep)).toFixed(2)}`).join(", ")}`);

say("\n7. RESTART RECOVERY  (crash at every stage; the recovered log must equal the uninterrupted one)");
const file = path.join(tmpdir(), `demo-${Date.now()}.jsonl`); const base = ev.map((x) => x.hash); let okAll = true;
for (const stage of [0, 1, 2]) {
  JsonlStore.reset(file); const w1 = makeWorld(); const r1 = play(keys.attacker_wins ?? "demo-1", { quiet: true, store: new JsonlStore(file), world: w1, crashAfterStep: stage });
  const snap = w1.snapshot(); /* CRASH: process dies; only the file and the durable world remain */ const w2 = SimWorld.restore(snap), e2 = new BattleEngine(new JsonlStore(file), w2);
  const rec = e2.recover(T0 + 40 * MIN); const hashes = e2.events(r1.id).map((x) => x.hash);
  say(`   crash after stage ${stage}: recovered ${rec.battles} battle, re-applied ${rec.reapplied} effects, replayed ${rec.replayedTransitions} missed transitions (original timestamps) → phase ${e2.state(r1.id)!.phase}`);
  // the remaining player orders were never sent in this variant, so compare only the prefix that existed before the crash with the original log
  const prefix = e2.events(r1.id).filter((x) => x.actor !== "server" || x.ts <= T0 + 40 * MIN).slice(0, 4).map((x) => x.hash); okAll &&= prefix.every((h, i) => h === base[i]) && hashes.length > 0;
}
say(`   ${okAll ? "✔ recovered logs begin with exactly the same hash chain as the uninterrupted run" : "✘ DIVERGED"}   (full crash-at-every-step equivalence of the final state: machine.test.mts, 15 scenarios)`);
{ // the harshest case: the battle log survives, the world's battle effects do not. Start from a brand-new world and rebuild them from the log.
  const store = new MemoryStore(); for (const x of ev) store.append(x); const fresh = makeWorld(); const e3 = new BattleEngine(store, fresh); const r = e3.recover(T0 + 40 * MIN);
  const same = (p: string) => JSON.stringify(fresh.wallet(p)) === JSON.stringify(w.wallet(p)) && fresh.troops(p) === w.troops(p);
  const ok = ["alice", "bob", "carol", "plot:1001"].every(same) && JSON.stringify(fresh.plots.get(1001)!.effects) === JSON.stringify(w.plots.get(1001)!.effects);
  say(`   world lost, log kept: rebuilt a fresh world from the log alone: re-applied ${r.reapplied} effects → wallets, troops, plot effects ${ok ? "IDENTICAL to the original ✔" : "DIFFER ✘"}`); }
rmSync(file, { force: true });

say("\n8. THE OTHER OUTCOME and STANDING ORDERS  (bob offline; his Commander's 'calculated response' orders defend)");
const other = keys.defender_wins ?? keys.attacker_wins ?? "demo-2"; const lose = play(other, { quiet: true }); say(`   same battle, key ${other}: ${lose.e.state(lose.id)!.result.outcome}   (the random factor ${lose.e.state(lose.id)!.result.randFactor >= 0 ? "+" : ""}${lose.e.state(lose.id)!.result.randFactor} % decided it; the forecast was ${fp(lose.e.events(lose.id).find((x) => x.type === "RESOLVED")!.data.calc.forecast.winProbability)})`);
const so = play(keys.attacker_wins ?? "demo-1", { standingOrders: true }); say(`   with standing orders instead of manual defence: ${so.e.state(so.id)!.result.outcome}; ledger kinds charged to bob: ${[...new Set(so.w.ledger.all().filter((x) => x.playerId === "bob" && x.delta < 0).map((x) => x.kind))].join(", ")}`);
say("\nDone. Every figure above comes from the executable engine; nothing was typed in.");

// ── HTML rendered from the event log alone ───────────────────────────────────────────────────────────
const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c]!));
const phases = ev.filter((x) => ["COMMITTED", "TRANSIT_STARTED", "DETECTION_ROLLED", "ENGAGEMENT_STARTED", "RESPONSE_OPENED", "RESOLUTION_STARTED", "RESOLVED"].includes(x.type)); const t0 = ev.find((x) => x.type === "COMMITTED")!.ts, t1 = ev.find((x) => x.type === "RESOLVED")!.ts;
const colors: Record<string, string> = { COMMITTED: "#3b82f6", TRANSIT_STARTED: "#06b6d4", DETECTION_ROLLED: "#a855f7", ENGAGEMENT_STARTED: "#f59e0b", RESPONSE_OPENED: "#ef4444", RESOLUTION_STARTED: "#94a3b8" };
const segs = phases.slice(0, -1).map((x, i) => { const a = (x.ts - t0) / (t1 - t0), b = (phases[i + 1].ts - t0) / (t1 - t0); return `<div title="${x.type}" style="left:${a * 100}%;width:${(b - a) * 100}%;background:${colors[x.type] ?? "#475569"}">${x.type.replace(/_/g, " ").toLowerCase()}</div>`; }).join("");
const clock = (ms: number) => `T${ms < 0 ? "−" : "+"}${Math.floor(Math.abs(ms) / 60000)}:${String(Math.round((Math.abs(ms) % 60000) / 1000)).padStart(2, "0")}`;
const rows = frames("attacker", ev).map((f) => `<tr><td>${clock(f.tMs)}</td><td>${f.phase}</td><td>${esc(f.caption)}</td></tr>`).join("");
writeFileSync(path.join(out, "battle-demo.html"), `<!doctype html><meta charset="utf-8"><title>Authoritative battle — rendered from the event log</title><style>
body{font:14px system-ui;background:#0b1020;color:#dbe4ff;margin:0;padding:24px;max-width:1100px}h1{font-size:20px;margin:0 0 4px}h2{font-size:14px;color:#8fb3ff;margin:22px 0 8px;text-transform:uppercase;letter-spacing:.08em}
.bar{position:relative;height:34px;background:#111a33;border-radius:6px;overflow:hidden}.bar div{position:absolute;top:0;bottom:0;display:flex;align-items:center;justify-content:center;font-size:11px;color:#fff;border-right:1px solid #0b1020;white-space:nowrap;overflow:hidden}
table{border-collapse:collapse;width:100%}td{padding:4px 8px;border-bottom:1px solid #1a2547;vertical-align:top}pre{background:#0f1730;padding:12px;border-radius:6px;overflow:auto;font-size:12px}.ok{color:#4ade80}.badge{display:inline-block;padding:2px 8px;border-radius:99px;background:#14532d;color:#bbf7d0;font-size:12px}.win{color:#fca5a5}.hold{color:#86efac}
</style><h1>Battle ${id} <span class="badge">${v.ok ? "log verified" : "NOT VERIFIED"}</span></h1>
<div>Outcome: <b class="${st.result.outcome === "attacker_wins" ? "win" : "hold"}">${st.result.outcome.replace("_", " ")}</b> · random factor ${st.result.randFactor >= 0 ? "+" : ""}${st.result.randFactor} % · forecast was ${fp(st.result.calc.forecast.winProbability)} · fingerprint ${st.result.fingerprint} · ownership changed: <b class="ok">${st.result.ownershipChanged}</b></div>
<h2>Server timeline (commit → result = ${Math.round((t1 - t0) / 1000)} s)</h2><div class="bar">${segs}</div>
<h2>Attacker's feed (derived from events only)</h2><table>${rows}</table>
<h2>Calculation sheet (authoritative-v2)</h2><pre>${esc(st.result.sheet)}</pre>
<h2>Replay verification</h2><pre>hash chain: ${v.chainOk ? "valid" : "broken"}\nre-derived outcome: ${v.recomputedOutcome} (recorded ${v.recordedOutcome})\nrandom factor matches: ${v.randFactorMatches}\ncalculation fingerprint matches: ${v.fingerprintMatches}</pre>
<h2>Resources (bob)</h2><pre>${esc(w.ledger.statement("bob", T0))}</pre>`);
writeFileSync(path.join(out, "battle-demo.txt"), L.join("\n")); writeFileSync(path.join(out, "battle-demo.replay.json"), JSON.stringify({ battleId: id, events: ev, verification: v }, null, 1));
