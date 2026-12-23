// Parity + speed: grid index vs the original O(owned × all) loop (ai-engine.ts:350-368), on real plot data.
// Run: AI_DB=<frontier_sprint_xxxxxxxx> tsx aiSpatial.parity.mts
import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { PlotGrid, enemyPlotsInRange, sphereDistance, type Plot } from "./aiSpatial.ts";

const require = createRequire("C:/Users/domin/Downloads/testLM/FRONTIERNeXt/artifacts/frontier-al/package.json");
const { Client } = require("pg");
const pw = require("C:/Users/domin/Downloads/testLM/FRONTIERNeXt/artifacts/frontier-al/.local/state.json").pgPassword;
const DB = process.env.AI_DB!;
if (!/^frontier_sprint_[0-9a-f]{8}$/.test(DB)) throw new Error("disposable db only");
const c = new Client({ host: "127.0.0.1", port: 5544, user: "postgres", password: pw, database: DB });
await c.connect();
const all: Plot[] = (await c.query(`select id, owner_id as "ownerId", lat, lng, biome from parcels order by plot_id`)).rows;
const ais = (await c.query(`select id, name from players where is_ai`)).rows;
await c.end();

function original(aiId: string, owned: Plot[], range: number, battles: Set<string>): Plot[] { // verbatim logic
  const out: Plot[] = [];
  for (const o of owned) for (const p of all) {
    if (!p.ownerId || p.ownerId === aiId) continue; if (p.biome === "water") continue; if (battles.has(p.id)) continue;
    if (sphereDistance(o.lat, o.lng, p.lat, p.lng) <= range) out.push(p);
  }
  return out;
}
const tBuild = performance.now(); const grid = new PlotGrid(all); const buildMs = performance.now() - tBuild;
let checks = 0;
for (const ai of ais) for (const range of [0.11, 0.154]) {
  const owned = all.filter((p) => p.ownerId === ai.id);
  const t1 = performance.now(); const a = original(ai.id, owned, range, new Set()); const tOrig = performance.now() - t1;
  const t2 = performance.now(); const b = enemyPlotsInRange(ai.id, owned, grid, range, new Set()); const tGrid = performance.now() - t2;
  assert.deepEqual(b.map((p) => p.id), a.map((p) => p.id), `${ai.name} range ${range}`);
  checks++;
  console.log(`${ai.name.padEnd(8)} range ${range}: ${owned.length} owned, ${a.length} hits — original ${Math.round(tOrig)} ms, grid ${tGrid.toFixed(1)} ms, identical order`);
}
// Random query points, including poles and the date line.
const rnd = (s: number) => () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const r = rnd(7);
const points = [[89.9, 0], [-89.9, 120], [0, 179.99], [0, -179.99], [60, 179.5], ...Array.from({ length: 300 }, () => [r() * 180 - 90, r() * 360 - 180])];
for (const [lat, lng] of points) for (const range of [0.02, 0.11, 0.154, 0.4]) {
  const want = all.filter((p) => sphereDistance(lat, lng, p.lat, p.lng) <= range).map((p) => p.id);
  assert.deepEqual(grid.near(lat, lng, range).map((p) => p.id), want, `point ${lat},${lng} range ${range}`);
  checks++;
}
console.log(`grid build ${buildMs.toFixed(1)} ms for ${all.length} plots; ${checks} parity checks passed (factions × ranges + ${points.length} points × 4 ranges incl. poles and the date line)`);
