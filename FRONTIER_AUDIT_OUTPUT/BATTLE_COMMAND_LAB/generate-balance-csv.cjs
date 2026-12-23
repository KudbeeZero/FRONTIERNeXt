// Regenerates BATTLE_BALANCE_RESULTS.csv from BATTLE_COMMAND_ENGINE.js (live-parity engine).
//   node generate-balance-csv.cjs > BATTLE_BALANCE_RESULTS.csv
// sampledWinRate% = share of seeded trials won; exactWinRate% = k/21 winning rolls (what a player should see).
// orbital_hazard is a PROPOSED scenario: the live resolver supports it but no live caller enables it.
const E = require("./BATTLE_COMMAND_ENGINE.js");
const SCENARIOS = [
  { scenario: "baseline", troops: 30, defenseLevel: 20, iron: 20, fuel: 20, commanderBonus: 0 },
  { scenario: "commander_boost", troops: 30, defenseLevel: 20, iron: 20, fuel: 20, commanderBonus: 40 },
  { scenario: "heavy_defense", troops: 30, defenseLevel: 35, iron: 20, fuel: 20, commanderBonus: 0 },
  { scenario: "morale_debuff", troops: 30, defenseLevel: 20, iron: 20, fuel: 20, commanderBonus: 0, moraleDebuff: true },
  { scenario: "defender_radar", troops: 30, defenseLevel: 20, iron: 20, fuel: 20, commanderBonus: 0, radar: true },
  { scenario: "orbital_hazard_PROPOSED", troops: 30, defenseLevel: 20, iron: 20, fuel: 20, commanderBonus: 0, orbitalHazard: true },
];
const f2 = (v) => (Math.round(v * 100) / 100).toFixed(2);
console.log("scenario,biome,defenseMod,trials,troops,defenseLevel,iron,fuel,commanderBonus,moraleDebuff,defenderRadar,orbitalHazard,attackerWins,sampledWinRate%,exactWinRate%,avgAttackerPower,avgDefenderPower");
for (const s of SCENARIOS) {
  for (const r of E.simulateBalance({ ...s, trials: 3000 })) {
    console.log([s.scenario, r.biome, r.defenseMod.toFixed(2), r.trials, s.troops, s.defenseLevel, s.iron, s.fuel, s.commanderBonus,
      !!s.moraleDebuff, !!s.radar, !!s.orbitalHazard, r.wins, f2(r.winRate * 100), f2(r.exactWinRate * 100), f2(r.avgAttackerPower), f2(r.avgDefenderPower)].join(","));
  }
}
