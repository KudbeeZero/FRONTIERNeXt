/**
 * Natural-world AI validation — CANDIDATE harness (Claude). Drives the REAL `runAITurn` (patched or original) and the REAL
 * `resolveBattle` against an in-memory world of 21,000 plots, for simulated days, with nothing staged: four factions at their seeded
 * homelands, optional static human players, the server's real turn interval (120 s) and its 40 % per-turn gate.
 *
 *   FRONTIER_TREE=<tree>/artifacts/frontier-al  tsx --tsconfig <tree>/tsconfig.json ai-natural-sim.mts \
 *       --engine patched|base  --days 7  --seed 1  --humans 20  [--protect 1]  [--out file]
 *
 * What it measures: time to first natural conflict, battles per faction, survival/recovery, territorial concentration (HHI), resource
 * starvation, pressure on human plots, and the server cost of each AI turn. It does NOT guarantee outcomes: everything is whatever the
 * engine does. Combat resolution applies the live rules (pillage, defence halved, no ownership transfer).
 */
import { pathToFileURL } from "node:url";
import { writeFileSync } from "node:fs";
import path from "node:path";
import * as O from "./occupation.ts";

const arg = (k: string, d: string) => { const i = process.argv.indexOf("--" + k); return i > 0 ? process.argv[i + 1] : d; };
const ENGINE = arg("engine", "patched"), DAYS = Number(arg("days", "7")), SEED = Number(arg("seed", "1")), HUMANS = Number(arg("humans", "20")), PROTECT = arg("protect", "0") === "1", OUT = arg("out", "");
const TREE = process.env.FRONTIER_TREE; if (!TREE) throw new Error("set FRONTIER_TREE");
process.env.AI_ENABLED = "true"; process.env.DATABASE_URL ||= "postgres://nobody:nobody@127.0.0.1:1/none"; // never connected: the db is replaced by the in-memory one below
const load = (rel: string) => import(pathToFileURL(path.join(TREE, rel)).href);
const schema = await load("shared/schema.ts"), dbSchema = await load("server/db-schema.ts"), resolveMod = await load("server/engine/battle/resolve.ts"), randMod = await load("server/engine/battle/random.ts");
const eng = await load(`server/storage/${ENGINE === "base" ? "ai-engine.base.ts" : "ai-engine.ts"}`);
const { players: playersTable, parcels: parcelsTable, gameMeta, gameEvents } = dbSchema;
const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR, T0 = 1_800_000_000_000, INTERVAL = 120_000;

// ── deterministic randomness ──────────────────────────────────────────────────────────────────────
let seed = (SEED * 2654435761) >>> 0; const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32); Math.random = rand;
let simNow = T0; Date.now = () => simNow;

// ── the world ─────────────────────────────────────────────────────────────────────────────────────
const NAMES = ["NEXUS-7", "KRONOS", "VANGUARD", "SPECTRE"], BEHAVIOR = ["expansionist", "defensive", "raider", "economic"], HOME = [5250, 10500, 15750, 20000];
const BIOMES = ["volcanic", "mountain", "desert", "forest", "plains", "tundra", "swamp"];
const hashN = (s: string) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h; };
const N = 21000;
const parcels: any[] = Array.from({ length: N }, (_, i) => { const h = hashN(`p${i}`), water = h % 100 < 6; return {
  id: `p${i}`, plotId: i + 1, ownerId: null, ownerType: null, lat: (Math.asin(2 * (i + 0.5) / N - 1) * 180) / Math.PI, lng: (((i * 137.50776405) % 360) + 360) % 360 - 180,
  biome: water ? "water" : BIOMES[(h >>> 8) % BIOMES.length], defenseLevel: 1, richness: 40 + ((h >>> 16) % 60), ironStored: 0, fuelStored: 0, crystalStored: 0, lastMineTs: 0,
  capturedFromFaction: null, capturedAt: null, handoverCount: 0, purchasePriceAlgo: water ? null : 0.1 }; });
const byId = new Map(parcels.map((p) => [p.id, p]));
const baseRow = { address: "AI", crystal: 25, ascendBalanceMicro: 0, commanders: [], totalIronMined: 0, totalFuelMined: 0, totalCrystalMined: 0, totalAscendEarned: 0, totalAscendBurned: 0, attacksWon: 0, attacksLost: 0, territoriesCaptured: 0, activeCommanderIndex: 0, specialAttacks: [], drones: [], satellites: [], welcomeBonusReceived: true, moraleDebuffUntil: 0, attackCooldownUntil: 0, consecutiveLosses: 0, testnetProgress: [], playerFactionId: null, factionJoinedAt: null, xenoriteVault: 0, voidShardVault: 0, plasmaCoreVault: 0, darkMatterVault: 0 };
const ais: any[] = NAMES.map((name, i) => ({ ...baseRow, id: `ai_${name}`, name, isAi: true, aiBehavior: BEHAVIOR[i], iron: 150, fuel: 100 }));
NAMES.forEach((n, i) => { const p = parcels[HOME[i] - 1]; p.ownerId = `ai_${n}`; p.ownerType = "ai"; p.purchasePriceAlgo = null; p.defenseLevel = 2; });
// static human players: clusters of 3–12 plots with defence 1–3 (they do not act: this measures the pressure the AI puts on them)
const humanIds: string[] = [];
for (let h = 0; h < HUMANS; h++) {
  const id = `h${h}`; humanIds.push(id); const c = parcels[Math.floor(rand() * N)]; let k = 3 + Math.floor(rand() * 10);
  const near = parcels.filter((p) => !p.ownerId && p.biome !== "water").map((p) => ({ p, d: (p.lat - c.lat) ** 2 + (p.lng - c.lng) ** 2 })).sort((a, b) => a.d - b.d).slice(0, k);
  for (const { p } of near) { p.ownerId = id; p.ownerType = "player"; p.purchasePriceAlgo = null; p.defenseLevel = 1 + Math.floor(rand() * 3); }
}
const humanPlots0 = parcels.filter((p) => p.ownerType === "player").length;

// ── the in-memory database (the engine's own queries, evaluated) ──────────────────────────────────
const events: any[] = []; const recoveryRows: any[] = []; let turnCounter = 0;
const params = (o: any, out: any[] = []): any[] => { if (!o) return out; if (o.constructor?.name === "Param") out.push(o.value); if (Array.isArray(o.queryChunks)) o.queryChunks.forEach((c: any) => params(c, out)); return out; };
const sqlText = (o: any) => (o.queryChunks as any[]).filter((c) => c?.constructor?.name === "StringChunk").map((c) => c.value.join("")).join("");
const evalSql = (o: any, row: any): { value: number; field: string; need: number; op: string } => { const col = (o.queryChunks as any[]).find((c) => c?.name); const num = (o.queryChunks as any[]).find((c) => typeof c === "number"); const op = sqlText(o).includes("-") ? "-" : "+"; return { value: op === "-" ? row[col.name] - num : row[col.name] + num, field: col.name, need: num, op }; };
const db: any = {
  select: () => ({ from: (t: any) => { const rows = t === playersTable ? ais : t === parcelsTable ? parcels : t === gameEvents ? recoveryRows : []; const p: any = Promise.resolve(rows); p.where = () => p; return p; } }),
  update: (t: any) => ({ set: (obj: any) => ({ where: (cond: any) => {
    let ok = true;
    if (t === gameMeta) { turnCounter++; }
    else { const id = params(cond).find((x) => typeof x === "string"); const row = (t === playersTable ? ais.find((a) => a.id === id) : byId.get(id)); if (!row) ok = false; else {
      const next: Record<string, any> = {}; for (const [k, v] of Object.entries(obj)) { if (v && typeof v === "object" && Array.isArray((v as any).queryChunks)) { const r = evalSql(v, row); if (r.op === "-" && row[r.field] < r.need) { ok = false; break; } next[k] = r.value; } else next[k] = v; }
      if (ok) Object.assign(row, next); } }
    const res: any = Promise.resolve(); res.returning = async () => (ok ? [{ id: "ok" }] : []); return res; } }) }),
};

// ── the ops (production, purchase, battle, upgrade) ───────────────────────────────────────────────
interface Battle { id: string; attackerId: string; attacker: string; target: any; targetOwnerType: string; targetOwner: string; startTs: number; resolveTs: number; troops: number; iron: number; fuel: number; outcome?: string }
const battles: Battle[] = []; let battleSeq = 0; let blocked = 0; const blockReasons: Record<string, number> = {};
const player = (id: string) => ais.find((a) => a.id === id);
const nameOf = (ownerId: string | null) => (ownerId?.startsWith("ai_") ? ownerId.slice(3) : ownerId ?? "nobody");
const recentFor = (plotId: number): O.RecentBattle[] => battles.filter((b) => b.target.plotId === plotId).map((b) => ({ startTs: b.startTs, resolveTs: b.resolveTs, attackerId: b.attackerId, outcome: (b.outcome as any) ?? "pending" }));
const ops = {
  mineResources: async ({ playerId, parcelId }: any) => { const p = byId.get(parcelId); if (!p || p.ownerId !== playerId) throw new Error("not your parcel"); if (simNow - p.lastMineTs < schema.MINE_COOLDOWN_MS) throw new Error("Mining cooldown not complete");
    const b = schema.biomeBonuses[p.biome], rich = p.richness / 100, y = { iron: Math.floor(schema.BASE_YIELD.iron * b.ironMod * rich), fuel: Math.floor(schema.BASE_YIELD.fuel * b.fuelMod * rich), crystal: Math.floor(schema.BASE_YIELD.crystal * b.crystalMod * rich) };
    const room = 800 - (p.ironStored + p.fuelStored + p.crystalStored); if (room <= 0) throw new Error("storage full"); p.ironStored += Math.min(y.iron, room); p.fuelStored += y.fuel; p.crystalStored += y.crystal; p.lastMineTs = simNow; },
  collectAll: async (id: string) => { const a = player(id); for (const p of parcels) if (p.ownerId === id) { a.iron += p.ironStored; a.fuel += p.fuelStored; a.crystal += p.crystalStored; p.ironStored = p.fuelStored = p.crystalStored = 0; } },
  purchaseLand: async ({ playerId, parcelId }: any) => { const p = byId.get(parcelId); if (!p) throw new Error("Invalid parcel"); if (p.ownerId) throw new Error("Territory is already owned"); if (p.purchasePriceAlgo === null) throw new Error("Territory is not for sale"); p.ownerId = playerId; p.ownerType = "ai"; p.purchasePriceAlgo = null; },
  upgradeBase: async ({ playerId, parcelId, upgradeType }: any) => { const a = player(playerId), p = byId.get(parcelId), c = schema.UPGRADE_COSTS[upgradeType]; if (!p || p.ownerId !== playerId) throw new Error("not your parcel"); if (a.iron < c.iron || a.fuel < c.fuel) throw new Error("Insufficient resources"); if (upgradeType === "defense" && p.defenseLevel >= 10) throw new Error("Defense already at maximum"); a.iron -= c.iron; a.fuel -= c.fuel; if (upgradeType === "defense") p.defenseLevel++; },
  addEvent: async (e: any) => { events.push(e); if (String(e.description).startsWith("[RECOVERY]")) recoveryRows.push({ playerId: e.playerId, ts: e.timestamp }); },
  getActiveBattles: async () => battles.filter((b) => !b.outcome).map((b) => ({ id: b.id, attackerId: b.attackerId, targetParcelId: b.target.id, status: "pending" })),
  deployAttack: async ({ attackerId, targetParcelId, troopsCommitted, resourcesBurned }: any) => {
    const a = player(attackerId), t = byId.get(targetParcelId); if (!t || !t.ownerId) throw new Error("Invalid target"); if (t.ownerId === attackerId) throw new Error("Cannot attack your own territory");
    if (battles.some((b) => !b.outcome && b.target.id === t.id)) throw new Error("Territory is already under attack"); if (a.iron < resourcesBurned.iron || a.fuel < resourcesBurned.fuel) throw new Error("Insufficient resources");
    if (PROTECT) { const v = O.canTarget(attackerId, "full_assault", { plotId: t.plotId, ownerId: t.ownerId, ownerFirstActiveTs: T0 - 30 * DAY, ownerLastActiveTs: simNow - HOUR, recent: recentFor(t.plotId) }, simNow); if (!v.ok) { blocked++; blockReasons[v.code] = (blockReasons[v.code] ?? 0) + 1; throw new Error(`PROTECTED: ${v.code}`); } }
    a.iron -= resourcesBurned.iron; a.fuel -= resourcesBurned.fuel;
    battles.push({ id: `b${++battleSeq}`, attackerId, attacker: nameOf(attackerId), target: t, targetOwnerType: t.ownerType, targetOwner: nameOf(t.ownerId), startTs: simNow, resolveTs: simNow + schema.BATTLE_DURATION_MS, troops: troopsCommitted, iron: resourcesBurned.iron, fuel: resourcesBurned.fuel }); },
};
/** Live resolution rules: real resolver; a win pillages 30 % and halves the plot's defence; the defender is debuffed; NOTHING changes owner. */
function resolveDue() {
  for (const b of battles) { if (b.outcome || b.resolveTs > simNow) continue; const a = player(b.attackerId), t = b.target;
    const r = resolveMod.resolveBattle({ battleId: b.id, attackerId: b.attackerId, defenderId: t.ownerId, plotId: t.plotId, troopsCommitted: b.troops, resourcesBurned: { iron: b.iron, fuel: b.fuel }, commanderBonus: 0, moraleDebuffActive: a.moraleDebuffUntil > b.startTs, defenseLevel: t.defenseLevel, biome: t.biome, improvements: [], orbitalHazardActive: false, randomSeed: randMod.hashSeed(b.id, b.startTs) });
    b.outcome = r.outcome;
    if (r.outcome === "attacker_wins") { const pi = Math.floor(t.ironStored * 0.3), pf = Math.floor(t.fuelStored * 0.3); t.ironStored -= pi; t.fuelStored -= pf; a.iron += pi; a.fuel += pf; t.defenseLevel = Math.max(1, Math.floor(t.defenseLevel / 2)); a.attacksWon++; a.consecutiveLosses = 0;
      const d = player(t.ownerId); if (d) { d.consecutiveLosses++; d.moraleDebuffUntil = simNow + schema.MORALE_DEBUFF_BASE_MS * (1 + (d.consecutiveLosses - 1) * 0.5); d.attackCooldownUntil = simNow + schema.ATTACK_COOLDOWN_PER_LOSS_MS * d.consecutiveLosses; } } else a.attacksLost++; }
}

// ── run ────────────────────────────────────────────────────────────────────────────────────────────
const turns = Math.floor((DAYS * DAY) / INTERVAL); const cost: number[] = []; const samples: any[] = []; let firstAiAi: number | null = null, firstHuman: number | null = null, zeroEvents = 0; const wasZero: Record<string, boolean> = {};
const wallStart = performance.now(); const wallLimit = Number(arg("wallMin", "25")) * 60_000; let completedTurns = 0;
for (let turn = 0; turn < turns; turn++) {
  simNow = T0 + turn * INTERVAL; resolveDue(); const before = battles.length;
  const t = performance.now(); await eng.runAITurn(db, ops); cost.push(performance.now() - t); completedTurns++;
  for (const b of battles.slice(before)) { if (b.targetOwnerType === "ai" && firstAiAi === null) firstAiAi = simNow - T0; if (b.targetOwnerType === "player" && firstHuman === null) firstHuman = simNow - T0; }
  for (const a of ais) { const n = parcels.reduce((s, p) => s + (p.ownerId === a.id ? 1 : 0), 0); if (n === 0 && !wasZero[a.name]) { zeroEvents++; wasZero[a.name] = true; } if (n > 0) wasZero[a.name] = false; }
  if (turn % 30 === 0) { const own: Record<string, number> = {}; for (const p of parcels) if (p.ownerId?.startsWith("ai_")) own[p.ownerId.slice(3)] = (own[p.ownerId.slice(3)] ?? 0) + 1; samples.push({ h: (simNow - T0) / HOUR, own, res: Object.fromEntries(ais.map((a) => [a.name, [a.iron, a.fuel]])), battles: battles.length }); }
  if (performance.now() - wallStart > wallLimit) break;
}
const simDays = (completedTurns * INTERVAL) / DAY;

// ── report ─────────────────────────────────────────────────────────────────────────────────────────
const L: string[] = []; const say = (s = "") => L.push(s);
const last = samples.at(-1); const at = (hours: number) => samples.find((s) => s.h >= hours) ?? last;
const hhi = (own: Record<string, number>) => { const t = Object.values(own).reduce((a, b) => a + b, 0) || 1; return Object.values(own).reduce((s, v) => s + (v / t) ** 2, 0); };
const pct = (a: number[], q: number) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };
say(`# NATURAL-WORLD AI RUN — engine=${ENGINE} seed=${SEED} humans=${HUMANS} (${humanPlots0} plots) protection=${PROTECT ? "ON (canTarget)" : "off (live rules)"}`);
say(`simulated ${simDays.toFixed(2)} days = ${completedTurns} AI turns at 120 s; wall ${((performance.now() - wallStart) / 60000).toFixed(1)} min${completedTurns < turns ? " (stopped at the wall-clock limit)" : ""}`);
say(`first natural conflict: AI-vs-AI ${firstAiAi === null ? "NONE in the run" : (firstAiAi / HOUR).toFixed(1) + " h"} | AI-vs-human ${firstHuman === null ? "NONE" : (firstHuman / HOUR).toFixed(1) + " h"}`);
say("territory (plots) at 1 d / 3 d / 7 d / end:"); for (const n of NAMES) say(`  ${n.padEnd(8)} ${[24, 72, 168].map((h) => at(h)?.own[n] ?? 0).join(" / ")} / ${last.own[n] ?? 0}`);
say(`concentration (HHI of AI land, 1 = one faction owns it all): ${[24, 72, 168].map((h) => hhi(at(h).own).toFixed(2)).join(" / ")} / ${hhi(last.own).toFixed(2)};  largest share at end ${(Math.max(...Object.values(last.own) as number[]) / (Object.values(last.own) as number[]).reduce((a, b) => a + b, 0) * 100).toFixed(0)} %`);
say(`survival: zero-territory events ${zeroEvents}; recoveries recorded ${recoveryRows.length}; factions alive at end ${NAMES.filter((n) => (last.own[n] ?? 0) > 0).length}/4`);
const byAtk: Record<string, { n: number; wins: number; vsAi: number; vsHuman: number }> = {}; for (const b of battles) { const x = (byAtk[b.attacker] ??= { n: 0, wins: 0, vsAi: 0, vsHuman: 0 }); x.n++; if (b.outcome === "attacker_wins") x.wins++; if (b.targetOwnerType === "ai") x.vsAi++; else x.vsHuman++; }
say("battles launched: " + NAMES.map((n) => `${n} ${byAtk[n]?.n ?? 0} (${byAtk[n]?.vsAi ?? 0} AI, ${byAtk[n]?.vsHuman ?? 0} human, ${byAtk[n]?.wins ?? 0} won)`).join(" | ") + `  total ${battles.length}`);
const hv = new Map<string, number>(); for (const b of battles) if (b.targetOwnerType === "player") hv.set(b.target.id, (hv.get(b.target.id) ?? 0) + 1);
const hv24 = [...hv.values()]; say(`pressure on humans: ${battles.filter((b) => b.targetOwnerType === "player").length} attacks on ${hv.size} of ${humanPlots0} human plots (${[...new Set(battles.filter((b) => b.targetOwnerType === "player").map((b) => b.targetOwner))].length} of ${HUMANS} players); hardest-hit plot ${Math.max(0, ...hv24)} attacks in ${simDays.toFixed(1)} days = ${(Math.max(0, ...hv24) / simDays).toFixed(1)} per day`);
if (PROTECT) say(`protection policy blocked ${blocked} attempts: ${JSON.stringify(blockReasons)}`);
const starve = samples.filter((s) => Object.values(s.res as Record<string, number[]>).some(([i, f]) => i < 30 || f < 20)).length; const starvedBy: Record<string, number> = {}; for (const s of samples) for (const [n, [i, f]] of Object.entries(s.res as Record<string, number[]>)) if (i < 30 || f < 20) starvedBy[n] = (starvedBy[n] ?? 0) + 1;
say(`resource starvation (below one attack's cost 30 iron / 20 fuel), share of hourly-ish samples: ${NAMES.map((n) => `${n} ${(((starvedBy[n] ?? 0) / samples.length) * 100).toFixed(0)}%`).join(" | ")}; end stock: ${NAMES.map((n) => `${n} ${last.res[n].join("/")}`).join(" | ")}`); void starve;
const sum = typeof eng.aiOutcomeSummary === "function" ? eng.aiOutcomeSummary() : null; if (sum) say("engine outcome counts: " + JSON.stringify(Object.fromEntries(Object.entries(sum).filter(([k]) => /expand\||respawn\||attack\|/.test(k) && !/\|ok$/.test(k) || /\|expand\|ok|respawn\|ok/.test(k)).slice(0, 14))));
say(`server cost per AI turn: mean ${(cost.reduce((a, b) => a + b, 0) / cost.length).toFixed(1)} ms | p95 ${pct(cost, 0.95).toFixed(1)} ms | max ${Math.max(...cost).toFixed(0)} ms | last 100 turns mean ${(cost.slice(-100).reduce((a, b) => a + b, 0) / Math.min(100, cost.length)).toFixed(1)} ms (world has ${parcels.filter((p) => p.ownerId).length} owned plots)`);
const text = L.join("\n"); console.log(text); if (OUT) writeFileSync(OUT, text + "\n");
