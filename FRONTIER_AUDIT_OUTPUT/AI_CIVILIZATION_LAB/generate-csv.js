// Generate simulation results CSV
const { Simulation } = require('./simulation.js');

const TURNS = 1000;
const SEEDS = [42, 123, 456, 789, 1000];

// Run simulations and collect data
let allRows = [];
let summaryRows = [];

for (const seed of SEEDS) {
  const sim = new Simulation(seed);
  sim.run(TURNS);
  const summary = sim.getSummary();
  const history = sim.exportHistory();

  // Summary row
  for (const name of ["NEXUS-7", "KRONOS", "VANGUARD", "SPECTRE"]) {
    const s = summary[name];
    summaryRows.push({
      seed, faction: name, turns: TURNS,
      territories: s.territories, resources: s.resources, troops: s.troops,
      morale: s.morale, militaryStrength: s.militaryStrength, researchLevel: s.researchLevel,
      buildings: s.buildings, commanders: s.commanders, totalBattles: s.totalBattles,
      wins: s.wins, losses: s.losses, winRate: s.winRate, expansions: s.expansions,
      attacksLaunched: s.attacksLaunched, attacksReceived: s.attacksReceived,
    });
  }

  // History rows (sample every 10 turns)
  for (let i = 0; i < history.length; i += 10) {
    const h = history[i];
    allRows.push({
      seed, turn: h.turn,
      nexus7: h["NEXUS-7"], kronos: h["KRONOS"],
      vanguard: h["VANGUARD"], spectre: h["SPECTRE"],
    });
  }
}

// Write summary CSV
const fs = require('fs');
const summaryHeader = Object.keys(summaryRows[0]).join(',');
const summaryLines = [summaryHeader, ...summaryRows.map(r => Object.values(r).join(','))];
fs.writeFileSync('AI_SIMULATION_RESULTS.csv', summaryLines.join('\n'));

// Write history CSV
const historyHeader = 'seed,turn,nexus7,kronos,vanguard,spectre';
const historyLines = [historyHeader, ...allRows.map(r => `${r.seed},${r.turn},${r.nexus7},${r.kronos},${r.vanguard},${r.spectre}`)];
fs.writeFileSync('AI_SIMULATION_HISTORY.csv', historyLines.join('\n'));

console.log('Generated AI_SIMULATION_RESULTS.csv and AI_SIMULATION_HISTORY.csv');
console.log('\nSummary:');
console.table(summaryRows);
