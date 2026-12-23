// AI civilization rules: executable tests (node:test via tsx).
// World = an isolated COPY of the current (imbalanced) game world when LAB_DB is set; otherwise a synthetic sphere.
//   LAB_PORT=5599 LAB_PW_FILE=<file> LAB_DB=frontier_sprint_xxxxxxxx  tsx --test aiCivilization.test.mts
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { PlotGrid, sphereDistance } from "./aiSpatial.ts";
import * as E from "./aiExpansion.ts";
import * as C from "./aiCivilization.ts";

const require = createRequire("C:/Users/domin/Downloads/testLM/FRONTIERNeXt/artifacts/frontier-al/package.json");
const hashNum = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h; };
type P = E.AiPlot & { ownerType?: string | null };
const BEHAVIOR: Record<string, E.Behavior> = { "NEXUS-7": "expansionist", KRONOS: "defensive", VANGUARD: "raider", SPECTRE: "economic" };
const NAMES = Object.keys(BEHAVIOR);

async function loadWorld(): Promise<{ plots: P[]; source: string; resources: Record<string, C.Resources> }> {
  const resources: Record<string, C.Resources> = Object.fromEntries(NAMES.map((n) => [n, { iron: 150, fuel: 100 }]));
  if (process.env.LAB_DB && /^frontier_sprint_[0-9a-f]{8}$/.test(process.env.LAB_DB)) {
    const { Client } = require("pg");
    const c = new Client({ host: "127.0.0.1", port: Number(process.env.LAB_PORT), user: "postgres", password: readFileSync(process.env.LAB_PW_FILE!, "utf8").trim(), database: process.env.LAB_DB });
    await c.connect();
    const rows = (await c.query(`select p.id, p.plot_id as "plotId", coalesce(o.name, p.owner_id) as "ownerId", p.owner_type as "ownerType", p.lat, p.lng, p.biome, p.purchase_price_algo as price, p.richness, p.defense_level as "defenseLevel" from parcels p left join players o on o.id = p.owner_id and o.is_ai order by p.plot_id`)).rows;
    for (const r of (await c.query(`select name, iron, fuel from players where is_ai`)).rows) resources[r.name] = { iron: r.iron, fuel: r.fuel };
    await c.end();
    return { plots: rows.map((r: any) => ({ id: r.id, plotId: r.plotId, ownerId: r.ownerId, ownerType: r.ownerType, lat: r.lat, lng: r.lng, biome: r.biome, purchasePriceAlgo: r.price == null ? null : Number(r.price), richness: r.richness, defenseLevel: r.defenseLevel })), source: "COPY of the current imbalanced world", resources };
  }
  const N = 21000, plots: P[] = [];
  for (let i = 0; i < N; i++) { const h = hashNum(`p${i}`); plots.push({ id: `p${i}`, plotId: i + 1, ownerId: null, lat: (Math.asin(2 * (i + 0.5) / N - 1) * 180) / Math.PI, lng: (((i * 137.50776405) % 360) + 360) % 360 - 180, biome: h % 100 < 6 ? "water" : "plains", purchasePriceAlgo: 0.1, richness: 40 + (h % 60), defenseLevel: 1 }); }
  for (const [n, id] of Object.entries(C.HOMELAND_PLOT_ID)) { const p = plots.find((q) => q.plotId === id)!; p.ownerId = n; p.purchasePriceAlgo = null; p.ownerType = "ai"; }
  return { plots, source: "synthetic sphere", resources };
}
const world = await loadWorld();
const clone = () => world.plots.map((p) => ({ ...p }));
const homeOf = (plots: P[], n: string) => plots.find((p) => p.plotId === C.HOMELAND_PLOT_ID[n])!;
const count = (plots: P[], n: string) => plots.filter((p) => p.ownerId === n).length;
console.log(`# world: ${world.source} | plots ${world.plots.length} | owned ${NAMES.map((n) => `${n}=${count(world.plots, n)}`).join(" ")} | never-owned land ${world.plots.filter(C.isNeverOwned).length}`);

test("recovery: nearest SUITABLE never-owned plot to the homeland (exhaustively checked), deterministic, owned land untouched", () => {
  const plots = clone(), grid = new PlotGrid(plots), snapshot = JSON.stringify(plots.map((p) => p.ownerId));
  const picks: P[] = [];
  for (const n of NAMES) {
    const home = homeOf(plots, n);
    const plan = C.planRecovery({ faction: n, ownedCount: 0, now: 1e9, pastRecoveries: [], homeland: home, grid });
    assert.ok(plan.ok, `${n}: ${(plan as any).reason}`); if (!plan.ok) continue;
    assert.ok(C.isNeverOwned(plan.plot), "never-owned land only"); assert.equal(plan.plot.ownerId, null);
    assert.ok(!plan.marginal && plan.richness >= C.POLICY.recovery.minRichness && plan.openNeighbours >= C.POLICY.recovery.minOpenNeighbours, `${n} site is suitable`);
    const d = (p: P) => sphereDistance(home.lat, home.lng, p.lat, p.lng);
    const nearerSuitable = plots.filter((p) => C.isNeverOwned(p) && d(p) < d(plan.plot) && p.richness >= C.POLICY.recovery.minRichness && C.openNeighbours(p, grid) >= C.POLICY.recovery.minOpenNeighbours);
    assert.equal(nearerSuitable.length, 0, `${n}: a nearer suitable plot exists`);
    const again = C.planRecovery({ faction: n, ownedCount: 0, now: 1e9, pastRecoveries: [], homeland: home, grid }); assert.ok(again.ok && again.plot.id === plan.plot.id, "deterministic");
    picks.push(plan.plot);
    console.log(`#   ${n.padEnd(8)} → plot #${plan.plot.plotId} (${((plan.distanceToHome * 180) / Math.PI).toFixed(1)}° from home, richness ${plan.richness}, ${plan.openNeighbours} open neighbours)`);
  }
  assert.equal(new Set(picks.map((p) => p.id)).size, 4, "four different sites");
  assert.equal(JSON.stringify(plots.map((p) => p.ownerId)), snapshot, "no ownership changed by planning");
});

test("recovery gating: holds territory / cooldown / 24 h limit / no land / no homeland each refuse with a reason", () => {
  const plots = clone(), grid = new PlotGrid(plots), home = homeOf(plots, "KRONOS"), R = C.POLICY.recovery, now = 10 * R.windowMs;
  const plan = (o: Partial<C.RecoveryInput>) => C.planRecovery({ faction: "KRONOS", ownedCount: 0, now, pastRecoveries: [], homeland: home, grid, ...o });
  assert.match((plan({ ownedCount: 1 }) as any).reason, /still holds territory/);
  assert.match((plan({ pastRecoveries: [now - 10 * 60_000] }) as any).reason, /cooldown \(20 min left\)/);
  assert.ok(plan({ pastRecoveries: [now - R.cooldownMs - 1] }).ok, "cooldown over → allowed");
  const three = [now - 20 * 3_600_000, now - 10 * 3_600_000, now - 2 * 3_600_000]; assert.match((plan({ pastRecoveries: three }) as any).reason, /limit reached/);
  assert.ok(plan({ pastRecoveries: [now - 25 * 3_600_000, now - 26 * 3_600_000, now - 27 * 3_600_000] }).ok, "old recoveries age out of the window");
  assert.match((plan({ homeland: null }) as any).reason, /no homeland/);
  const full = plots.map((p) => ({ ...p, ownerId: p.biome === "water" ? null : "x", purchasePriceAlgo: null })); assert.match((C.planRecovery({ faction: "KRONOS", ownedCount: 0, now, pastRecoveries: [], homeland: home, grid: new PlotGrid(full) }) as any).reason, /no never-owned land/);
});

test("recovery on poor land: falls back to the nearest free plot and says so (marginal), never to owned land", () => {
  const plots = clone(), home = homeOf(plots, "VANGUARD");
  for (const p of plots) if (C.isNeverOwned(p) && sphereDistance(home.lat, home.lng, p.lat, p.lng) < 0.8) p.richness = 40; // everything near home is poor
  const plan = C.planRecovery({ faction: "VANGUARD", ownedCount: 0, now: 1e9, pastRecoveries: [], homeland: home, grid: new PlotGrid(plots) });
  assert.ok(plan.ok && plan.marginal, "marginal flagged"); if (plan.ok) { assert.ok(C.isNeverOwned(plan.plot)); assert.match(C.recoveryEventText("VANGUARD", plan), /^\[RECOVERY\] VANGUARD re-established itself on never-owned plot #\d+ .*marginal site/); }
});

test("protection: AI cannot eliminate another AI's last plot, nor a faction inside its recovery shield; players are not affected", () => {
  const now = 5_000_000, ai = { ownerId: "k", ownerType: "ai" }, human = { ownerId: "h", ownerType: "player" };
  const st = (counts: [string, number][], rec: [string, number][] = []): C.ProtectionState => ({ now, plotCount: new Map(counts), recoveredAt: new Map(rec) });
  assert.deepEqual(C.aiMayAttack(ai, st([["k", 1]])), { ok: false, reason: "LAST_PLOT" });
  assert.deepEqual(C.aiMayAttack(ai, st([["k", 2]])), { ok: true });
  assert.deepEqual(C.aiMayAttack(ai, st([["k", 9]], [["k", now - 60_000]])), { ok: false, reason: "RECOVERY_SHIELD" }, "shield even with several plots");
  assert.deepEqual(C.aiMayAttack(ai, st([["k", 9]], [["k", now - C.POLICY.recovery.shieldMs - 1]])), { ok: true }, "shield expires");
  assert.deepEqual(C.aiMayAttack(human, st([["h", 1]])), { ok: true }, "player land follows the game's own rules");
  assert.deepEqual(C.aiMayAttack({ ownerId: null, ownerType: null }, st([])), { ok: true });
});

test("budgets: expansion costs resources and is capped by land share; building always leaves one attack in reserve; refused builds back off", () => {
  assert.deepEqual(C.mayExpand({ iron: 10, fuel: 5 }, 10), { ok: true });
  assert.match(C.mayExpand({ iron: 9, fuel: 5 }, 10).reason!, /afford/); assert.match(C.mayExpand({ iron: 1e6, fuel: 1e6 }, 0.25 * 21000).reason!, /share cap/);
  const owned: P[] = [{ id: "a", plotId: 1, ownerId: "k", lat: 0, lng: 0, biome: "plains", purchasePriceAlgo: null, richness: 50, defenseLevel: 1 }, { id: "b", plotId: 2, ownerId: "k", lat: 0, lng: 1, biome: "plains", purchasePriceAlgo: null, richness: 90, defenseLevel: 4 }];
  const led = new C.BuildLedger();
  // the real KRONOS failure: 150 iron / 100 fuel fortified down to 0 and could never afford a 30/20 strike
  assert.equal(C.chooseBuild("defensive", owned, { iron: 79, fuel: 100 }, led, 0), null, "79 iron: defense (50) would leave 29 < the 30 strike reserve");
  assert.deepEqual(C.chooseBuild("defensive", owned, { iron: 80, fuel: 45 }, led, 0), { parcelId: "a", plotId: 1, type: "defense" }, "80/45 leaves exactly one strike; weakest plot first");
  for (const [b, type] of [["defensive", "defense"], ["economic", "yield"], ["expansionist", "yield"], ["raider", "yield"]] as const) assert.equal(C.chooseBuild(b, owned, { iron: 500, fuel: 500 }, new C.BuildLedger(), 0)!.type, type, b);
  assert.equal(C.chooseBuild("economic", owned, { iron: 500, fuel: 500 }, new C.BuildLedger(), 0)!.parcelId, "b", "production goes on the richest plot");
  led.refuse("a", "defense", 0); assert.equal(C.chooseBuild("defensive", owned, { iron: 500, fuel: 500 }, led, 1)!.parcelId, "b", "refused (plot,type) skipped"); assert.equal(C.chooseBuild("defensive", owned, { iron: 500, fuel: 500 }, led, C.POLICY.failedBuildBackoffMs + 1)!.parcelId, "a", "…until the back-off ends");
  const maxed = owned.map((p) => ({ ...p, defenseLevel: C.MAX_DEFENSE_BUILT })); assert.equal(C.chooseBuild("defensive", maxed, { iron: 500, fuel: 500 }, new C.BuildLedger(), 0)!.type, "bunker", "defence capped → next preference");
});

test("personalities: all four can expand, build, attack and (when empty) recover — but in different orders", () => {
  for (const b of Object.values(BEHAVIOR)) { const plan = C.turnPlan(b, 5); for (const s of ["attack", "expand", "build"]) assert.ok(plan.includes(s as C.Step), `${b} can ${s}`); assert.deepEqual(C.turnPlan(b, 0), ["recover"]); assert.ok(E.canExpand(b)); }
  const orders = new Set(Object.values(BEHAVIOR).map((b) => C.turnPlan(b, 5).join(">")));
  assert.equal(orders.size, 2, "growers (expand before building) vs investors (build before expanding); personalities also differ in attack targets, expansion targets and build preferences");
  assert.deepEqual(C.turnPlan("economic", 5), ["attack", "build", "expand"]); assert.deepEqual(C.turnPlan("defensive", 5), ["attack", "build", "expand"]);
  assert.deepEqual(C.turnPlan("expansionist", 5), ["attack", "expand", "build"]); assert.deepEqual(C.turnPlan("raider", 5), ["attack", "expand", "build"]);
  for (const b of Object.values(BEHAVIOR)) assert.equal(C.turnPlan(b, 5)[0], "attack", "warfare is every personality's first option: nobody trades fighting for building");
  assert.equal(new Set(Object.values(BEHAVIOR).map((b) => C.BUILD_PREFERENCE[b].join(","))).size, 4, "four distinct build preferences");
  // investors alternate (the real run showed a rich SPECTRE building 9 times and expanding 0 times in 26 minutes)
  const R = (sinceBuild: number, sinceExpand: number): C.Rhythm => ({ sinceBuild, sinceExpand });
  assert.deepEqual(C.turnPlan("economic", 5, R(0, 1)), ["attack", "expand", "build"], "after a build an investor expands first");
  assert.deepEqual(C.turnPlan("defensive", 5, R(0, 1)), ["attack", "expand", "build"]);
  assert.deepEqual(C.turnPlan("economic", 5, R(1, 0)), ["attack", "build", "expand"], "…and builds again after expanding");
  assert.deepEqual(C.turnPlan("economic", 0, R(0, 1)), ["recover"]);
  // the real-run bug: attacks between a build and an expansion must not reset the alternation
  let ra = C.advance(undefined, "build"); for (let i = 0; i < 5; i++) ra = C.advance(ra, "attack");
  assert.deepEqual(C.turnPlan("economic", 5, ra), ["attack", "expand", "build"], "five attacks after a build: SPECTRE still expands next");
  assert.deepEqual(C.turnPlan("economic", 5, C.advance(ra, "expand")), ["attack", "build", "expand"]);
  // growers still invest: after GROWER_BUILD_EVERY expansions they build once, then grow again
  assert.deepEqual(C.turnPlan("expansionist", 5, R(C.GROWER_BUILD_EVERY - 1, 0)), ["attack", "expand", "build"]);
  assert.deepEqual(C.turnPlan("expansionist", 5, R(C.GROWER_BUILD_EVERY, 0)), ["attack", "build", "expand"], "NEXUS-7 invests after a run of expansions");
  assert.deepEqual(C.turnPlan("raider", 5, R(C.GROWER_BUILD_EVERY, 0)), ["attack", "build", "expand"], "so does VANGUARD");
  let r: C.Rhythm | undefined; const seq: string[] = [];
  for (let i = 0; i < 12; i++) { const first = C.turnPlan("expansionist", 5, r).find((s) => s !== "attack")!; seq.push(first); r = C.advance(r, first); }
  assert.deepEqual(seq, ["expand", "expand", "expand", "expand", "build", "expand", "expand", "expand", "expand", "build", "expand", "expand"], "grower rhythm: four expansions, one build");
});

test("simulation on the imbalanced copy: KRONOS and VANGUARD driven to zero recover on schedule, everyone grows, nothing owned is ever taken, caps hold", () => {
  const plots = clone(), grid = new PlotGrid(plots), res = JSON.parse(JSON.stringify(world.resources)) as Record<string, C.Resources>;
  for (const n of NAMES) res[n] = { iron: Math.max(res[n].iron, 200), fuel: Math.max(res[n].fuel, 100) }; // give the poorest a working stock
  for (const n of ["KRONOS", "VANGUARD"]) for (const p of plots) if (p.ownerId === n) { p.ownerId = null; p.purchasePriceAlgo = 0.1; p.ownerType = null; } // eliminated (e.g. by players)
  assert.equal(count(plots, "KRONOS"), 0); assert.equal(count(plots, "VANGUARD"), 0);
  const TURN_MS = 120_000, TURNS = 600; let now = 0, s = 7; const rand = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  const recoveries: Record<string, number[]> = Object.fromEntries(NAMES.map((n) => [n, []])); const owned: Record<string, P[]> = Object.fromEntries(NAMES.map((n) => [n, plots.filter((p) => p.ownerId === n)]));
  const firstGrowth: Record<string, number | null> = Object.fromEntries(NAMES.map((n) => [n, null]));
  const rhythm: Record<string, C.Rhythm | undefined> = {}; const builds: Record<string, number> = Object.fromEntries(NAMES.map((n) => [n, 0]));
  for (let t = 1; t <= TURNS; t++) {
    now += TURN_MS;
    for (const n of NAMES) {
      if (rand() > 0.4) continue; // the engine's 40% per-tick gate
      const b = BEHAVIOR[n]; let acted = false;
      for (const step of C.turnPlan(b, owned[n].length, rhythm[n])) {
        if (acted) break;
        const wasActed = acted;
        if (step === "recover") { const plan = C.planRecovery({ faction: n, ownedCount: 0, now, pastRecoveries: recoveries[n], homeland: homeOf(plots, n), grid }); if (plan.ok) { assert.equal(plan.plot.ownerId, null); plan.plot.ownerId = n; plan.plot.purchasePriceAlgo = null; owned[n].push(plan.plot); recoveries[n].push(now); acted = true; } }
        if (step === "expand" && C.mayExpand(res[n], owned[n].length).ok) {
          const enemy = NAMES.filter((m) => m !== n).flatMap((m) => owned[m].slice(-30)); const near = enemy.length ? enemy.reduce((a, c) => (sphereDistance(owned[n][0].lat, owned[n][0].lng, c.lat, c.lng) < sphereDistance(owned[n][0].lat, owned[n][0].lng, a.lat, a.lng) ? c : a)) : null;
          const pick = E.chooseExpansionTarget(b, E.expansionTargets(owned[n].slice(-60), grid), owned[n], near, rand());
          if (pick) { assert.equal(pick.ownerId, null, "never takes an owned plot"); pick.ownerId = n; pick.purchasePriceAlgo = null; owned[n].push(pick); res[n].iron -= C.POLICY.expansionCost.iron; res[n].fuel -= C.POLICY.expansionCost.fuel; acted = true; }
        }
        if (step === "build") { const ch = C.chooseBuild(b, owned[n], res[n], new C.BuildLedger(), now); if (ch) { res[n].iron -= C.UPGRADE_COST[ch.type].iron; res[n].fuel -= C.UPGRADE_COST[ch.type].fuel; assert.ok(res[n].iron >= C.POLICY.attackReserve.iron && res[n].fuel >= C.POLICY.attackReserve.fuel, "reserve held"); acted = true; } }
        if (acted && !wasActed) { rhythm[n] = C.advance(rhythm[n], step); builds[n] += step === "build" ? 1 : 0; }
      }
      if (firstGrowth[n] == null && owned[n].length > 1) firstGrowth[n] = t;
      res[n].iron += 6; res[n].fuel += 3; // modest passive production per acting turn (the real run measures the true rate)
    }
  }
  for (const n of NAMES) { assert.ok(owned[n].length > 1, `${n} grew`); assert.ok(owned[n].length / 21000 < C.POLICY.maxLandShare, "share cap"); const r = recoveries[n]; for (let i = 1; i < r.length; i++) assert.ok(r[i] - r[i - 1] >= C.POLICY.recovery.cooldownMs, "cooldown respected"); }
  for (const n of ["KRONOS", "VANGUARD"]) { assert.equal(recoveries[n].length, 1, `${n} recovered exactly once (then held land)`); assert.ok(count(plots, n) > 1); }
  assert.equal(new Set(plots.filter((p) => p.ownerId).map((p) => p.id)).size, plots.filter((p) => p.ownerId).length);
  // the starvation the first real run exposed: a rich investor (SPECTRE) must both build AND keep expanding
  assert.ok(owned.SPECTRE.length > world.plots.filter((p) => p.ownerId === "SPECTRE").length + 20, "SPECTRE keeps expanding while it builds");
  for (const n of NAMES) assert.ok(builds[n] > 0, `${n} builds too`);
  console.log(`# ${TURNS} turns (${(TURNS * TURN_MS) / 3_600_000} h of game time): ${NAMES.map((n) => `${n}=${count(plots, n)}`).join(" ")} | recoveries ${JSON.stringify(Object.fromEntries(Object.entries(recoveries).filter(([, v]) => v.length).map(([k, v]) => [k, v.length])))} | first growth turn ${JSON.stringify(firstGrowth)}`);
});
