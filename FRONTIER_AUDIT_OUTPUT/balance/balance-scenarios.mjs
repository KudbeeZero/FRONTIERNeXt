// Deterministic balance scenarios for FRONTIER (Claude, read-only). Constants and formulas are copied from
// main c1dae3d, with file:line in comments. "current" reproduces the server; "proposed" is clearly labelled.
// Run: node balance-scenarios.mjs
const BASE_YIELD = { iron: 20, fuel: 12, crystal: 4 };                 // shared/schema.ts:623
const BIOME = {                                                         // shared/schema.ts:126-133
  volcanic: { iron: 1.8, fuel: 0.6, crystal: 2.5, uiDef: 0.8 }, mountain: { iron: 2.0, fuel: 0.4, crystal: 0.5, uiDef: 1.3 },
  desert: { iron: 0.6, fuel: 2.5, crystal: 0.3, uiDef: 0.9 }, forest: { iron: 1.2, fuel: 1.0, crystal: 1.5, uiDef: 1.1 },
  plains: { iron: 1.0, fuel: 1.0, crystal: 1.0, uiDef: 1.0 }, tundra: { iron: 0.8, fuel: 1.8, crystal: 0.8, uiDef: 1.2 },
  swamp: { iron: 0.7, fuel: 0.9, crystal: 2.0, uiDef: 0.6 }, water: { iron: 0.3, fuel: 0.3, crystal: 3.0, uiDef: 0.7 },
};
const BATTLE_BIOME_DEF = { mountain: 1.4, volcanic: 1.3, tundra: 1.2, forest: 1.1, swamp: 1.1, plains: 1.0, desert: 0.9, water: 0.5 }; // tuning.ts:32-41
const SATELLITE = 0.25;                 // schema.ts:793
const YIELD_UPGRADE = { add: 0.2, iron: 75, fuel: 50 }; // schema.ts:627, db.ts:1288 (no cap)
const MINE_COOLDOWN_MIN = 5;            // schema.ts:621
const BASE_DEF_POWER = 15, IMPROVEMENT_DEF_PER_LEVEL = 5; // tuning.ts:20,23

// Server mining yield (db.ts:818-820).
function mine({ biome, richness, influence = 100, yieldMultiplier = 1, satellite = false }) {
  const b = BIOME[biome], sat = satellite ? 1 + SATELLITE : 1, k = (richness / 100) * (influence / 100) * yieldMultiplier * sat;
  return { iron: Math.floor(BASE_YIELD.iron * b.iron * k), fuel: Math.floor(BASE_YIELD.fuel * b.fuel * k), crystal: Math.floor(BASE_YIELD.crystal * b.crystal * k) };
}
const fmt = (y) => `${y.iron}/${y.fuel}/${y.crystal}`;
const out = [];
const P = (s) => out.push(s);

P("## A. Mining yield per action (iron/fuel/crystal), current server formula");
const plot = { biome: "mountain", richness: 72 };
P(`- Unupgraded mountain plot, richness 72: ${fmt(mine(plot))}`);
P(`- Same, active satellite (+25%): ${fmt(mine({ ...plot, satellite: true }))}`);
P(`- Same, influence 50 after attacks: ${fmt(mine({ ...plot, influence: 50 }))}`);
for (const n of [1, 5, 10, 25]) P(`- Same, ${n} yield upgrades (multiplier ${(1 + n * 0.2).toFixed(1)}): ${fmt(mine({ ...plot, yieldMultiplier: 1 + n * 0.2 }))}`);
P(`- Rounding: plains richness 30 crystal = floor(4×1×0.30) = ${mine({ biome: "plains", richness: 30 }).crystal} (a fractional 1.2 is lost every action)`);

P("\n## B. Yield-upgrade payback (current: no cap)");
const base = mine(plot).iron;
for (const n of [1, 5, 10, 20]) {
  const gain = mine({ ...plot, yieldMultiplier: 1 + n * 0.2 }).iron - mine({ ...plot, yieldMultiplier: 1 + (n - 1) * 0.2 }).iron;
  P(`- Upgrade #${n}: +${gain} iron per mine for 75 iron + 50 fuel → iron payback ${Math.ceil(75 / gain)} mines (${Math.ceil(75 / gain) * MINE_COOLDOWN_MIN} min)`);
}
P(`- Every upgrade pays back its iron in a few hours and gains are linear, so the dominant strategy is to upgrade without end: production grows without bound (runaway).`);

P("\n## C. Data Centre (advertised +5/10/15% per level)");
let m = 1; const steps = [];
for (const level of [1, 2, 3]) { m += 0.05 * level; steps.push(`L${level}: ×${m.toFixed(2)}`); } // db.ts:1376 applies 0.05×level at every level-up
P(`- Current (cumulative 0.05×level per level-up): ${steps.join(", ")} → +${Math.round((m - 1) * 100)}% at level 3 (advertised +15%).`);
P(`- Proposed: set, not add — multiplier contribution = 0.05×level → +15% at level 3.`);

P("\n## D. Sabotage (halve yield for 30 min) — current restore is lossy (db.ts:1782, debuffCleanup.ts:51-55)");
const sab = (ym, times) => { let v = ym; for (let i = 0; i < times; i++) v = Math.max(0.1, v * 0.5); return Math.min(v * 2, 2.0); };
for (const [ym, t] of [[1.0, 1], [1.6, 1], [2.4, 1], [3.0, 1], [1.0, 2], [1.0, 3]]) {
  const after = sab(ym, t);
  P(`- multiplier ${ym.toFixed(1)}, sabotaged ${t}× while active → after expiry ${after.toFixed(2)} (${after < ym - 1e-9 ? `PERMANENT LOSS ${(ym - after).toFixed(2)}` : "restored"})`);
}
P(`- Proposed: never write the debuff into yieldMultiplier; apply ×0.5 at calculation time while sabotageDebuffUntil > now (no restore step, no stacking beyond one active sabotage).`);

P("\n## E. EMP (defence −2 for 10 min) — current restore over-grants (db.ts:1759, debuffCleanup.ts:40-44)");
const emp = (d, times) => { let v = d; for (let i = 0; i < times; i++) v = Math.max(1, v - 2); return Math.min(v + 2, 10); };
for (const [d, t] of [[1, 1], [2, 1], [5, 1], [10, 1], [5, 2], [3, 3]]) {
  const after = emp(d, t);
  P(`- defence ${d}, EMP ×${t} → after expiry ${after} (${after > d ? `FREE +${after - d}` : after < d ? `PERMANENT −${d - after}` : "restored"})`);
}
P(`- Proposed: apply −2 at calculation time while empDebuffUntil > now; never edit defenseLevel.`);

P("\n## F. Battle forecast vs server (defence side)");
function serverDef({ biome, defenseLevel, improvements }) { // resolve.ts:55-60
  const imp = improvements.reduce((s, i) => s + i.level * IMPROVEMENT_DEF_PER_LEVEL, 0);
  return (defenseLevel * BASE_DEF_POWER + imp) * (BATTLE_BIOME_DEF[biome] ?? 1);
}
const clientDef = ({ biome, defenseLevel }) => defenseLevel * 15 * (BIOME[biome]?.uiDef ?? 1); // battlePlanner.ts:273
for (const t of [
  { biome: "plains", defenseLevel: 3, improvements: [] },
  { biome: "volcanic", defenseLevel: 5, improvements: [{ type: "turret", level: 2 }] },
  { biome: "swamp", defenseLevel: 9, improvements: [{ type: "shield_gen", level: 2 }] },
  { biome: "mountain", defenseLevel: 10, improvements: [{ type: "fortress", level: 1 }, { type: "turret", level: 3 }] },
]) {
  const s = serverDef(t), c = clientDef(t);
  P(`- ${t.biome} def ${t.defenseLevel} ${t.improvements.map((i) => i.type + " L" + i.level).join(" ") || "(none)"}: client forecast ${c.toFixed(1)} vs server ${s.toFixed(1)} (${((s / c - 1) * 100).toFixed(0)}% stronger than shown)`);
}
P(`- Turret/shield/fortress count twice on the server: their build adds +3/+5/+8 to defenseLevel (×15 = 45/75/120 power) AND the resolver adds 5 per level. Whether that is intended is an owner decision.`);

P("\n## G. Maximum stacking (current, mountain richness 100, influence 100)");
P(`- 10 yield upgrades + Data Centre L3 (+0.30 as built) + satellite: ${fmt(mine({ biome: "mountain", richness: 100, yieldMultiplier: 1 + 10 * 0.2 + 0.30, satellite: true }))} per mine vs unupgraded ${fmt(mine({ biome: "mountain", richness: 100 }))}`);
P(`- Proposed cap example (owner decision): yield upgrades max 5 (+100%), multiplicative stack capped at ×2.5 total → ${fmt(mine({ biome: "mountain", richness: 100, yieldMultiplier: 2.5 }))}`);
console.log(out.join("\n"));
