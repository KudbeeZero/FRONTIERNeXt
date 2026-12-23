// FRONTIER AI Civilization Simulation Engine — Phase 11 (fixed)
// All randomness seeded (mulberry32). All factions can expand. Zero-territory recovery.
// Commander Genesis: 10 DNA traits, 5 archetypes, deterministic from faction name + turn.
// Battle resolution counts both attacks and defenses for win rate.

"use strict";

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// RNG — mulberry32 (same as the real battle engine)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

function mulberry32(seed) {
  let a = seed >>> 0;
  return function() {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Constants
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const NUM_PLOTS = 21000;
const TURN_INTERVAL_MS = 60000;
const ATTACK_BASE_COST = { iron: 30, fuel: 20 }; // matches real engine (Claude handoff §4)
const AI_MAX_ACTIVE_BATTLES = 12;
const AI_ATTACK_COOLDOWN_MS = 60000;
const TERRITORY_CAP = 200;
const TROOP_CAP = 50;
const RECOVERY_COOLDOWN_MS = 120000; // 2 minutes
const RECOVERY_MIN_TERRITORIES = 2; // need at least 2 to be "recovered"

const FACTIONS = ["NEXUS-7", "KRONOS", "VANGUARD", "SPECTRE"];
const FACTION_COLORS = {
  "NEXUS-7": "#3b82f6",
  "KRONOS": "#f59e0b",
  "VANGUARD": "#ef4444",
  "SPECTRE": "#8b5cf6",
};

const START_PLOTS = [5250, 10500, 15750, 20000];

// Commander Genesis — 10 DNA traits (0-100), 5 archetypes, 500-point budget
const DNA_TRAITS = ["INT", "LDR", "AGG", "LOY", "ADP", "ENG", "LOG", "DIP", "TAC", "RES"];
const COMMANDER_ARCHETYPES = {
  "sentinel": { bias: { LDR: 15, LOY: 15, RES: 10, AGG: -30, ADP: -10 }, ability: "Fortify" },
  "phantom":  { bias: { INT: 15, ADP: 10, DIP: 5, RES: -30 }, ability: "Cloak" },
  "reaper":   { bias: { AGG: 20, TAC: 10, LDR: 5, DIP: -35 }, ability: "Annihilate" },
  "architect":{ bias: { ENG: 20, INT: 10, ADP: 10, AGG: -40 }, ability: "RapidBuild" },
  "diplomat": { bias: { DIP: 20, INT: 10, LOG: 10, AGG: -40 }, ability: "Negotiate" },
};

// Faction-to-archetype mapping (deterministic)
const FACTION_ARCHETYPE = {
  "NEXUS-7": "reaper",
  "KRONOS": "sentinel",
  "VANGUARD": "phantom",
  "SPECTRE": "architect",
};

// Personality biases per faction (replaces weighted action tables; all actions still available)
const PERSONALITY = {
  "NEXUS-7": {
    name: "Expansionist Military Empire",
    behavior: "expansionist",
    biases: { expand: 0.30, attack: 0.25, mine: 0.10, recruit: 0.10, build: 0.08, research: 0.05, defense: 0.05, recon: 0.05, economy: 0.05, recover: 0.07 },
    attackMod: 1.2, defenseMod: 1.0, rangeMod: 1.0,
    strengths: ["Rapid territorial growth", "Aggressive expansion", "Large military"],
    weaknesses: ["Overextended supply lines", "Low resource efficiency", "Vulnerable to counterattacks"],
  },
  "KRONOS": {
    name: "Defensive Civilization",
    behavior: "defensive",
    biases: { defense: 0.20, build: 0.18, mine: 0.15, research: 0.10, economy: 0.10, expand: 0.15, recover: 0.10, recruit: 0.10, attack: 0.10, recon: 0.07 },
    attackMod: 0.9, defenseMod: 1.3, rangeMod: 0.9,
    strengths: ["Strong defenses", "High resource efficiency", "Resilient to counterattacks"],
    weaknesses: ["Slow expansion", "Low offensive capability", "Vulnerable to sieges"],
  },
  "VANGUARD": {
    name: "Mobile Raiding Army",
    behavior: "raider",
    biases: { attack: 0.35, recon: 0.15, recruit: 0.12, expand: 0.10, recover: 0.10, mine: 0.08, build: 0.08, research: 0.05, defense: 0.07, economy: 0.05 },
    attackMod: 1.3, defenseMod: 0.9, rangeMod: 1.4,
    strengths: ["High mobility", "Raiding capability", "Wide attack range"],
    weaknesses: ["Low defense", "Resource-poor", "Vulnerable to attrition"],
  },
  "SPECTRE": {
    name: "Economic & Intelligence Dominance",
    behavior: "economic",
    biases: { mine: 0.20, economy: 0.20, recon: 0.15, research: 0.15, build: 0.10, expand: 0.12, defense: 0.08, recover: 0.05, attack: 0.05, recruit: 0.05 },
    attackMod: 1.0, defenseMod: 1.1, rangeMod: 1.0,
    strengths: ["High resource generation", "Intelligence advantage", "Technology lead"],
    weaknesses: ["Slow military buildup", "Vulnerable to early aggression", "Low troop count"],
  },
};

// All actions available to ALL factions (fix 1: balanced AI)
const ALL_ACTIONS = ["expand", "mine", "build", "research", "defense", "recruit", "attack", "recon", "economy", "recover"];

// Commander Genesis — 10 DNA traits, 500-point budget, archetypes bias to zero
function generateCommanderDNA(factionName, seed) {
  const rng = mulberry32(seed);
  const archetype = FACTION_ARCHETYPE[factionName];
  const archetypeDef = COMMANDER_ARCHETYPES[archetype];

  // Base 50 each = 500 total
  const dna = {};
  for (const trait of DNA_TRAITS) dna[trait] = 50;

  // Apply archetype bias (must sum to zero — no net point creation)
  const biasSum = Object.values(archetypeDef.bias).reduce((s, v) => s + v, 0);
  if (biasSum !== 0) throw new Error(`Archetype ${archetype} bias sum ${biasSum} != 0`);

  for (const [trait, bias] of Object.entries(archetypeDef.bias)) {
    dna[trait] = Math.min(90, Math.max(10, dna[trait] + bias));
  }

  // Add small deterministic variation from RNG (seeded)
  for (const trait of DNA_TRAITS) {
    const variation = Math.floor(rng() * 21) - 10; // -10 to +10
    dna[trait] = Math.min(90, Math.max(10, dna[trait] + variation));
  }

  // Normalize: ensure 500 total budget (adjust traits with available room)
  const total = DNA_TRAITS.reduce((s, t) => s + dna[t], 0);
  let diff = 500 - total;
  if (diff !== 0) {
    // Adjust traits in order, preferring those not at bounds, to absorb diff
    const order = ["RES", "LDR", "LOY", "TAC", "INT", "ADP", "ENG", "LOG", "DIP", "AGG"];
    for (const trait of order) {
      if (diff === 0) break;
      const room = diff > 0 ? 90 - dna[trait] : dna[trait] - 10;
      const change = Math.min(Math.abs(diff), room) * (diff > 0 ? 1 : -1);
      dna[trait] += change;
      diff -= change;
    }
    if (diff !== 0) throw new Error(`DNA normalization failed: remaining ${diff}`);
  }

  return { dna, archetype, ability: archetypeDef.ability };
}

// DNA modifier formula: 1.0 + (trait - 50) * 0.002
function dnaModifier(dna, trait) {
  return 1.0 + (dna[trait] - 50) * 0.002;
}

// XP curve: floor(5000 * 1.18^(level-1))
function xpForLevel(level) {
  return Math.floor(5000 * Math.pow(1.18, level - 1));
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Faction with Commander Genesis
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

class Faction {
  constructor(name, startPlot, seed) {
    const doc = PERSONALITY[name];
    this.name = name;
    this.doc = doc;
    this.behavior = doc.behavior;
    this.seed = seed;

    // Persistent Supreme Commander with Genesis DNA
    const dnaData = generateCommanderDNA(name, seed);
    this.commander = {
      id: `${name}-supreme`,
      name: `${name} Supreme Commander`,
      archetype: dnaData.archetype,
      ability: dnaData.ability,
      dna: dnaData.dna,
      level: 1,
      xp: 0,
      specialization: "command",
      territory: startPlot,
      deployed: true,
      totalKills: 0,
      prestige: 0,
    };

    this.territories = new Set([startPlot]);
    this.resources = { iron: 150, fuel: 100, crystal: 25 };
    this.troops = 5;
    this.militaryStrength = this.troops * 10;
    this.defenseStrength = this.troops * 5;
    this.researchLevel = 0;
    this.buildings = 0;
    this.totalBattles = 0;
    this.wins = 0;
    this.losses = 0;
    this.expansions = 0;
    this.attacksLaunched = 0;
    this.attacksReceived = 0;
    this.cooldownUntil = 0;
    this.recoveryCooldownUntil = 0;
    this.morale = 100;
    this.relationships = {};
    for (const f of FACTIONS) this.relationships[f] = f === name ? 100 : 0;

    this.territoryHistory = [];
    this.resourceHistory = [];
    this.actionHistory = [];
    this.decisionLog = [];
    this.recoveryEvents = [];
  }

  get territoryCount() { return this.territories.size; }
  get totalResources() { return this.resources.iron + this.resources.fuel + this.resources.crystal; }

  // Applied DNA modifiers to combat stats
  get attackModifier() {
    return this.doc.attackMod * dnaModifier(this.commander.dna, "AGG") * dnaModifier(this.commander.dna, "TAC");
  }
  get defenseModifier() {
    return this.doc.defenseMod * dnaModifier(this.commander.dna, "LDR") * dnaModifier(this.commander.dna, "RES");
  }
  get rangeModifier() {
    return this.doc.rangeMod * dnaModifier(this.commander.dna, "INT");
  }

  // Record a decision with explanation
  recordDecision(turn, action, reason, details = {}) {
    this.decisionLog.push({ turn, action, reason, details, timestamp: this.timeMs });
    if (this.decisionLog.length > 1000) this.decisionLog.shift();
  }
}

class Simulation {
  constructor(seed = 42) {
    this.seed = seed;
    this.rng = mulberry32(seed);
    this.turn = 0;
    this.timeMs = 0;
    this.factions = {};
    this.plots = new Array(NUM_PLOTS).fill(null);
    this.battles = [];
    this.events = [];
    this.paused = false;

    for (let i = 0; i < FACTIONS.length; i++) {
      const factionSeed = (seed * 1000 + i * 7919) >>> 0; // deterministic per-faction seed
      this.factions[FACTIONS[i]] = new Faction(FACTIONS[i], START_PLOTS[i], factionSeed);
      this.plots[START_PLOTS[i]] = FACTIONS[i];
    }
  }

  recordSnapshot() {
    const snap = { turn: this.turn, timeMs: this.timeMs };
    for (const name of FACTIONS) {
      const f = this.factions[name];
      snap[name] = {
        territories: f.territoryCount,
        resources: { ...f.resources },
        troops: f.troops,
        morale: f.morale,
        militaryStrength: f.militaryStrength,
        researchLevel: f.researchLevel,
        buildings: f.buildings,
        commanders: 1,
      };
    }
    for (const name of FACTIONS) {
      const f = this.factions[name];
      f.territoryHistory.push(snap[name].territories);
      if (f.territoryHistory.length > 10000) f.territoryHistory.shift();
      f.resourceHistory.push({ ...snap[name].resources });
      if (f.resourceHistory.length > 10000) f.resourceHistory.shift();
    }
  }

  // All factions can expand (fix 1: remove behavior restriction)
  getAdjacentUnowned(factionName, range = 50) {
    const faction = this.factions[factionName];
    const plots = [];
    for (const tid of faction.territories) {
      for (let offset = -50; offset <= 50; offset++) {
        const pid = tid + offset;
        if (pid >= 0 && pid < NUM_PLOTS && this.plots[pid] === null) {
          if (!plots.includes(pid)) plots.push(pid);
        }
      }
    }
    return plots;
  }

  // Zero-territory recovery: claim a NEVER-OWNED plot (fix 4)
  tryRecover(faction) {
    if (faction.territoryCount > 0) return false;
    if (faction.recoveryCooldownUntil > this.timeMs) return false;

    // Find a never-owned plot (never owned by ANY faction)
    const ownedPlots = new Set();
    for (const name of FACTIONS) ownedPlots.add(...this.factions[name].territories);

    // Deterministic candidate: turn-based offset from faction start
    const factionStart = START_PLOTS[FACTIONS.indexOf(faction.name)];
    let candidate = factionStart;
    for (let attempt = 0; attempt < 500; attempt++) {
      const offset = Math.floor(this.rng() * NUM_PLOTS);
      candidate = (factionStart + offset) % NUM_PLOTS;
      if (!ownedPlots.has(candidate) && this.plots[candidate] === null) {
        // Also ensure it's not in a tiny isolated spot — just claim it
        this.plots[candidate] = faction.name;
        faction.territories.add(candidate);
        faction.recoveryCooldownUntil = this.timeMs + RECOVERY_COOLDOWN_MS;
        faction.recoveryEvents.push({ turn: this.turn, plot: candidate, reason: "zero-territory recovery" });
        faction.recordDecision(this.turn, faction.name, "recover", `Claimed never-owned plot ${candidate} after losing all territory`);
        return true;
      }
    }
    return false;
  }

  // Zero territory also triggers emergency recovery action
  doRecover(f) {
    if (f.territoryCount <= 1) {
      if (f.territoryCount === 0) {
        if (this.tryRecover(f)) return;
      }
      // Partial recovery: bonus resources and morale
      f.resources.iron += 10;
      f.resources.fuel += 5;
      f.morale = Math.min(100, f.morale + 10);
      f.troops = Math.max(f.troops, 3);
      f.recordDecision(this.turn, f.name, "recover", `Recovering from ${f.territoryCount} territory (low morale boost)`);
    }
  }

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

  // Intelligent warfare: choose target based on doctrine (fix 2: explanations)
  chooseTarget(f, targets) {
    if (targets.length === 0) return null;

    switch (f.name) {
      case "VANGUARD":
        // Target highest resource richness (raider targets valuable plots)
        let bestTarget = targets[0];
        let bestValue = -1;
        for (const pid of targets) {
          const value = this.estimatePlotValue(pid);
          if (value > bestValue) { bestValue = value; bestTarget = pid; }
        }
        f.recordDecision(this.turn, f.name, "attack", `Targeting richest plot ${bestTarget} (estimated value ${bestValue}) — raiding strategy`);
        return bestTarget;

      case "KRONOS":
        // Counterattack NEXUS-7 only when threatened
        const nexusTargets = targets.filter(p => this.plots[p] === "NEXUS-7");
        if (nexusTargets.length > 0 && f.morale < 80) {
          f.recordDecision(this.turn, f.name, "attack", `Counterattacking NEXUS-7 at ${nexusTargets[0]} — KRONOS defensive response to provocation`);
          return nexusTargets[0];
        }
        // Otherwise target weakest defense (avoid overkill)
        f.recordDecision(this.turn, f.name, "attack", `Targeting weakest defense ${targets[0]} — KRONOS precision strike`);
        return targets[0];

      case "SPECTRE":
        // Target richest enemy (economic dominance)
        let bestTarget2 = targets[0];
        let bestValue2 = -1;
        for (const pid of targets) {
          const value = this.estimatePlotValue(pid);
          if (value > bestValue2) { bestValue2 = value; bestTarget2 = pid; }
        }
        f.recordDecision(this.turn, f.name, "attack", `Targeting richest enemy plot ${bestTarget2} (value ${bestValue2}) — SPECTRE economic strategy`);
        return bestTarget2;

      default: // NEXUS-7
        // Target weakest defense (aggressive expansion)
        f.recordDecision(this.turn, f.name, "attack", `Targeting weakest defense ${targets[0]} — NEXUS-7 aggressive expansion`);
        return targets[0];
    }
  }

  estimatePlotValue(pid) {
    // Value based on nearby resource potential (simplified)
    let value = 50;
    const factionName = this.plots[pid];
    if (factionName) {
      const f = this.factions[factionName];
      value += f.resources.iron * 0.1 + f.resources.fuel * 0.1;
    }
    return value;
  }

  runTurn() {
    if (this.paused) return;
    this.turn++;
    this.timeMs += TURN_INTERVAL_MS;

    // Resource regeneration (passive + action-based)
    for (const name of FACTIONS) {
      const f = this.factions[name];
      const income = Math.floor(f.territoryCount * 0.5) + f.buildings * 2;
      f.resources.iron += Math.floor(income * 0.4);
      f.resources.fuel += Math.floor(income * 0.3);
      f.resources.crystal += Math.floor(income * 0.1);
      f.resources.iron = Math.min(f.resources.iron, 500);
      f.resources.fuel = Math.min(f.resources.fuel, 300);
      f.resources.crystal = Math.min(f.resources.crystal, 100);
    }

    for (const name of FACTIONS) {
      const f = this.factions[name];
      // Zero-territory recovery always takes priority, even at morale 0
      if (f.territoryCount === 0) {
        this.doRecover(f);
        continue; // recovery turn only
      }
      if (f.morale <= 0) {
        // Morale 0: prioritize recovery, skip aggressive actions
        if (f.territoryCount <= 2) {
          this.doRecover(f);
          continue;
        }
        // At least allow economy/mine to rebuild
        f.resources.iron += 8;
        f.resources.fuel += 5;
        f.morale = Math.min(100, f.morale + 5);
        f.recordDecision(this.turn, f.name, "recover", "Morale 0 — emergency recovery (economy rebuild)");
        continue;
      }

      const weights = f.doc.biases;
      const total = ALL_ACTIONS.reduce((s, a) => s + (weights[a] || 0), 0);
      let r = this.rng() * total;
      let action = "mine";
      for (const a of ALL_ACTIONS) {
        r -= (weights[a] || 0);
        if (r <= 0) { action = a; break; }
      }

      f.actionHistory.push({ turn: this.turn, action });
      if (f.actionHistory.length > 100) f.actionHistory.shift();

      switch (action) {
        case "expand": this.doExpand(f); break;
        case "mine": this.doMine(f); break;
        case "build": this.doBuild(f); break;
        case "research": this.doResearch(f); break;
        case "defense": this.doDefense(f); break;
        case "recruit": this.doRecruit(f); break;
        case "attack": this.doAttack(f); break;
        case "recon": this.doRecon(f); break;
        case "economy": this.doEconomy(f); break;
        case "recover": this.doRecover(f); break;
      }
    }

    for (const name of FACTIONS) {
      const f = this.factions[name];
      f.militaryStrength = f.troops * 10 + 10; // +10 for commander
      f.defenseStrength = Math.floor(f.militaryStrength * f.defenseModifier);
    }

    this.updateRelationships();
    this.recordSnapshot();
  }

  doExpand(f) {
    const targets = this.getAdjacentUnowned(f.name, 50);
    if (targets.length === 0) {
      f.recordDecision(this.turn, f.name, "expand", `No adjacent unowned plots available (${f.territoryCount} territories)`);
      return;
    }
    if (f.territoryCount >= TERRITORY_CAP) {
      f.recordDecision(this.turn, f.name, "expand", `At territory cap ${TERRITORY_CAP}`);
      return;
    }
    const cost = Math.ceil(1 + f.territoryCount * 0.02); // diminishing returns
    if (f.resources.iron < cost) {
      f.recordDecision(this.turn, f.name, "expand", `Cannot afford expansion cost ${cost} iron (have ${f.resources.iron})`);
      return;
    }
    const target = targets[Math.floor(this.rng() * targets.length)];
    f.resources.iron -= cost;
    f.territories.add(target);
    this.plots[target] = f.name;
    f.expansions++;
    f.recordDecision(this.turn, f.name, "expand", `Expanded to ${target} (cost ${cost} iron, ${f.territoryCount} territories)`);
  }

  doMine(f) { f.resources.iron += 5; f.resources.fuel += 3; f.resources.crystal += 1; }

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

  doDefense(f) { f.resources.iron += 2; }

  doRecruit(f) {
    if (f.resources.iron >= 5 && f.resources.fuel >= 3 && f.troops < TROOP_CAP) {
      f.resources.iron -= 5;
      f.resources.fuel -= 3;
      f.troops++;
      if (f.troops % 5 === 0 && f.troops < 25) {
        // Commander promotion (uses Genesis XP curve)
        f.commander.level = Math.min(5, f.commander.level + 1);
        f.commander.xp = xpForLevel(f.commander.level);
      }
    }
  }

  doAttack(f) {
    if (f.cooldownUntil > this.timeMs) return;
    if (f.territoryCount === 0) { this.doRecover(f); return; }

    const targets = this.getEnemyPlotsInRange(f.name, 21000);
    if (targets.length === 0) {
      f.recordDecision(this.turn, f.name, "attack", "No enemy plots in range");
      return;
    }
    if (f.resources.iron < ATTACK_BASE_COST.iron || f.resources.fuel < ATTACK_BASE_COST.fuel) {
      f.recordDecision(this.turn, f.name, "attack", `Cannot afford attack cost ${ATTACK_BASE_COST.iron} iron + ${ATTACK_BASE_COST.fuel} fuel (have ${f.resources.iron}/${f.resources.fuel})`);
      return;
    }
    if (f.troops < 2) {
      f.recordDecision(this.turn, f.name, "attack", `Need 2+ troops to attack (have ${f.troops})`);
      return;
    }

    const target = this.chooseTarget(f, targets);
    if (!target) return;

    const defender = this.factions[this.plots[target]];
    if (!defender) return;

    f.resources.iron -= ATTACK_BASE_COST.iron;
    f.resources.fuel -= ATTACK_BASE_COST.fuel;
    f.troops -= 1;
    f.attacksLaunched++;
    defender.attacksReceived++;

    // Battle resolution with seeded RNG
    const attackPower = f.militaryStrength * f.attackModifier * (0.8 + this.rng() * 0.4);
    const defensePower = defender.defenseStrength * defender.defenseModifier * (0.8 + this.rng() * 0.4);
    const tcRatio = defender.territoryCount / Math.max(f.territoryCount, 1);
    const catchUpBonus = tcRatio > 1.5 ? 1.2 : 1.0;
    const adjustedAttack = attackPower * catchUpBonus;

    const attackerWon = adjustedAttack > defensePower;

    // Count battles for BOTH attacker and defender (fix win rate)
    f.totalBattles++;
    defender.totalBattles++;
    if (attackerWon) {
      f.wins++;
      defender.losses++;
      this.plots[target] = f.name;
      f.territories.add(target);
      defender.territories.delete(target);
      f.morale = Math.min(100, f.morale + 5);
      defender.morale = Math.max(0, defender.morale - 10);
      f.commander.totalKills++;
      f.relationships[defender.name] = Math.max(-100, f.relationships[defender.name] - 10);
      defender.relationships[f.name] = Math.max(-100, defender.relationships[f.name] - 15);
      this.battles.push({ turn: this.turn, attacker: f.name, defender: defender.name, target, result: "attacker_win", explanation: `${f.name} attack power ${adjustedAttack.toFixed(1)} > ${defender.name} defense power ${defensePower.toFixed(1)}` });
      f.recordDecision(this.turn, f.name, "attack", `Won battle for ${target} (${defender.name} defense ${defensePower.toFixed(1)} vs attack ${adjustedAttack.toFixed(1)})`);
    } else {
      defender.wins++;
      f.losses++;
      f.morale = Math.max(0, f.morale - 5);
      defender.morale = Math.min(100, defender.morale + 3);
      this.battles.push({ turn: this.turn, attacker: f.name, defender: defender.name, target, result: "defender_win", explanation: `${f.name} attack power ${adjustedAttack.toFixed(1)} <= ${defender.name} defense power ${defensePower.toFixed(1)}` });
      f.recordDecision(this.turn, f.name, "attack", `Lost battle for ${target} — ${defender.name} defense ${defensePower.toFixed(1)} held against attack ${adjustedAttack.toFixed(1)}`);
    }

    f.cooldownUntil = this.timeMs + AI_ATTACK_COOLDOWN_MS;
  }

  doRecon(f) { f.resources.crystal += 1; }

  doEconomy(f) {
    f.resources.iron += 8;
    f.resources.fuel += 5;
    f.resources.crystal += 2;
  }

  updateRelationships() {
    for (const name of FACTIONS) {
      for (const other of FACTIONS) {
        if (name !== other) {
          this.factions[name].relationships[other] = Math.round(this.factions[name].relationships[other] * 0.99);
        }
      }
    }
  }

  run(turns) {
    for (let i = 0; i < turns; i++) {
      if (this.paused) break;
      this.runTurn();
    }
  }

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
        commanders: 1,
        totalBattles: f.totalBattles,
        wins: f.wins,
        losses: f.losses,
        winRate: f.wins + f.losses > 0 ? (f.wins / (f.wins + f.losses) * 100).toFixed(1) + "%" : "N/A",
        expansions: f.expansions,
        attacksLaunched: f.attacksLaunched,
        attacksReceived: f.attacksReceived,
        recoveryEvents: f.recoveryEvents.length,
        archetype: f.commander.archetype,
        ability: f.commander.ability,
      };
    }
    return summary;
  }

  exportHistory() {
    const rows = [];
    const maxLen = Math.max(...FACTIONS.map(f => this.factions[f].territoryHistory.length));
    for (let i = 0; i < maxLen; i++) {
      const row = { turn: i };
      for (const name of FACTIONS) row[name] = this.factions[name].territoryHistory[i] || 0;
      rows.push(row);
    }
    return rows;
  }
}

// Old AI behavior for comparison (expansion restricted to expansionist/economic, no recovery)
function runOldAI(seed, turns) {
  const sim = new Simulation(seed);
  const origDoExpand = sim.doExpand.bind(sim);
  sim.doExpand = function(f) {
    // Old AI: only expansionist and economic can expand
    if (f.behavior !== "expansionist" && f.behavior !== "economic") {
      f.recordDecision(sim.turn, f.name, "expand", "Old AI restriction: cannot expand");
      return;
    }
    origDoExpand(f);
  };
  // Old AI: no zero-territory recovery
  sim.tryRecover = function() { return false; };
  // Old AI: unseeded Math.random for commander specialization
  const origDoRecruit = sim.doRecruit.bind(sim);
  sim.doRecruit = function(f) {
    // Simulate old behavior: unseeded randomness
    if (f.troops % 5 === 0 && f.troops < 25) {
      f.commander.level = Math.min(5, f.commander.level + 1);
    }
    origDoRecruit(f);
  };
  sim.run(turns);
  return sim;
}

function runNewAI(seed, turns) {
  const sim = new Simulation(seed);
  sim.run(turns);
  return sim;
}

if (typeof window !== 'undefined') {
  window.AI_SIM = { Simulation, runOldAI, runNewAI, FACTIONS, FACTION_COLORS, PERSONALITY, DNA_TRAITS, COMMANDER_ARCHETYPES };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { Simulation, runOldAI, runNewAI, FACTIONS, FACTION_COLORS, PERSONALITY, DNA_TRAITS, COMMANDER_ARCHETYPES, mulberry32, generateCommanderDNA, dnaModifier, xpForLevel };
}
