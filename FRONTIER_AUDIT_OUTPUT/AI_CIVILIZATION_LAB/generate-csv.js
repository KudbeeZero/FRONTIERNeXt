// Generate simulation results CSV — Phase 11 (fixed)
const { Simulation, runOldAI, runNewAI, FACTIONS } = require('./simulation.js');

const TURNS = 1000;
const SEEDS = Array.from({ length: 100 }, (_, i) => 1000 + i); // 100 independent seeds

let allRows = [];
let summaryRows = [];
let newAISummary = [];

for (const seed of SEEDS) {
  // New AI (fixed)
  const sim = new Simulation(seed);
  sim.run(TURNS);
  const summary = sim.getSummary();
  const history = sim.exportHistory();

  for (const name of FACTIONS) {
    const s = summary[name];
    newAISummary.push({
      seed, faction: name, turns: TURNS,
      territories: s.territories, resources: s.resources, troops: s.troops,
      morale: s.morale, militaryStrength: s.militaryStrength, researchLevel: s.researchLevel,
      buildings: s.buildings, commanders: s.commanders, totalBattles: s.totalBattles,
      wins: s.wins, losses: s.losses, winRate: s.winRate, expansions: s.expansions,
      attacksLaunched: s.attacksLaunched, attacksReceived: s.attacksReceived,
      recoveryEvents: s.recoveryEvents, archetype: s.archetype, ability: s.ability,
    });
  }

  // Sample history every 10 turns
  for (let i = 0; i < history.length; i += 10) {
    const h = history[i];
    allRows.push({ seed, turn: h.turn,
      nexus7: h["NEXUS-7"], kronos: h["KRONOS"],
      vanguard: h["VANGUARD"], spectre: h["SPECTRE"] });
  }
}

const fs = require('fs');

// Write new AI summary
const summaryHeader = Object.keys(newAISummary[0]).join(',');
const summaryLines = [summaryHeader, ...newAISummary.map(r => Object.values(r).join(','))];
fs.writeFileSync('AI_SIMULATION_RESULTS.csv', summaryLines.join('\n'));

// Write history
const historyHeader = 'seed,turn,nexus7,kronos,vanguard,spectre';
const historyLines = [historyHeader, ...allRows.map(r => `${r.seed},${r.turn},${r.nexus7},${r.kronos},${r.vanguard},${r.spectre}`)];
fs.writeFileSync('AI_SIMULATION_HISTORY.csv', historyLines.join('\n'));

// Analysis
console.log(`Generated AI_SIMULATION_RESULTS.csv and AI_SIMULATION_HISTORY.csv`);
console.log(`\n=== NEW AI (100 seeds × 4 factions × ${TURNS} turns) ===`);

// Check win rates <= 100%
const badWinRates = newAISummary.filter(r => r.winRate !== 'N/A' && parseFloat(r.winRate) > 100);
console.log(`Win rates > 100%: ${badWinRates.length} (should be 0)`);

// Check zero-territory factions (recovery)
const zeroTerr = newAISummary.filter(r => r.territories === 0);
console.log(`Zero-territory factions: ${zeroTerr.length} (should be 0 with recovery)`);
if (zeroTerr.length > 0) console.log('  ', zeroTerr.slice(0, 5));

// Check territory distribution
const avgTerr = {};
for (const name of FACTIONS) {
  const t = newAISummary.filter(r => r.faction === name && r.territories > 0);
  avgTerr[name] = t.length > 0 ? (t.reduce((s, r) => s + r.territories, 0) / t.length).toFixed(1) : '0';
}
console.log(`Avg territories (seeds with >0):`, avgTerr);

// Battles
const totalBattles = newAISummary.reduce((s, r) => s + r.totalBattles, 0);
console.log(`Total battles across all seeds/factions: ${totalBattles}`);

// Show first seed summary
console.log(`\n=== Seed 1000 summary ===`);
console.table(newAISummary.filter(r => r.seed === 1000).map(r => ({
  faction: r.faction, terr: r.territories, battles: r.totalBattles,
  wins: r.wins, losses: r.losses, winRate: r.winRate,
  archetype: r.archetype, recoveries: r.recoveryEvents
})));
