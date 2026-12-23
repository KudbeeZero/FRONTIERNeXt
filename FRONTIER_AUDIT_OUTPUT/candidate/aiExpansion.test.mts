// AI corrections: executable tests (node:test via tsx). World = the seeded private lab world when LAB_DB is set
// (real 21,000 plots and real faction homes), else a synthetic Fibonacci-sphere world.
//   LAB_PORT=5599 LAB_PW_FILE=... LAB_DB=frontier_sprint_xxxxxxxx tsx --test aiExpansion.test.mts
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import { PlotGrid, sphereDistance } from "./aiSpatial.ts";
import * as A from "./aiExpansion.ts";
import { HOMELAND_PLOT_ID } from "./aiCivilization.ts";

const require = createRequire("C:/Users/domin/Downloads/testLM/FRONTIERNeXt/artifacts/frontier-al/package.json");
const hashNum = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h; };

async function loadWorld(): Promise<{ plots: A.AiPlot[]; homes: Record<string, A.AiPlot>; source: string }> {
  if (process.env.LAB_DB && /^frontier_sprint_[0-9a-f]{8}$/.test(process.env.LAB_DB)) {
    const { Client } = require("pg");
    const c = new Client({ host: "127.0.0.1", port: Number(process.env.LAB_PORT), user: "postgres", password: readFileSync(process.env.LAB_PW_FILE!, "utf8").trim(), database: process.env.LAB_DB });
    await c.connect();
    const rows = (await c.query(`select id, plot_id as "plotId", owner_id as "ownerId", lat, lng, biome, purchase_price_algo as "price", richness, defense_level as "defenseLevel" from parcels order by plot_id`)).rows;
    const ais = (await c.query(`select id, name from players where is_ai`)).rows; await c.end();
    const plots: A.AiPlot[] = rows.map((r: any) => ({ id: r.id, plotId: r.plotId, ownerId: r.ownerId, lat: r.lat, lng: r.lng, biome: r.biome, purchasePriceAlgo: r.price == null ? null : Number(r.price), richness: r.richness, defenseLevel: r.defenseLevel }));
    const homes: Record<string, A.AiPlot> = {};
    // homes = the seeder's homeland plots (server/storage/seeder.ts AI_PLOTS), not "first plot owned": in an imbalanced world the first-owned plot is deep inside an empire
    for (const ai of ais) { const h = plots.find((p) => p.plotId === HOMELAND_PLOT_ID[ai.name]); if (h) homes[ai.name] = h; }
    return { plots, homes, source: "lab world (real seed)" };
  }
  const N = 21000, plots: A.AiPlot[] = [];
  for (let i = 0; i < N; i++) {
    const lat = (Math.asin(2 * (i + 0.5) / N - 1) * 180) / Math.PI, lng = (((i * 137.50776405) % 360) + 360) % 360 - 180;
    const h = hashNum(`p${i}`); plots.push({ id: `p${i}`, plotId: i + 1, ownerId: null, lat, lng, biome: h % 100 < 29 ? "water" : "plains", purchasePriceAlgo: 0.1, richness: 40 + (h % 60), defenseLevel: 1 });
  }
  const homes: Record<string, A.AiPlot> = {};
  [["NEXUS-7", 0], ["KRONOS", 5250], ["SPECTRE", 10500], ["VANGUARD", 15750]].forEach(([n, i]) => { let k = i as number; while (plots[k].biome === "water") k++; plots[k].ownerId = n as string; homes[n as string] = plots[k]; });
  return { plots, homes, source: "synthetic sphere" };
}
const world = await loadWorld();
console.log("# world:", world.source, "| plots", world.plots.length, "| homes", Object.entries(world.homes).map(([n, h]) => `${n}@${h.plotId}`).join(" "));
const BEHAVIOR: Record<string, A.Behavior> = { "NEXUS-7": "expansionist", KRONOS: "defensive", VANGUARD: "raider", SPECTRE: "economic" };
// clean slate: only the four homelands are owned; every other plot is unowned AND for sale again (a copy of a played world has null prices on owned plots)
const fresh = () => world.plots.map((p) => { const home = Object.entries(world.homes).find(([, h]) => h.id === p.id)?.[0] ?? null; return { ...p, ownerId: home, purchasePriceAlgo: home ? null : 0.1 }; });

test("spatial grid equals exhaustive search: 4 ranges, random points, both poles, the date line (identical order)", () => {
  const plots = fresh(), grid = new PlotGrid(plots);
  const r = (() => { let s = 99; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); })();
  const pts = [[89.9, 0], [-89.9, 120], [90, 0], [-90, 0], [0, 179.99], [0, -179.99], [60, 179.5], [-45, -179.9], ...Array.from({ length: 150 }, () => [r() * 180 - 90, r() * 360 - 180])];
  let n = 0;
  for (const [lat, lng] of pts) for (const range of [0.02, 0.08, 0.11, 0.154, 0.4]) {
    const want = plots.filter((p) => sphereDistance(lat, lng, p.lat, p.lng) <= range).map((p) => p.id);
    assert.deepEqual(grid.near(lat, lng, range).map((p) => p.id), want, `at ${lat},${lng} range ${range}`); n++;
  }
  console.log(`# grid parity: ${n} queries identical`);
});

test("today's rule: KRONOS (defensive) and VANGUARD (raider) can never expand; the proposed rule lets all four", () => {
  assert.equal(A.currentCanExpand("defensive"), false); assert.equal(A.currentCanExpand("raider"), false);
  for (const b of Object.values(BEHAVIOR)) assert.equal(A.canExpand(b), true);
  const plots = fresh(), grid = new PlotGrid(plots);
  for (const [name, home] of Object.entries(world.homes)) {
    const targets = A.expansionTargets([home], grid);
    assert.ok(targets.length > 0, `${name} has no free land within ${A.EXPANSION_RANGE} rad of its home`);
    assert.ok(A.chooseExpansionTarget(BEHAVIOR[name], targets, [home], null, 0.5));
  }
});

test("behaviours choose differently and deterministically", () => {
  const plots = fresh(), grid = new PlotGrid(plots), home = world.homes["NEXUS-7"], owned = [home];
  const t = A.expansionTargets(owned, grid);
  const rich = A.chooseExpansionTarget("economic", t, owned, null, 0)!; assert.equal(rich.richness, Math.max(...t.map((p) => p.richness)));
  const near = A.chooseExpansionTarget("defensive", t, owned, null, 0)!; assert.equal(sphereDistance(home.lat, home.lng, near.lat, near.lng), Math.min(...t.map((p) => sphereDistance(home.lat, home.lng, p.lat, p.lng))));
  const enemy = { lat: home.lat + 5, lng: home.lng + 5 }; const front = A.chooseExpansionTarget("raider", t, owned, enemy, 0)!;
  assert.equal(sphereDistance(enemy.lat, enemy.lng, front.lat, front.lng), Math.min(...t.map((p) => sphereDistance(enemy.lat, enemy.lng, p.lat, p.lng))));
  assert.equal(A.chooseExpansionTarget("expansionist", t, owned, null, 0.37)!.id, A.chooseExpansionTarget("expansionist", t, owned, null, 0.37)!.id);
});

test("recovery from zero territories: claims a never-owned land plot, deterministic per faction, never takes anyone's land", () => {
  const plots = fresh();
  const picks = Object.keys(BEHAVIOR).map((n) => [n, A.pickRespawnPlot(n, plots)!] as const);
  for (const [n, p] of picks) { assert.ok(p, n); assert.equal(p.ownerId, null); assert.notEqual(p.biome, "water"); assert.equal(A.pickRespawnPlot(n, plots)!.id, p.id); }
  assert.equal(new Set(picks.map(([, p]) => p.id)).size, 4, "factions respawn in different places");
  const allOwned = plots.map((p) => ({ ...p, ownerId: p.biome === "water" ? null : "someone" }));
  assert.equal(A.pickRespawnPlot("KRONOS", allOwned), null, "no free land → null (the caller must report it)");
  const before = JSON.stringify(plots.map((p) => p.ownerId)); A.pickRespawnPlot("KRONOS", plots); assert.equal(JSON.stringify(plots.map((p) => p.ownerId)), before, "input untouched");
});

test("failures are visible and throttled, and a thrown error becomes an outcome", async () => {
  const lines: string[] = []; const log = new A.AiOutcomeLog(60_000, (l) => lines.push(l));
  for (let i = 0; i < 100; i++) log.record({ ok: false, action: "expand", faction: "KRONOS", reason: "Insufficient funds" }, 1_000 + i);
  assert.equal(lines.length, 1); log.record({ ok: false, action: "expand", faction: "KRONOS", reason: "Insufficient funds" }, 62_000); assert.equal(lines.length, 2);
  log.record({ ok: false, action: "attack", faction: "KRONOS", reason: "target out of range" }, 62_001); assert.equal(lines.length, 3, "a different reason is its own line");
  const ok = await A.attempt("VANGUARD", "expand", async () => { throw new Error("purchase refused: plot owned"); }, log, 70_000);
  assert.equal(ok, false); assert.ok(lines.at(-1)!.includes("VANGUARD expand failed: purchase refused"));
  assert.equal(log.summary()["VANGUARD|expand|purchase refused: plot owned"], 1);
});

test("expansion model: first contact between factions — today's rule vs proposed (expansion only; combat and economy are Kilo's lab)", () => {
  function run(canExp: (b: A.Behavior) => boolean, turns: number) {
    const plots = fresh(); const grid = new PlotGrid(plots); const names = Object.keys(BEHAVIOR);
    let s = 12345; const rand = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
    const owned: Record<string, A.AiPlot[]> = Object.fromEntries(names.map((n) => [n, [plots.find((p) => p.id === world.homes[n].id)!]]));
    let firstContact: number | null = null; const sizes: Record<string, number> = {};
    for (let t = 1; t <= turns; t++) {
      for (const n of names) {
        if (!canExp(BEHAVIOR[n])) continue;
        const enemies = names.filter((m) => m !== n).flatMap((m) => owned[m]);
        const near = enemies.length ? enemies.reduce((b, e) => (sphereDistance(owned[n][0].lat, owned[n][0].lng, e.lat, e.lng) < sphereDistance(owned[n][0].lat, owned[n][0].lng, b.lat, b.lng) ? e : b)) : null;
        const targets = A.expansionTargets(owned[n].slice(-60), grid); // frontier only: older plots are enclosed (keeps the model linear)
        const pick = A.chooseExpansionTarget(BEHAVIOR[n], targets, owned[n], near, rand()); if (!pick) continue;
        assert.equal(pick.ownerId, null, "never takes an owned plot"); pick.ownerId = n; owned[n].push(pick);
      }
      if (firstContact == null && t % 25 === 0) {
        for (const a of names) for (const b of names) if (a < b) for (const pa of owned[a].slice(-40)) { if (owned[b].some((pb) => sphereDistance(pa.lat, pa.lng, pb.lat, pb.lng) <= 0.11)) { firstContact = t; break; } }
      }
    }
    for (const n of names) sizes[n] = owned[n].length; return { firstContact, sizes };
  }
  const cur = run(A.currentCanExpand, 1000), pro = run(A.canExpand, 1000);
  console.log(`# 1,000 expansion turns each — today: first contact ${cur.firstContact ?? "never"}, sizes ${JSON.stringify(cur.sizes)}`);
  console.log(`# 1,000 expansion turns each — proposed: first contact ${pro.firstContact ?? "never"}, sizes ${JSON.stringify(pro.sizes)}`);
  assert.equal(cur.sizes.KRONOS, 1); assert.equal(cur.sizes.VANGUARD, 1, "today KRONOS and VANGUARD never grow");
  assert.ok(pro.sizes.KRONOS > 100 && pro.sizes.VANGUARD > 100, "proposed: they grow");
});
