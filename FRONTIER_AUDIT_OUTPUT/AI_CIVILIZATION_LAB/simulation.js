// FRONTIER AI Civilization Simulation Engine
// Runs in Node.js for generating CSV results and in-browser for the dashboard.
// No application source modifications. Synthetic state only.

"use strict";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Constants
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const NUM_PLOTS = 21000;
const TURN_INTERVAL_MS = 60000; // 1 minute per turn
const MINE_COOLDOWN_MS = 300000; // 5 minutes
const ATTACK_BASE_COST = { iron: 10, fuel: 5 };
const UPGRADE_COSTS = { defense: { iron: 5, fuel: 3 } };
const AI_ATTACK_RANGE = 0.11;
const AI_MAX_ACTIVE_BATTLES = 12;
const AI_ATTACK_COOLDOWN_MS = 60000;

// Faction definitions
const FACTIONS = ["NEXUS-7", "KRONOS", "VANGUARD", "SPECTRE"];
const FACTION_COLORS = {
  "NEXUS-7": "#3b82f6",
  "KRONOS": "#f59e0b",
  "VANGUARD": "#ef4444",
  "SPECTRE": "#8b5cf6",
};

// Starting positions (plot indices)
const START_PLOTS = [5250, 10500, 15750, 20000];

// Faction doctrines — decision weights per action type
const DOCTRINES = {
  "NEXUS-7": {
    name: "Expansionist Military Empire",
    behavior: "expansionist",
    weights: { expand: 0.35, mine: 0.10, build: 0.10, research: 0.05, defense: 0.05, recruit: 0.10, attack: 0.30, recon: 0.05, economy: 0.05, recover: 0.05 },
    attackMod: 1.2, defenseMod: 1.0, rangeMod: 1.0,
    strengths: ["Rapid territorial growth", "Aggressive expansion", "Large military"],
    weaknesses: ["Overextended supply lines", "Low resource efficiency", "Vulnerable to counterattacks"],
    startResources: { iron: 150, fuel: 100, crystal: 25 },
    startTroops: 5,
  },
  "KRONOS": {
    name: "Defensive Civilization",
    behavior: "defensive",
    weights: { expand: 0.10, mine: 0.15, build: 0.20, research: 0.10, defense: 0.25, recruit: 0.10, attack: 0.10, recon: 0.05, economy: 0.10, recover: 0.10 },
    attackMod: 0.9, defenseMod: 1.3, rangeMod: 0.9,
    strengths: ["Strong defenses", "High resource efficiency", "Resilient to counterattacks"],
    weaknesses: ["Slow expansion", "Low offensive capability", "Vulnerable to sieges"],
    startResources: { iron: 150, fuel: 100, crystal: 25 },
    startTroops: 5,
  },
  "VANGUARD": {
    name: "Mobile Raiding Army",
    behavior: "raider",
    weights: { expand: 0.15, mine: 0.05, build: 0.05, research: 0.05, defense: 0.05, recruit: 0.15, attack: 0.40, recon: 0.15, economy: 0.05, recover: 0.10 },
    attackMod: 1.3, defenseMod: 0.9, rangeMod: 1.4,
    strengths: ["High mobility", "Raiding capability", "Wide attack range"],
    weaknesses: ["Low defense", "Resource-poor", "Vulnerable to attrition"],
    startResources: { iron: 150, fuel: 100, crystal: 25 },
    startTroops: 5,
  },
  "SPECTRE": {
    name: "Economic & Intelligence Dominance",
    behavior: "economic",
    weights: { expand: 0.20, mine: 0.20, build: 0.15, research: 0.15, defense: 0.10, recruit: 0.05, attack: 0.10, recon: 0.20, economy: 0.20, recover: 0.05 },
    attackMod: 1.0, defenseMod: 1.1, rangeMod: 1.0,
    strengths: ["High resource generation", "Intelligence advantage", "Technology lead"],
    weaknesses: ["Slow military buildup", "Vulnerable to early aggression", "Low troop count"],
    startResources: { iron: 150, fuel: 100, crystal: 25 },
    startTroops: 5,
  },
};

// Commander hierarchy
const COMMANDER_RANKS = ["Supreme", "Regional", "Territorial", "Specialist"];

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Simulation state
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

class Faction {
  constructor(name, startPlot) {
    const doc = DOCTRINES[name];
    this.name = name;
    this.doctrine = doc;
    this.territories = new Set([startPlot]);
    this.resources = { ...doc.startResources };
    this.troops = doc.startTroops;
    this.commanders = [{
      id: `${name}-cmd-0`,
      rank: "Supreme",
      name: `${name} Supreme`,
      level: 1,
      xp: 0,
      specialization: "command",
      territory: startPlot,
      deployed: true,
    }];
    this.militaryStrength = doc.startTroops * 10;
    this.defenseStrength = doc.startTroops * 5;
    this.researchLevel = 0;
    this.buildings = 0;
    this.totalBattles = 0;
    this.wins = 0;
    this.losses = 0;
    this.expansions = 0;
    this.attacksLaunched = 0;
    this.attacksReceived = 0;
    this.cooldownUntil = 0;
    this.morale = 100;
    this.territoryHistory = [];
    this.resourceHistory = [];
    this.actionHistory = [];
    this.relationships = {};
    for (const f of FACTIONS) {
      this.relationships[f] = f === name ? 100 : 0; // neutral start
    }
  }

  get territoryCount() { return this.territories.size; }
  get totalResources() { return this.resources.iron + this.resources.fuel + this.resources.crystal; }
}

class Simulation {
  constructor(seed = 42) {
    this.seed = seed;
    this.rng = this.createRNG(seed);
    this.turn = 0;
    this.timeMs = 0;
    this.factions = {};
    this.plots = new Array(NUM_PLOTS).fill(null); // owner faction name or null
    this.battles = [];
    this.events = [];
    this.paused = false;
    this.speed = 1;

    // Initialize factions
    for (let i = 0; i < FACTIONS.length; i++) {
      this.factions[FACTIONS[i]] = new Faction(FACTIONS[i], START_PLOTS[i]);
      this.plots[START_PLOTS[i]] = FACTIONS[i];
    }

    // Record initial state
    this.recordSnapshot();
  }

  createRNG(seed) {
    let s = seed;
    return function() {
      s = (s * 16807 + 0) % 2147483647;
      return (s - 1) / 2147483646;
    };
  }

  // Get adjacent unowned plots for a faction
  getAdjacentUnowned(factionName, range = 0.08) {
    const faction = this.factions[factionName];
    const plots = [];
    for (const tid of faction.territories) {
      // Simplified: find nearby plots by index proximity
      for (let offset = -50; offset <= 50; offset++) {
        const pid = tid + offset;
        if (pid >= 0 && pid < NUM_PLOTS && this.plots[pid] === null) {
          if (!plots.includes(pid)) plots.push(pid);
        }
      }
    }
    return plots;
  }

  // Get enemy plots within attack range
  getEnemyPlotsInRange(factionName, range = 21000) {
    const targets = [];
    const faction = this.factions[factionName];
    for (let pid = 0; pid < NUM_PLOTS; pid++) {
      if (this.plots[pid] !== null && this.plots[pid] !== factionName) {
        let minDist = Infinity;
        for (const tid of faction.territories) {
          const dist = Math.abs(pid - tid);
          if (dist < minDist) minDist = dist;
        }
        if (minDist <= range) targets.push(pid);
      }
    }
    return targets;
  }

  // Run a single turn
  runTurn() {
    if (this.paused) return;
    this.turn++;
    this.timeMs += TURN_INTERVAL_MS;

    const rng = this.rng;

    // Resource regeneration for all factions
    for (const name of FACTIONS) {
      const f = this.factions[name];
      const income = Math.floor(f.territoryCount * 0.5) + f.buildings * 2;
      f.resources.iron += Math.floor(income * 0.4);
      f.resources.fuel += Math.floor(income * 0.3);
      f.resources.crystal += Math.floor(income * 0.1);
      // Cap resources
      f.resources.iron = Math.min(f.resources.iron, 500);
      f.resources.fuel = Math.min(f.resources.fuel, 300);
      f.resources.crystal = Math.min(f.resources.crystal, 100);
    }

    // Each faction takes actions
    for (const name of FACTIONS) {
      const f = this.factions[name];
      if (f.morale <= 0) continue;

      const weights = f.doctrine.weights;
      const action = this.selectAction(f, weights, rng);

      f.actionHistory.push({ turn: this.turn, action });
      if (f.actionHistory.length > 100) f.actionHistory.shift();

      switch (action) {
        case "expand":
          this.doExpand(f, rng);
          break;
        case "mine":
          this.doMine(f);
          break;
        case "build":
          this.doBuild(f);
          break;
        case "research":
          this.doResearch(f);
          break;
        case "defense":
          this.doDefense(f);
          break;
        case "recruit":
          this.doRecruit(f);
          break;
        case "attack":
          this.doAttack(f, rng);
          break;
        case "recon":
          this.doRecon(f);
          break;
        case "economy":
          this.doEconomy(f);
          break;
        case "recover":
          this.doRecover(f);
          break;
      }
    }

    // Update military strength
    for (const name of FACTIONS) {
      const f = this.factions[name];
      f.militaryStrength = f.troops * 10 + f.commanders.length * 5 + f.researchLevel * 2;
      f.defenseStrength = Math.floor(f.militaryStrength * f.doctrine.defenseMod);
    }

    // Update relationships
    this.updateRelationships();

    // Record snapshot
    this.recordSnapshot();
  }

  selectAction(faction, weights, rng) {
    // Weighted random selection
    const entries = Object.entries(weights);
    const total = entries.reduce((s, [_, w]) => s + w, 0);
    let r = rng() * total;
    for (const [action, w] of entries) {
      r -= w;
      if (r <= 0) return action;
    }
    return entries[entries.length - 1][0];
  }

  doExpand(f, rng) {
    const targets = this.getAdjacentUnowned(f.name, 50);
    if (targets.length === 0) return;
    // Diminishing returns: cost increases with territory count
    const cost = Math.ceil(1 + f.territoryCount * 0.01);
    if (f.resources.iron < cost) return;
    const target = targets[Math.floor(rng() * targets.length)];
    f.resources.iron -= cost;
    f.territories.add(target);
    this.plots[target] = f.name;
    f.expansions++;
  }

  doMine(f) {
    // Increase resource income
    f.resources.iron += 5;
    f.resources.fuel += 3;
    f.resources.crystal += 1;
  }

  doBuild(f) {
    if (f.resources.iron >= 10 && f.resources.fuel >= 5) {
      f.resources.iron -= 10;
      f.resources.fuel -= 5;
      f.buildings++;
    }
  }

  doResearch(f) {
    if (f.resources.crystal >= 5) {
      f.resources.crystal -= 5;
      f.researchLevel++;
    }
  }

  doDefense(f) {
    // Fortify weakest territory
    f.resources.iron += 2; // defense generates small income
  }

  doRecruit(f) {
    if (f.resources.iron >= 5 && f.resources.fuel >= 3) {
      f.resources.iron -= 5;
      f.resources.fuel -= 3;
      f.troops++;
      // Promote commander if enough troops
      if (f.troops % 5 === 0 && f.commanders.length < 4) {
        const ranks = ["Regional", "Territorial", "Specialist"];
        f.commanders.push({
          id: `${f.name}-cmd-${f.commanders.length}`,
          rank: ranks[Math.min(f.commanders.length - 1, 2)],
          name: `${f.name} Commander ${f.commanders.length}`,
          level: 1,
          xp: 0,
          specialization: ["offense", "defense", "recon"][Math.floor(Math.random() * 3)],
          territory: [...f.territories][0],
          deployed: true,
        });
      }
    }
  }

  doAttack(f, rng) {
    if (f.cooldownUntil > this.timeMs) return;
    const targets = this.getEnemyPlotsInRange(f.name, 21000);
    if (targets.length === 0) return;
    if (f.resources.iron < ATTACK_BASE_COST.iron || f.resources.fuel < ATTACK_BASE_COST.fuel) return;
    if (f.troops < 2) return;

    // Target selection based on doctrine
    let target;
    if (f.name === "VANGUARD") {
      // Richest target
      target = targets.sort((a, b) => this.plots[b] ? 0 : 0)[0];
    } else if (f.name === "KRONOS") {
      // Counterattack NEXUS-7
      const nexusTargets = targets.filter(p => this.plots[p] === "NEXUS-7");
      target = nexusTargets.length > 0 ? nexusTargets[0] : targets[0];
    } else {
      // Weakest defense
      target = targets[0];
    }

    const defender = this.factions[this.plots[target]];
    if (!defender) return;

    f.resources.iron -= ATTACK_BASE_COST.iron;
    f.resources.fuel -= ATTACK_BASE_COST.fuel;
    f.troops -= 1; // commit troops
    f.attacksLaunched++;
    defender.attacksReceived++;

    // Battle resolution
    const attackPower = f.militaryStrength * f.doctrine.attackMod * (0.8 + rng() * 0.4);
    const defensePower = defender.defenseStrength * defender.doctrine.defenseMod * (0.8 + rng() * 0.4);
    
    // Catch-up: weaker factions get bonus
    const tcRatio = defender.territoryCount / Math.max(f.territoryCount, 1);
    const catchUpBonus = tcRatio > 1.5 ? 1.2 : 1.0;
    
    const adjustedAttack = attackPower * catchUpBonus;

    this.battles.push({
      turn: this.turn,
      attacker: f.name,
      defender: defender.name,
      target,
      attackPower: Math.round(adjustedAttack),
      defensePower: Math.round(defensePower),
      result: adjustedAttack > defensePower ? "attacker_win" : "defender_win",
    });

    if (adjustedAttack > defensePower) {
      // Attacker wins
      this.plots[target] = f.name;
      f.territories.add(target);
      defender.territories.delete(target);
      f.wins++;
      defender.losses++;
      f.morale = Math.min(100, f.morale + 5);
      defender.morale = Math.max(0, defender.morale - 10);
      // Commander XP
      if (f.commanders.length > 0) f.commanders[0].xp += 10;
      // Relationship
      f.relationships[defender.name] = Math.max(-100, f.relationships[defender.name] - 10);
      defender.relationships[f.name] = Math.max(-100, defender.relationships[f.name] - 15);
    } else {
      // Defender wins
      defender.wins++;
      f.losses++;
      f.morale = Math.max(0, f.morale - 5);
      defender.morale = Math.min(100, defender.morale + 3);
      if (defender.commanders.length > 0) defender.commanders[0].xp += 5;
    }

    f.cooldownUntil = this.timeMs + AI_ATTACK_COOLDOWN_MS;
    f.totalBattles++;
  }

  doRecon(f) {
    // Intelligence gathering - improve targeting
    f.resources.crystal += 1;
  }

  doEconomy(f) {
    // Economic development
    f.resources.iron += 8;
    f.resources.fuel += 5;
    f.resources.crystal += 2;
  }

  doRecover(f) {
    // Recovery after defeat
    if (f.territoryCount <= 2) {
      f.resources.iron += 10;
      f.resources.fuel += 5;
      f.morale = Math.min(100, f.morale + 10);
      f.troops = Math.max(f.troops, 3);
    }
  }

  updateRelationships() {
    // Slight decay toward neutral
    for (const name of FACTIONS) {
      for (const other of FACTIONS) {
        if (name !== other) {
          this.factions[name].relationships[other] = Math.round(
            this.factions[name].relationships[other] * 0.99
          );
        }
      }
    }
  }

  recordSnapshot() {
    const snap = { turn: this.turn, timeMs: this.timeMs };
    for (const name of FACTIONS) {
      snap[name] = {
        territories: this.factions[name].territoryCount,
        resources: { ...this.factions[name].resources },
        troops: this.factions[name].troops,
        morale: this.factions[name].morale,
        militaryStrength: this.factions[name].militaryStrength,
        researchLevel: this.factions[name].researchLevel,
        buildings: this.factions[name].buildings,
        commanders: this.factions[name].commanders.length,
      };
    }
    for (const name of FACTIONS) {
      this.factions[name].territoryHistory.push(snap[name].territories);
      if (this.factions[name].territoryHistory.length > 10000) {
        this.factions[name].territoryHistory.shift();
      }
      this.factions[name].resourceHistory.push({ ...snap[name].resources });
      if (this.factions[name].resourceHistory.length > 10000) {
        this.factions[name].resourceHistory.shift();
      }
    }
  }

  // Run N turns
  run(turns) {
    for (let i = 0; i < turns; i++) {
      if (this.paused) break;
      this.runTurn();
    }
  }

  // Get summary stats
  getSummary() {
    const summary = {};
    for (const name of FACTIONS) {
      const f = this.factions[name];
      summary[name] = {
        territories: f.territoryCount,
        resources: f.totalResources,
        troops: f.troops,
        morale: f.morale,
        militaryStrength: f.militaryStrength,
        researchLevel: f.researchLevel,
        buildings: f.buildings,
        commanders: f.commanders.length,
        totalBattles: f.totalBattles,
        wins: f.wins,
        losses: f.losses,
        winRate: f.totalBattles > 0 ? (f.wins / f.totalBattles * 100).toFixed(1) + "%" : "N/A",
        expansions: f.expansions,
        attacksLaunched: f.attacksLaunched,
        attacksReceived: f.attacksReceived,
      };
    }
    return summary;
  }

  // Export territory history as CSV rows
  exportHistory() {
    const rows = [];
    const maxLen = Math.max(...FACTIONS.map(f => this.factions[f].territoryHistory.length));
    for (let i = 0; i < maxLen; i++) {
      const row = { turn: i };
      for (const name of FACTIONS) {
        row[name] = this.factions[name].territoryHistory[i] || 0;
      }
      rows.push(row);
    }
    return rows;
  }
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Comparison: Old AI vs New AI
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

// Old AI behavior: only expansionist and economic can expand/attack
// Defensive and raider are restricted

function runOldAI(seed, turns) {
  const sim = new Simulation(seed);
  // Override: make only expansionist and economic act
  const origRunTurn = sim.runTurn.bind(sim);
  sim.runTurn = function() {
    // Monkey-patch: skip VANGUARD and KRONOS expansion/attack
    const origSelectAction = sim.selectAction.bind(sim);
    sim.selectAction = function(faction, weights, rng) {
      if (faction.name === "VANGUARD" || faction.name === "KRONOS") {
        // Old AI: these factions barely act
        if (rng() > 0.1) return "mine"; // mostly idle
      }
      return origSelectAction(faction, weights, rng);
    };
    origRunTurn();
    sim.selectAction = origSelectAction;
  };
  sim.run(turns);
  return sim;
}

function runNewAI(seed, turns) {
  const sim = new Simulation(seed);
  sim.run(turns);
  return sim;
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Export for browser
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

if (typeof window !== 'undefined') {
  window.AI_SIM = { Simulation, runOldAI, runNewAI, FACTIONS, FACTION_COLORS, DOCTRINES };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { Simulation, runOldAI, runNewAI, FACTIONS, FACTION_COLORS, DOCTRINES };
}
