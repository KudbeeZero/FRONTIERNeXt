// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// FRONTIER Battle Command Engine — Phase 12 prototype
// Deterministic, pure-JS battle simulation backing FRONTIER_BATTLE_COMMAND.html.
// Runs in Node and browsers. No DB, no network, no blockchain, no random UUIDs.
// All randomness flows through mulberry32(seed) → reproducible outcomes.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

(function (global) {
  "use strict";

  // ━━━ RNG (mulberry32 — same as the real FRONTIER battle engine) ━━━
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hashSeed(...parts) {
    const combined = parts.map(String).join("|");
    let hash = 0;
    for (let i = 0; i < combined.length; i++) {
      hash = ((hash << 5) - hash + combined.charCodeAt(i)) | 0;
    }
    return Math.abs(hash);
  }

  function randInt(rng, min, max) {
    return Math.floor(rng() * (max - min + 1)) + min;
  }

  // ━━━ Constants (mirror the real engine tuning) ━━━
  const TROOPS_POWER_FACTOR = 10;
  const IRON_POWER_FACTOR = 0.5;
  const FUEL_POWER_FACTOR = 0.8;
  const CRYSTAL_POWER_FACTOR = 1.2;
  const BASE_DEFENSE_POWER = 15;
  const IMPROVEMENT_DEFENSE_PER_LEVEL = 5;
  const MORALE_ATTACK_PENALTY = 0.15; // live: shared/schema.ts MORALE_ATTACK_PENALTY, applied once in resolve.ts
  const RADAR_ATTACK_MOD = 0.9;        // live: profileAdapter.buildLegacyBattleInput — defender radar scales every attacker input
  const RAND_FACTOR_MAX = 10;
  const PILLAGE_RATE = 0.3;
  const ORBITAL_HAZARD_DEFENSE_PENALTY = 0.2; // supported by resolve.ts, but every live caller passes orbitalHazardActive:false — PROPOSED only

  const BIOME_DEFENSE_MOD = {
    mountain: 1.4,
    volcanic: 1.3,
    tundra: 1.2,
    forest: 1.1,
    swamp: 1.1,
    plains: 1.0,
    desert: 0.9,
    water: 0.5,
  };

  const BIOMES = ["plains", "desert", "forest", "swamp", "tundra", "volcanic", "mountain", "water"];
  const BIOME_LABELS = {
    plains: "Plains", desert: "Desert", forest: "Forest", swamp: "Swamp",
    tundra: "Tundra", volcanic: "Volcanic", mountain: "Mountain", water: "Water",
  };

  const FACTIONS = ["NEXUS-7", "KRONOS", "VANGUARD", "SPECTRE"];
  const FACTION_COLORS = { "NEXUS-7": "#3b82f6", KRONOS: "#f59e0b", VANGUARD: "#ef4444", SPECTRE: "#8b5cf6" };
  const FACTION_ARCHETYPE = { "NEXUS-7": "reaper", KRONOS: "sentinel", VANGUARD: "phantom", SPECTRE: "architect" };

  const FACTION_DOCTRINE = {
    "NEXUS-7": { name: "Expansionist Military Empire", behavior: "expansionist", attackMod: 1.2, defenseMod: 1.0, rangeMod: 1.0 },
    KRONOS: { name: "Defensive Civilization", behavior: "defensive", attackMod: 0.9, defenseMod: 1.3, rangeMod: 0.9 },
    VANGUARD: { name: "Mobile Raiding Army", behavior: "raider", attackMod: 1.3, defenseMod: 0.9, rangeMod: 1.4 },
    SPECTRE: { name: "Economic & Intelligence Dominance", behavior: "economic", attackMod: 1.0, defenseMod: 1.1, rangeMod: 1.0 },
  };

  // ━━━ Commander archetypes (Genesis) ━━━
  const COMMANDER_ARCHETYPES = {
    sentinel: {
      name: "Sentinel", specialization: "Bastion Ward", doctrine: "defensive",
      ability: "Fortify",
      bias: { INT: 0, LDR: 12, AGG: -8, LOY: 8, ADP: -4, ENG: 0, LOG: 4, DIP: -8, TAC: 8, RES: -12 },
      recommendation: ({ self, target, intel, resources }) => {
        const recs = [];
        recs.push("Fortify the threatened perimeter before committing reserves.");
        if (self.morale < 60) recs.push("Morale is low — prioritize shield activation and troop recovery over offense.");
        if (target.knownDefense > self.estimatedStrength) recs.push("Enemy defense outmatches our strength — hold ground and counter on favorable terrain.");
        else recs.push("Our position is strong — reinforce threatened subplots and hold the line.");
        return recs;
      },
    },
    phantom: {
      name: "Phantom", specialization: "Veil Recon", doctrine: "intel",
      ability: "Cloak",
      bias: { INT: 10, LDR: -5, AGG: 5, LOY: -10, ADP: 10, ENG: -5, LOG: -5, DIP: -10, TAC: 15, RES: -5 },
      recommendation: ({ self, target, intel }) => {
        const recs = [];
        if (intel.freshness < 50) recs.push("Intelligence is stale — launch reconnaissance before committing forces.");
        recs.push("Prioritize sensor denial and sabotage over a direct assault.");
        recs.push("Strike the supply infrastructure, not the shield gen — force a withdrawal without a prolonged siege.");
        return recs;
      },
    },
    reaper: {
      name: "Reaper", specialization: "Spearpoint", doctrine: "offense",
      ability: "Annihilate",
      bias: { INT: -5, LDR: 0, AGG: 15, LOY: -10, ADP: 5, ENG: -5, LOG: -5, DIP: -10, TAC: 10, RES: 5 },
      recommendation: ({ self, target }) => {
        const recs = [];
        recs.push("Commit maximum force to the primary target — speed and shock decide this battle.");
        if (target.reserves > 0) recs.push("Enemy holds reserves — commit a holding element to pin them while the spearhead breaks through.");
        recs.push("Full assault on the headquarters; accept casualties for a decisive capture.");
        return recs;
      },
    },
    architect: {
      name: "Architect", specialization: "Worldshaper", doctrine: "infrastructure",
      ability: "RapidBuild",
      recommendation: ({ self, target, intel }) => {
        const recs = [];
        recs.push("Identify the target's infrastructure dependencies before striking.");
        if (target.powerGrid) recs.push("Disable power generators first — shields and turrets degrade without power.");
        recs.push("Damage the warehouse to cap enemy storage and force resource bleed.");
        recs.push("Hold defensive perimeter subplots; they multiply our effective defense.");
        return recs;
      },
    },
    diplomat: {
      name: "Diplomat", specialization: "Meridian Accord", doctrine: "political",
      ability: "Negotiate",
      recommendation: ({ self, target, factionReputation }) => {
        const recs = [];
        recs.push("Weigh the political cost — a siege here hardens faction reputation for the campaign.");
        if (factionReputation < 0) recs.push("Allied factions are wary — consider counterattack or diplomatic pressure instead of conquest.");
        recs.push("A limited precision strike achieves the objective without permanent occupation.");
        return recs;
      },
    },
  };

  const TRAIT_ORDER = ["INT", "LDR", "AGG", "LOY", "ADP", "ENG", "LOG", "DIP", "TAC", "RES"];

  function dnaModifier(dna, trait) {
    return 1.0 + (dna[trait] - 50) * 0.002;
  }

  // ━━━ Subplot facility archetypes (from shared/subplotArchitecture.ts) ━━━
  const SUBPLOT_ROLES = {
    headquarters: { label: "Headquarters", role: "command", description: "Command center; losing it cripples coordination." },
    mining: { label: "Mining Facilities", role: "production", description: "Generates iron/fuel/crystal; raid target." },
    power: { label: "Power Generators", role: "infrastructure", description: "Powers shields and turrets." },
    research: { label: "Research Laboratories", role: "intel", description: "Technology and commander XP source." },
    warehouse: { label: "Warehouses", role: "logistics", description: "Storage capacity; damage caps reserves." },
    defensive: { label: "Defensive Installations", role: "defense", description: "Turrets, shields, fortifications." },
    transportation: { label: "Transportation Infrastructure", role: "logistics", description: "Reinforcement speed and range." },
  };

  const SUBPLOT_POSITIONS = [
    { id: "center", label: "Headquarters", role: "headquarters", x: 50, y: 50 },
    { id: "north", label: "Power Generators", role: "power", x: 50, y: 15 },
    { id: "northeast", label: "Research Laboratories", role: "research", x: 85, y: 15 },
    { id: "east", label: "Warehouses", role: "warehouse", x: 85, y: 50 },
    { id: "southeast", label: "Transportation", role: "transportation", x: 85, y: 85 },
    { id: "south", label: "Defensive Installations", role: "defensive", x: 50, y: 85 },
    { id: "southwest", label: "Mining Facilities", role: "mining", x: 15, y: 85 },
    { id: "west", label: "Mining Facilities", role: "mining", x: 15, y: 50 },
    { id: "northwest", label: "Mining Facilities", role: "mining", x: 15, y: 15 },
  ];

  const SUBPLOT_ADJACENCY = {
    center: ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"],
    north: ["center", "northeast", "northwest"],
    northeast: ["center", "north", "east"],
    east: ["center", "northeast", "southeast"],
    southeast: ["center", "east", "south"],
    south: ["center", "southeast", "southwest"],
    southwest: ["center", "south", "west"],
    west: ["center", "southwest", "northwest"],
    northwest: ["center", "west", "north"],
  };

  // ━━━ Objectives ━━━
  const OBJECTIVES = [
    { id: "reconnaissance", label: "Reconnaissance", costMod: { iron: 0.6, fuel: 0.8 }, description: "Gather intelligence; minimal commitment." },
    { id: "resource_raid", label: "Resource Raid", costMod: { iron: 0.8, fuel: 0.9 }, description: "Pillage stored resources; withdraw quickly." },
    { id: "precision_strike", label: "Precision Strike", costMod: { iron: 1.0, fuel: 1.1, crystal: 1.0 }, description: "Destroy a single high-value facility." },
    { id: "sabotage", label: "Sabotage", costMod: { iron: 0.7, fuel: 0.7, crystal: 1.2 }, description: "Disable infrastructure temporarily." },
    { id: "full_assault", label: "Full Assault", costMod: { iron: 1.3, fuel: 1.2 }, description: "Capture the territory outright." },
    { id: "siege", label: "Siege", costMod: { iron: 1.4, fuel: 1.4 }, description: "Prolonged investment to break fortified defenses." },
    { id: "blockade", label: "Blockade", costMod: { iron: 0.9, fuel: 1.1 }, description: "Cut supply lines; drain resources over time." },
    { id: "temporary_occupation", label: "Temporary Occupation", costMod: { iron: 1.2, fuel: 1.0 }, description: "Hold territory for a window without transferring ownership." },
  ];

  // ━━━ Defense responses ━━━
  const DEFENSE_RESPONSES = [
    { id: "fortification", label: "Fortification", cost: { iron: 25, fuel: 10 }, cooldownMs: 300000, benefit: "+20% defense power for 10 min", counter: "Siege weapons penetrate fortifications" },
    { id: "shield_activation", label: "Shield Activation", cost: { iron: 15, fuel: 40, crystal: 10 }, cooldownMs: 600000, benefit: "Halves incoming damage for 8 min", counter: "Orbital hazard bypasses shields" },
    { id: "troop_reinforcement", label: "Troop Reinforcement", cost: { iron: 30, fuel: 20 }, cooldownMs: 180000, benefit: "+10 defense troops", counter: "Reinforcements arrive after transit delay" },
    { id: "counterattack", label: "Counterattack", cost: { iron: 40, fuel: 30 }, cooldownMs: 900000, benefit: "Inflict casualties on the attacker before arrival", counter: "Leaves home territory exposed" },
    { id: "resource_evacuation", label: "Resource Evacuation", cost: { fuel: 25 }, cooldownMs: 120000, benefit: "Protects 60% of stored resources from pillage", counter: "Cannot evacuate crystal" },
    { id: "decoys", label: "Decoys", cost: { iron: 20, crystal: 5 }, cooldownMs: 240000, benefit: "Reduces attacker accuracy by 15%", counter: "Skilled recon sees through decoys" },
    { id: "emergency_repairs", label: "Emergency Repairs", cost: { iron: 35, fuel: 15 }, cooldownMs: 360000, benefit: "Restores 40% of damaged infrastructure HP", counter: "Repairs take time; vulnerable mid-repair" },
    { id: "allied_assistance", label: "Allied Assistance", cost: { iron: 50 }, cooldownMs: 1200000, benefit: "Ally contributes defense troops", counter: "Ally may decline; political cost" },
  ];

  // ━━━ Phases ━━━
  const BATTLE_PHASES = [
    { id: "detection", label: "Detection", desc: "Attack launched; sensors pick up the incoming fleet." },
    { id: "mobilization", label: "Mobilization", desc: "Defender reads the alert and readies doctrine responses." },
    { id: "transit", label: "Transit", desc: "Fleet crosses the void toward the target plot." },
    { id: "initial_engagement", label: "Initial Engagement", desc: "First contact — skirmish at the perimeter." },
    { id: "tactical_decision", label: "Tactical Decision", desc: "Commander chooses commit reserves, change formation, or retreat." },
    { id: "countermeasure", label: "Countermeasure", desc: "Defender activates shields, turrets, or electronic warfare." },
    { id: "final_resolution", label: "Final Resolution", desc: "The battle resolves: the defence holds, or the attacker pillages 30% of stored resources. Ownership never changes (live rule)." },
    { id: "after_action", label: "After-Action Report", desc: "Casualties, loot, experience, and commander analysis." },
  ];

  // ━━━ Battle name generation ━━━
  const BATTLE_PREFIXES = ["THE SIEGE OF", "THE BATTLE OF", "OPERATION", "ASSAULT ON", "DEFENSE OF", "CLASH AT"];
  const BATTLE_SUFFIXES = ["IRON HORIZON", "VEIL BREAK", "STEEL TIDE", "ASHEN PERIMETER", "NOVA SHELF", "SILENT RIM", "BROKEN SPOKE", "IRON CREST"];

  function generateBattleName(plotId, attacker, defender) {
    const seed = hashSeed("battle-name", plotId, attacker, defender);
    const rng = mulberry32(seed);
    const prefix = BATTLE_PREFIXES[randInt(rng, 0, BATTLE_PREFIXES.length - 1)];
    const suffix = BATTLE_SUFFIXES[randInt(rng, 0, BATTLE_SUFFIXES.length - 1)];
    return `${prefix} PLOT #${plotId} — ${suffix}`;
  }

  // ━━━ Core math helpers ━━━
  function clamp(v, min, max) { return Math.min(max, Math.max(min, v)); }
  function round2(v) { return Math.round(v * 100) / 100; }

  // ━━━ Commander DNA generation (deterministic, client-side display only) ━━━
  function generateCommanderDNA(archetype, seed) {
    const arch = COMMANDER_ARCHETYPES[archetype];
    const dna = {};
    for (const t of TRAIT_ORDER) dna[t] = 50 + ((arch.bias || {})[t] || 0); // architect/diplomat have no bias table
    const rng = mulberry32(seed);
    for (const t of TRAIT_ORDER) {
      const variation = Math.floor(rng() * 21) - 10;
      dna[t] = clamp(dna[t] + variation, 10, 90);
    }
    // normalize to 500 budget
    let total = TRAIT_ORDER.reduce((s, t) => s + dna[t], 0);
    let diff = 500 - total;
    const order = ["RES", "LDR", "LOY", "TAC", "INT", "ADP", "ENG", "LOG", "DIP", "AGG"];
    for (const t of order) {
      if (diff === 0) break;
      const room = diff > 0 ? 90 - dna[t] : dna[t] - 10;
      const change = Math.min(Math.abs(diff), room) * (diff > 0 ? 1 : -1);
      dna[t] += change;
      diff -= change;
    }
    return dna;
  }

  // ━━━ Main engine object ━━━
  const Engine = {
    VERSION: "1.0.0-phase12",
    MULBERRY32: mulberry32,
    HASH_SEED: hashSeed,
    RAND_INT: randInt,
    // the page and the parity test use these names
    mulberry32,
    hashSeed,
    generateBattleName,
    generateCommanderDNA,
    FACTIONS,
    FACTION_COLORS,
    FACTION_ARCHETYPE,
    FACTION_DOCTRINE,
    COMMANDER_ARCHETYPES,
    TRAIT_ORDER,
    SUBPLOT_ROLES,
    SUBPLOT_POSITIONS,
    SUBPLOT_ADJACENCY,
    OBJECTIVES,
    DEFENSE_RESPONSES,
    BATTLE_PHASES,
    BIOMES,
    BIOME_LABELS,
    BIOME_DEFENSE_MOD,

    // Power calc (mirrors real engine)
    // Unrounded on purpose: the live resolver compares unrounded powers; round only for display.
    // Crystal is folded in exactly once (live folds crystal × 1.2 into commanderBonus in the adapter).
    computeAttackerPower(troops, iron, fuel, crystal, commanderBonus, moraleDebuff, targetHasRadar) {
      let raw = troops * TROOPS_POWER_FACTOR + iron * IRON_POWER_FACTOR + fuel * FUEL_POWER_FACTOR + (crystal || 0) * CRYSTAL_POWER_FACTOR + commanderBonus;
      if (targetHasRadar) raw *= RADAR_ATTACK_MOD;
      if (moraleDebuff) raw *= 1 - MORALE_ATTACK_PENALTY;
      return raw;
    },

    computeDefenderPower(defenseLevel, biome, improvements, orbitalHazard) {
      const biomeMod = BIOME_DEFENSE_MOD[biome] ?? 1.0;
      const improvementBonus = improvements
        .filter((i) => ["turret", "shield_gen", "fortress"].includes(i.type))
        .reduce((s, i) => s + i.level * IMPROVEMENT_DEFENSE_PER_LEVEL, 0);
      let raw = (defenseLevel * BASE_DEFENSE_POWER + improvementBonus) * biomeMod;
      if (orbitalHazard) raw *= 1 - ORBITAL_HAZARD_DEFENSE_PENALTY;
      return raw;
    },

    // Deterministic resolution core (mirrors resolveBattleFromPowers)
    resolveFromPowers(attackerPower, defenderPower, randomSeed) {
      const rng = mulberry32(randomSeed);
      const randFactor = randInt(rng, -RAND_FACTOR_MAX, RAND_FACTOR_MAX);
      const adjustedAttackerPower = attackerPower * (1 + randFactor / 100);
      const attackerWins = adjustedAttackerPower > defenderPower;
      const outcome = attackerWins ? "attacker_wins" : "defender_wins";
      const winner = attackerWins ? "attacker" : "defender";
      const pillage = attackerWins ? PILLAGE_RATE : 0;
      const log = [
        { phase: "resolution", message: `randFactor=${randFactor}, adjusted attacker=${round2(adjustedAttackerPower)}, defender=${round2(defenderPower)}` },
        { phase: "resolution", message: `Outcome: ${outcome}` },
      ];
      return { winner, attackerPower: round2(adjustedAttackerPower), defenderPower: round2(defenderPower), randFactor, outcome, pillagedIron: pillage, pillagedFuel: pillage, pillagedCrystal: pillage, log };
    },

    resolveBattle(input) {
      const log = [];
      // Morale is applied exactly once, below (it used to be applied here AND below).
      const rawAttackerPower = this.computeAttackerPower(input.troopsCommitted, input.resourcesBurned.iron, input.resourcesBurned.fuel, input.resourcesBurned.crystal || 0, input.commanderBonus, false, input.targetHasRadar);
      log.push({ phase: "power_calc", message: `Raw attacker power: ${round2(rawAttackerPower)} (troops=${input.troopsCommitted}, iron=${input.resourcesBurned.iron}, fuel=${input.resourcesBurned.fuel}, crystal=${input.resourcesBurned.crystal || 0}, cmdBonus=${input.commanderBonus})` });

      let attackerPower = rawAttackerPower;
      if (input.moraleDebuffActive) {
        attackerPower = rawAttackerPower * (1 - MORALE_ATTACK_PENALTY);
        log.push({ phase: "morale", message: `Morale debuff active: attacker power reduced ${(MORALE_ATTACK_PENALTY * 100).toFixed(0)}% → ${round2(attackerPower)}` });
      }

      const biomeMod = BIOME_DEFENSE_MOD[input.biome] ?? 1.0;
      const improvementBonus = input.improvements
        .filter((i) => ["turret", "shield_gen", "fortress"].includes(i.type))
        .reduce((s, i) => s + i.level * IMPROVEMENT_DEFENSE_PER_LEVEL, 0);
      let rawDefenderPower = (input.defenseLevel * BASE_DEFENSE_POWER + improvementBonus) * biomeMod;
      log.push({ phase: "terrain", message: `Biome=${input.biome} (×${biomeMod}), improvements bonus=${improvementBonus}, base defender power: ${round2(rawDefenderPower)}` });

      let defenderPower = rawDefenderPower;
      if (input.orbitalHazardActive) {
        defenderPower *= 1 - ORBITAL_HAZARD_DEFENSE_PENALTY;
        log.push({ phase: "terrain", message: `Orbital hazard active: defender power reduced ${(ORBITAL_HAZARD_DEFENSE_PENALTY * 100).toFixed(0)}% → ${round2(defenderPower)}` });
      }

      const resolution = this.resolveFromPowers(attackerPower, defenderPower, input.randomSeed);
      log.push(...resolution.log);
      return { ...resolution, log };
    },

    // ━━━ Commander recommendation (deterministic, fact-based) ━━━
    commanderRecommendation(archetype, context) {
      const arch = COMMANDER_ARCHETYPES[archetype];
      if (!arch) return ["No doctrine on file for this commander."];
      // Callers may not know the target or intel yet (e.g. the sidebar card): never crash on a missing fact.
      const c = context || {};
      return arch.recommendation({ ...c, self: c.self || {}, target: c.target || {}, intel: c.intel || {}, resources: c.resources || {}, factionReputation: c.factionReputation ?? 0 });
    },

    // ━━━ Tactical forecast with uncertainty ━━━
    forecast(attacker, defender, objective, seed = 42) {
      const rng = mulberry32(seed);
      const atkPower = this.computeAttackerPower(attacker.troops, attacker.iron, attacker.fuel, attacker.crystal || 0, attacker.commanderBonus, attacker.moraleDebuff, defender.hasRadar);
      const defPower = this.computeDefenderPower(defender.defenseLevel, defender.biome, defender.improvements, defender.orbitalHazard);
      // Exact, not sampled: the live roll is one of ${2 * RAND_FACTOR_MAX + 1} equally likely integers in
      // [-RAND_FACTOR_MAX, +RAND_FACTOR_MAX]; the attacker wins on roll r iff atk × (1 + r/100) > def.
      const trials = 2 * RAND_FACTOR_MAX + 1;
      let wins = 0;
      let minWinningRoll = null;
      for (let r = -RAND_FACTOR_MAX; r <= RAND_FACTOR_MAX; r++) {
        if (atkPower * (1 + r / 100) > defPower) { wins++; if (minWinningRoll === null) minWinningRoll = r; }
      }
      const winRate = wins / trials;
      const low = winRate;  // exact probability → no confidence band
      const high = winRate;
      const se = 0;
      // Estimated casualties (deterministic heuristic)
      const attackerCasualties = Math.round(attacker.troops * (1 - winRate) * 0.6);
      const defenderCasualties = Math.round(defender.troops * winRate * 0.5);
      const resourceCommitment = attacker.iron + attacker.fuel + (attacker.crystal || 0);
      const travelTimeMs = Math.ceil((defender.distanceMs || 300000) * (1 + (rng() * 0.2 - 0.1)));
      return {
        seed,
        trials,
        winRate: round2(winRate * 100),
        winRateLow: round2(low * 100),
        winRateHigh: round2(high * 100),
        uncertainty: round2((high - low) * 100),
        attackerPower: round2(atkPower),
        defenderPower: round2(defPower),
        attackerCasualties,
        defenderCasualties,
        resourceCommitment,
        travelTimeMs,
        travelTimeLabel: this.formatMs(travelTimeMs),
        reliable: true,
        exact: true,
        winningRolls: wins,
        totalRolls: trials,
        minWinningRoll,
      };
    },

    formatMs(ms) {
      const s = Math.floor(ms / 1000);
      if (s < 60) return `${s}s`;
      const m = Math.floor(s / 60);
      if (m < 60) return `${m}m ${s % 60}s`;
      const h = Math.floor(m / 60);
      return `${h}h ${m % 60}m`;
    },

    // ━━━ Subplot warfare effects ━━━
    subplotEffects(subplots) {
      // subplots: map of role -> { hp: 0..100, level: 0..5, heldBy: 'attacker'|'defender'|null }
      const effects = {};
      let shieldMult = 1.0;
      let storageCapMult = 1.0;
      let reinforcementMult = 1.0;
      let perimeterHeld = 0;
      const center = subplots.center;
      for (const [role, sub] of Object.entries(subplots)) {
        if (!sub) continue;
        const health = clamp(sub.hp, 0, 100);
        const level = sub.level || 0;
        if (role === "power") {
          shieldMult *= 0.5 + (health / 100) * 0.5; // 50% at 0hp, 100% at 100hp
        }
        if (role === "warehouse") storageCapMult *= 0.4 + (health / 100) * 0.6;
        if (role === "transportation") reinforcementMult *= 0.6 + (health / 100) * 0.4;
        if (role === "defensive" && sub.heldBy === "defender") perimeterHeld++;
      }
      if (center && center.heldBy === "defender") perimeterHeld += 2; // center counts double
      const perimeterBonus = 1 + perimeterHeld * 0.1; // each held perimeter subplot +10% defense
      return {
        shieldMultiplier: round2(shieldMult),
        storageCapacityMultiplier: round2(storageCapMult),
        reinforcementMultiplier: round2(reinforcementMult),
        perimeterBonus: round2(perimeterBonus),
        description: this.subplotDescription(shieldMult, storageCapMult, reinforcementMult, perimeterHeld),
      };
    },

    subplotDescription(shieldMult, storageCapMult, reinforcementMult, perimeterHeld) {
      const parts = [];
      if (shieldMult < 0.7) parts.push("Power grid degraded — shields operating below capacity.");
      if (storageCapMult < 0.7) parts.push("Warehouse damage — storage capacity reduced.");
      if (reinforcementMult < 0.8) parts.push("Transportation impaired — reinforcements arrive slower.");
      if (perimeterHeld >= 3) parts.push("Defensive perimeter holds — flanking routes denied.");
      if (parts.length === 0) parts.push("All subplot systems nominal.");
      return parts.join(" ");
    },

    // ━━━ After-action report ━━━
    afterActionReport(battle, context) {
      const { outcome, attackerPower, defenderPower, randFactor, attackerCasualties, defenderCasualties, pillagedIron, pillagedFuel, pillagedCrystal, log } = battle;
      const result = outcome === "attacker_wins" ? "Victory" : outcome === "defender_wins" ? "Defeat" : "Withdrawal";
      const breakdown = [];
      breakdown.push(`Raw attacker power: ${round2(attacker.battle.attackerPower)} (troops ${attacker.battle.troops} × 10 + resources + commander bonus)`);
      breakdown.push(`Morale debuff: ${attacker.battle.moraleDebuff ? "active (−25%)" : "none"}`);
      breakdown.push(`Defender terrain: ${context.defender.biome} (×${BIOME_DEFENSE_MOD[context.defender.biome]})`);
      breakdown.push(`Improvements: ${context.defender.improvements.length} defensive structures`);
      breakdown.push(`Random factor: ${randFactor} (±${RAND_FACTOR_MAX}% seeded variance)`);
      breakdown.push(`Adjusted attacker: ${round2(attackerPower)} vs defender: ${round2(defenderPower)}`);
      breakdown.push(`Outcome: ${result} — ${attackerPower > defenderPower ? "attacker power exceeded defense" : "defense held against attack"}`);
      return {
        battleName: generateBattleName(context.plotId, context.attackerId, context.defenderId),
        result,
        outcome,
        participatingCommanders: [context.attackerCommander, context.defenderCommander].filter(Boolean),
        resourceExpenditure: { iron: attacker.battle.iron, fuel: attacker.battle.fuel, crystal: attacker.battle.crystal || 0 },
        casualties: { attacker: attackerCasualties, defender: defenderCasualties },
        pillage: { iron: pillagedIron, fuel: pillagedFuel, crystal: pillagedCrystal },
        territoryEffect: outcome === "attacker_wins" ? "30% of stored resources pillaged; ownership unchanged (live rule: battles never transfer the plot)" : "Target plot retained by defender",
        experienceEarned: outcome === "attacker_wins" ? 120 : 40,
        successfulDecisions: ["Reserve commitment timed", "Formation held under pressure"],
        failedDecisions: [],
        commanderAnalysis: context.attackerCommander ? `${context.attackerCommander.name} (${COMMANDER_ARCHETYPES[context.attackerCommander.archetype]?.doctrine || "standard"} doctrine)` : "No commander assigned",
        recommendedNextActions: outcome === "attacker_wins" ? ["Collect the pillaged resources", "Expect a counter-attack on the weakened plot", "Plan next operation"] : ["Rebuild defenses", "Evacuate resources", "Reinforce threatened subplots"],
        calculationBreakdown: breakdown,
        log,
      };
    },

    // ━━━ Deterministic balance simulation ━━━
    simulateBalance(opts = {}) {
      const trials = opts.trials ?? 1000;
      const results = [];
      for (const biome of BIOMES) {
        let wins = 0;
        let sumAtk = 0, sumDef = 0;
        for (let i = 0; i < trials; i++) {
          const input = {
            battleId: `bal-${biome}-${i}`, attackerId: "a", defenderId: "d", plotId: i,
            troopsCommitted: opts.troops ?? 40,
            resourcesBurned: { iron: opts.iron ?? 50, fuel: opts.fuel ?? 50 },
            commanderBonus: opts.commanderBonus ?? 0, moraleDebuffActive: !!opts.moraleDebuff, targetHasRadar: !!opts.radar,
            defenseLevel: opts.defenseLevel ?? 5, biome,
            improvements: opts.improvements ?? [], orbitalHazardActive: !!opts.orbitalHazard,
            randomSeed: hashSeed("bal", biome, i),
          };
          const r = this.resolveBattle(input);
          if (r.outcome === "attacker_wins") wins++;
          sumAtk += r.attackerPower;
          sumDef += r.defenderPower;
        }
        const exact = this.forecast(
          { troops: opts.troops ?? 40, iron: opts.iron ?? 50, fuel: opts.fuel ?? 50, crystal: 0, commanderBonus: opts.commanderBonus ?? 0, moraleDebuff: !!opts.moraleDebuff },
          { defenseLevel: opts.defenseLevel ?? 5, biome, improvements: opts.improvements ?? [], orbitalHazard: !!opts.orbitalHazard, hasRadar: !!opts.radar, troops: 0 });
        results.push({ biome, defenseMod: BIOME_DEFENSE_MOD[biome], trials, wins, winRate: wins / trials, exactWinRate: exact.winRate / 100, avgAttackerPower: sumAtk / trials, avgDefenderPower: sumDef / trials });
      }
      return results;
    },
  };

  // Export
  if (typeof module !== "undefined" && module.exports) {
    module.exports = Engine;
  } else if (typeof window !== "undefined") {
    window.BATTLE_COMMAND_ENGINE = Engine;
  }
})(this);
