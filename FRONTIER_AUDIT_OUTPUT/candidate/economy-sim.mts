// 30-day economy simulation (deterministic). Current server behaviour vs proposed rules, one plot, greedy player:
// mines every cooldown, collects after every mine (so storage never blocks), buys a yield upgrade whenever
// affordable (75 iron + 50 fuel). Models from main c1dae3d: storage clamp per mine (db.ts:821-829),
// richness −0.5 per mine to a floor of 40 (db.ts:841-843), one stored yieldMultiplier that sabotage
// halves and the cleanup doubles back capped at 2.0 (db.ts:1782, debuffCleanup.ts:51-55).
// Run: tsx economy-sim.mts
import * as M from "./modifiers.ts";

const DAY = 86_400_000, T0 = 1_800_000_000_000, CAPACITY = 800, SAB_MS = 30 * 60_000;
type Mode = "current" | "proposed";

function run(mode: Mode, biome: string, days: number, sabotagePerDay = 0) {
  const rules = mode === "current" ? M.CURRENT_RULES : M.PROPOSED_RULES;
  const plot: M.PlotFacts = { biome, richness: 72, yieldUpgrades: 0, baseDefenceLevel: 1, improvements: [], effects: [] };
  let storedYm = 1;                 // current: the single stored multiplier
  let sabotageUntil = 0;            // current: sabotage_debuff_until
  const bank = { iron: 0, fuel: 0, crystal: 0 }, mined = { iron: 0, fuel: 0, crystal: 0 };
  const out: string[] = []; const cd = M.mineCooldownMs(plot).total; let lastPerMine = 0;
  const every = sabotagePerDay ? DAY / sabotagePerDay : Infinity;
  for (let t = T0, i = 0; t < T0 + days * DAY; t += cd, i++) {
    if (sabotagePerDay && Math.floor((t - T0) / every) !== Math.floor((t - T0 - cd) / every)) {
      if (mode === "current") { storedYm = Math.max(0.1, storedYm * 0.5); sabotageUntil = t + SAB_MS; }
      else plot.effects = M.applyEffect(plot.effects, { kind: "sabotage", startsAt: t, expiresAt: t + SAB_MS }, t, "refresh");
    }
    if (mode === "current" && sabotageUntil && t >= sabotageUntil) { storedYm = Math.min(storedYm * 2, 2.0); sabotageUntil = 0; }
    let got: { iron: number; fuel: number; crystal: number };
    if (mode === "current") {
      const b = M.BIOME_YIELD[biome], k = (plot.richness / 100) * storedYm;
      got = { iron: Math.floor(20 * b.iron * k), fuel: Math.floor(12 * b.fuel * k), crystal: Math.floor(4 * b.crystal * k) };
    } else {
      const y = M.miningYield(plot, {}, t, rules); got = { iron: y.iron.total, fuel: y.fuel.total, crystal: y.crystal.total };
    }
    const total = got.iron + got.fuel + got.crystal, ratio = total > CAPACITY ? CAPACITY / total : 1;
    got = { iron: Math.floor(got.iron * ratio), fuel: Math.floor(got.fuel * ratio), crystal: Math.floor(got.crystal * ratio) };
    lastPerMine = got.iron + got.fuel + got.crystal;
    for (const r of ["iron", "fuel", "crystal"] as const) { bank[r] += got[r]; mined[r] += got[r]; }
    if (plot.richness > 40) plot.richness = Math.max(40, Math.floor(plot.richness - 0.5));
    if (plot.yieldUpgrades < rules.maxYieldUpgrades && bank.iron >= 75 && bank.fuel >= 50) {
      bank.iron -= 75; bank.fuel -= 50; plot.yieldUpgrades++; if (mode === "current") storedYm += 0.2;
    }
    const day = (t - T0) / DAY;
    if ([1, 7, 30].some((d) => day < d && day + cd / DAY >= d)) {
      const mult = mode === "current" ? storedYm : M.investmentMultiplier(plot, rules).total;
      out.push(`day ${String(Math.round(day + cd / DAY)).padStart(2)}: upgrades ${String(plot.yieldUpgrades).padStart(4)}, multiplier x${mult.toFixed(2).padStart(7)}, mined iron ${String(mined.iron).padStart(8)} fuel ${String(mined.fuel).padStart(8)} crystal ${String(mined.crystal).padStart(7)}, per mine ${lastPerMine}${lastPerMine >= CAPACITY - 2 ? " (storage-capped)" : ""}`);
    }
  }
  return out;
}

for (const biome of ["plains", "mountain", "desert"]) {
  console.log(`\n### ${biome}, starting richness 72`);
  console.log("CURRENT  (uncapped upgrades)"); for (const l of run("current", biome, 30)) console.log("  " + l);
  console.log("PROPOSED (5 upgrades, x2.5 investment, x4 combined)"); for (const l of run("proposed", biome, 30)) console.log("  " + l);
}
console.log("\n### plains, sabotaged 4 times a day for 30 days");
console.log("CURRENT  (stat mutation, lossy restore)"); for (const l of run("current", "plains", 30, 4)) console.log("  " + l);
console.log("PROPOSED (timed effect)"); for (const l of run("proposed", "plains", 30, 4)) console.log("  " + l);
