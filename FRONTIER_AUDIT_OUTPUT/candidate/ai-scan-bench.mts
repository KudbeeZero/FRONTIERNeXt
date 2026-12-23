// Range-scan cost for one faction turn: original loop (ai-engine.ts:350-368) vs the grid. Same data, same results.
import { createRequire } from "node:module"; import { readFileSync } from "node:fs"; import assert from "node:assert/strict";
import { PlotGrid, enemyPlotsInRange, sphereDistance, type Plot } from "./aiSpatial.ts";
const require = createRequire("C:/Users/domin/Downloads/testLM/FRONTIERNeXt/artifacts/frontier-al/package.json");
const { Client } = require("pg");
const c = new Client({ host: "127.0.0.1", port: Number(process.env.LAB_PORT), user: "postgres", password: readFileSync(process.env.LAB_PW_FILE!, "utf8").trim(), database: process.env.LAB_DB });
await c.connect(); const all: Plot[] = (await c.query(`select id, owner_id as "ownerId", lat, lng, biome from parcels order by plot_id`)).rows; await c.end();
const home = all[5249];
for (const owned of [100, 800, 3000]) {
  const mine = [...all].sort((a, b) => sphereDistance(home.lat, home.lng, a.lat, a.lng) - sphereDistance(home.lat, home.lng, b.lat, b.lng)).slice(0, owned).map((p) => ({ ...p, ownerId: "ai" }));
  const ids = new Set(mine.map((p) => p.id)); const world = all.map((p) => (ids.has(p.id) ? { ...p, ownerId: "ai" } : { ...p, ownerId: p.id.charCodeAt(0) % 9 === 0 ? "other" : null }));
  const mineW = world.filter((p) => p.ownerId === "ai");
  const t1 = performance.now(); const a: Plot[] = [];
  for (const o of mineW) for (const p of world) { if (!p.ownerId || p.ownerId === "ai" || p.biome === "water") continue; if (sphereDistance(o.lat, o.lng, p.lat, p.lng) <= 0.11) a.push(p); }
  const tOrig = performance.now() - t1;
  const t2 = performance.now(); const grid = new PlotGrid(world); const tBuild = performance.now() - t2;
  const t3 = performance.now(); const b = enemyPlotsInRange("ai", mineW, grid, 0.11, new Set()); const tGrid = performance.now() - t3;
  assert.deepEqual(b.map((p) => p.id), a.map((p) => p.id));
  console.log(`${String(owned).padStart(5)} owned plots: original ${Math.round(tOrig)} ms | grid ${Math.round(tGrid)} ms (+${Math.round(tBuild)} ms build once per turn) | ${a.length} hits, identical order`);
}
