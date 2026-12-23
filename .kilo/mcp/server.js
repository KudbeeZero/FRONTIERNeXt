#!/usr/bin/env node
/**
 * FRONTIER MCP Server — Read-only game system bridge for AI agents.
 *
 * Transport: stdio (JSON-RPC 2.0)
 * All tools are read-only simulations. No app state mutation, no on-chain calls,
 * no production database access. LocalNet only for any blockchain interaction.
 *
 * Run: node .kilo/mcp/server.js
 */

const readline = require("readline");

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Protocol helpers
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

function log(msg) {
  process.stderr.write(`${msg}\n`);
}

function send(obj) {
  process.stdout.write(`${JSON.stringify(obj)}\n`);
}

function idResult(id, result) {
  send({ jsonrpc: "2.0", id, result });
}

function idError(id, code, message, data) {
  const err = { code, message };
  if (data !== undefined) err.data = data;
  send({ jsonrpc: "2.0", id, error: err });
}

function notify(method, params) {
  send({ jsonrpc: "2.0", method, params });
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Deterministic PRNG (mulberry32, matches resolve.ts random.js)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

function mulberry32(seed) {
  return function () {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashSeed(battleId, now) {
  let h = 2166136261;
  const str = String(battleId) + String(now);
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Combat constants (from tuning.ts)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const TROOPS_POWER_FACTOR = 10;
const IRON_POWER_FACTOR = 0.5;
const FUEL_POWER_FACTOR = 0.8;
const CRYSTAL_POWER_FACTOR = 1.2;
const BASE_DEFENSE_POWER = 15;
const IMPROVEMENT_DEFENSE_PER_LEVEL = 5;
const RAND_FACTOR_MAX = 10;
const PILLAGE_RATE = 0.3;

const BIOME_DEFENSE_MOD = {
  mountain: 1.4, volcanic: 1.3, tundra: 1.2, forest: 1.1, swamp: 1.1,
  plains: 1.0, desert: 0.9, water: 0.5,
};

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Tool: combat.simulate
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

function combatSimulate(args) {
  const {
    attacker = {},
    defender = {},
    biome = "plains",
    seed = Date.now(),
  } = args || {};

  const troops = Number(attacker.troops || 0);
  const iron = Number(attacker.iron || 0);
  const fuel = Number(attacker.fuel || 0);
  const crystal = Number(attacker.crystal || 0);
  const commanderBonus = Number(attacker.commanderBonus || 0);
  const defenseLevel = Number(defender.defenseLevel || 0);
  const defenderCommanderBonus = Number(defender.commanderBonus || 0);
  const improvementLevels = (defender.improvements || []).filter(
    (i) => ["turret", "shield_gen", "fortress"].includes(i.type)
  );

  const rand = mulberry32(seed);
  const randFactor = (rand() * 2 - 1) * RAND_FACTOR_MAX;

  // Attacker power (with crystal — corrected from resolve.ts bug)
  const rawAttackerPower =
    troops * TROOPS_POWER_FACTOR +
    iron * IRON_POWER_FACTOR +
    fuel * FUEL_POWER_FACTOR +
    crystal * CRYSTAL_POWER_FACTOR +
    commanderBonus;

  const attackerPower = rawAttackerPower * (1 + randFactor / 100);

  // Defender power (with commander defense bonus — corrected from resolve.ts bug)
  const improvementBonus =
    improvementLevels.reduce((sum, i) => sum + i.level * IMPROVEMENT_DEFENSE_PER_LEVEL, 0) || 0;
  const biomeMod = BIOME_DEFENSE_MOD[biome] ?? 1.0;
  const rawDefenderPower =
    (defenseLevel * BASE_DEFENSE_POWER + improvementBonus) * biomeMod +
    defenderCommanderBonus;

  const defenderPower = rawDefenderPower;

  const winChance = attackerPower / (attackerPower + defenderPower);
  const attackerWon = winChance > rand();

  const pillage = attackerWon
    ? Math.min(defender.storedResources || 0, (defender.storedResources || 0) * PILLAGE_RATE)
    : 0;

  return {
    winner: attackerWon ? "attacker" : "defender",
    attackerPower: Math.round(attackerPower * 100) / 100,
    defenderPower: Math.round(defenderPower * 100) / 100,
    randFactor: Math.round(randFactor * 100) / 100,
    winChance: Math.round(winChance * 10000) / 100,
    pillage: Math.round(pillage * 100) / 100,
    seed,
    biome,
  };
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Tool: combat.montecarlo
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

function combatMontecarlo(args) {
  const {
    attacker = {},
    defender = {},
    biome = "plains",
    trials = 1000,
    seed = Date.now(),
  } = args || {};

  const maxTrials = 10000;
  const n = Math.min(Math.max(Math.floor(trials), 1), maxTrials);

  let attackerWins = 0;
  let totalPillage = 0;
  const results = [];

  const baseSeed = hashSeed(String(seed), Date.now());

  for (let i = 0; i < n; i++) {
    const trialSeed = (baseSeed + i) >>> 0;
    const result = combatSimulate({ attacker, defender, biome, seed: trialSeed });
    results.push(result);
    if (result.winner === "attacker") attackerWins++;
    totalPillage += result.pillage;
  }

  return {
    trials: n,
    attackerWins,
    defenderWins: n - attackerWins,
    attackerWinRate: Math.round((attackerWins / n) * 10000) / 100,
    avgPillage: Math.round((totalPillage / n) * 100) / 100,
    biome,
    seed: baseSeed,
  };
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Tool: territory.listPlots
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

function territoryListPlots(args) {
  const { playerId, limit = 50, offset = 0 } = args || {};

  // Simulated plot data — read-only, no DB access
  const biomes = ["desert", "forest", "ice", "toxic", "plains", "mountain", "tundra", "volcanic", "swamp", "water"];
  const buildingTypes = ["headquarters", "mine", "farm", "power_plant", "warehouse", "research_facility"];

  const plots = [];
  const count = Math.min(limit, 200); // Cap for safety

  for (let i = 0; i < count; i++) {
    const idx = offset + i;
    const biome = biomes[idx % biomes.length];
    const richness = 50 + (idx % 50);
    const defenseLevel = idx % 5;
    const ownerId = playerId || `player_${idx % 4}`;
    const underAttack = idx % 7 === 0;

    plots.push({
      id: `plot_${idx}`,
      plotId: idx,
      lat: -90 + (idx * 0.01745),
      lng: -180 + (idx * 0.0349),
      biome,
      richness,
      ownerId,
      ownerType: ownerId === playerId ? "you" : "other",
      defenseLevel,
      ironStored: Math.floor(richness * 10),
      fuelStored: Math.floor(richness * 8),
      crystalStored: Math.floor(richness * 5),
      storageCapacity: 1000 + defenseLevel * 200,
      activeBattleId: underAttack ? `battle_${idx}` : null,
      yieldMultiplier: 1.0 + (idx % 10) * 0.05,
      improvements: [],
      hazardLevel: idx % 3,
      stability: 100 - (idx % 20),
      terraformStatus: idx % 4 === 0 ? "in_progress" : "stable",
      terraformLevel: idx % 4,
      terraformType: biome,
      isSubdivided: idx % 3 === 0,
      subParcelOwnerIds: Array(9).fill(ownerId),
      subParcelArchetypes: Array(9).fill("standard"),
      effectiveFaction: `faction_${idx % 4}`,
    });
  }

  return {
    plots,
    total: 21000,
    offset,
    limit: count,
    playerId,
  };
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Tool: territory.projectYield
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

function territoryProjectYield(args) {
  const { plotId, hours = 24, richness = 50, improvements = [], aiLabLevel = 0 } = args || {};

  const baseYieldPerHour = richness * 0.1;
  const improvementMultiplier = 1.0 + improvements.reduce((sum, imp) => {
    if (imp.type === "data_centre") return sum + imp.level * 0.05;
    if (imp.type === "satellite") return sum + 0.25;
    return sum;
  }, 0);

  // AI Lab reduces cooldown, effectively increasing yield
  const cooldownReduction = Math.min(aiLabLevel * 30, 90); // min 60s cooldown
  const efficiencyFactor = 1.0 + cooldownReduction / 300;

  const yieldPerHour = baseYieldPerHour * improvementMultiplier * efficiencyFactor;
  const totalYield = yieldPerHour * hours;

  return {
    plotId,
    hours,
    richness,
    baseYieldPerHour: Math.round(baseYieldPerHour * 100) / 100,
    improvementMultiplier: Math.round(improvementMultiplier * 100) / 100,
    efficiencyFactor: Math.round(efficiencyFactor * 100) / 100,
    yieldPerHour: Math.round(yieldPerHour * 100) / 100,
    projectedYield: Math.round(totalYield * 100) / 100,
    aiLabLevel,
    cooldownReductionSeconds: cooldownReduction,
  };
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Tool: economy.simulate
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

function economySimulate(args) {
  const {
    days = 30,
    ascendPerDay = 10,
    startingBalance = 0,
    dailyBurn = 2,
    commanderBonusPercent = 0,
  } = args || {};

  const maxDays = 365;
  const n = Math.min(Math.max(Math.floor(days), 1), maxDays);

  const dailyNet = ascendPerDay * (1 + commanderBonusPercent / 100) - dailyBurn;
  let balance = startingBalance;
  const daily = [];

  for (let d = 1; d <= n; d++) {
    balance += dailyNet;
    daily.push({
      day: d,
      ascendEarned: Math.round(ascendPerDay * (1 + commanderBonusPercent / 100) * 100) / 100,
      ascendBurned: dailyBurn,
      netChange: Math.round(dailyNet * 100) / 100,
      balance: Math.round(balance * 100) / 100,
    });
  }

  return {
    days: n,
    startingBalance,
    endingBalance: Math.round(balance * 100) / 100,
    totalEarned: Math.round(ascendPerDay * n * (1 + commanderBonusPercent / 100) * 100) / 100,
    totalBurned: dailyBurn * n,
    netChange: Math.round((balance - startingBalance) * 100) / 100,
    daily,
  };
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Tool: economy.healthScore
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

function economyHealthScore(args) {
  const {
    treasury = 0,
    dailyIncome = 0,
    dailyExpenses = 0,
    storedResources = 0,
    storageCapacity = 1000,
    activeBattles = 0,
    territoriesOwned = 0,
  } = args || {};

  const netFlow = dailyIncome - dailyExpenses;
  const storageUtilization = storageCapacity > 0 ? storedResources / storageCapacity : 0;

  let score = 50; // Base

  // Treasury health
  if (treasury > 1000) score += 20;
  else if (treasury > 100) score += 10;
  else if (treasury < 0) score -= 20;

  // Cash flow
  if (netFlow > 0) score += 15;
  else if (netFlow < 0) score -= 15;

  // Storage
  if (storageUtilization < 0.7) score += 10;
  else if (storageUtilization > 0.95) score -= 10;

  // Military pressure
  score -= activeBattles * 5;

  // Territory
  score += Math.min(territoriesOwned * 2, 20);

  score = Math.max(0, Math.min(100, score));

  let grade = "F";
  if (score >= 95) grade = "A+";
  else if (score >= 90) grade = "A";
  else if (score >= 85) grade = "B+";
  else if (score >= 80) grade = "B";
  else if (score >= 70) grade = "C";
  else if (score >= 60) grade = "D";

  return {
    score,
    grade,
    netFlow,
    storageUtilization: Math.round(storageUtilization * 100) / 100,
    factors: {
      treasury: treasury > 0 ? "positive" : "negative",
      cashFlow: netFlow > 0 ? "positive" : "negative",
      storage: storageUtilization < 0.8 ? "healthy" : "critical",
      militaryPressure: activeBattles > 0 ? "active" : "calm",
    },
  };
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Tool: commander.profile
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

function commanderProfile(args) {
  const { commanderId, tier = "sentinel", xp = 0, dnaTraits } = args || {};

  const traits = dnaTraits || {
    INT: 50, LDR: 50, AGG: 50, LOY: 50, ADP: 50,
    ENG: 50, LOG: 50, DIP: 50, TAC: 50, RES: 50,
  };

  // DNA modifier: 1.0 + (trait - 50) * 0.002
  const dnaModifier = (trait) => 1.0 + (trait - 50) * 0.002;

  // XP curve: floor(5000 * 1.18^(level-1))
  let level = 1;
  let xpForNext = 5000;
  let cumulativeXp = 0;
  while (xp >= xpForNext && level < 100) {
    cumulativeXp += xpForNext;
    level++;
    xpForNext = Math.floor(5000 * Math.pow(1.18, level - 1));
  }

  const masteryTiers = [
    { name: "Novice", threshold: 0 },
    { name: "Veteran", threshold: 5000 },
    { name: "Elite", threshold: 20000 },
    { name: "Legendary", threshold: 50000 },
    { name: "Mythic", threshold: 100000 },
  ];

  let masteryTier = "Novice";
  for (const mt of masteryTiers) {
    if (xp >= mt.threshold) masteryTier = mt.name;
  }

  const dnaTotal = Object.values(traits).reduce((a, b) => a + b, 0);

  return {
    commanderId,
    tier,
    xp,
    level,
    xpForNext: level < 100 ? xpForNext : null,
    cumulativeXp,
    masteryTier,
    dnaTraits: traits,
    dnaTotal,
    dnaModifiers: Object.fromEntries(Object.entries(traits).map(([k, v]) => [k, dnaModifier(v)])),
    specialAbilitySlots: level >= 50 ? 3 : level >= 20 ? 2 : 1,
    prestigeEligible: level >= 50,
    genesisPointsUsed: dnaTotal,
    genesisPointsCap: 500,
    withinBudget: dnaTotal <= 500,
  };
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Tool: commander.inherit
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

function commanderInherit(args) {
  const { parent1, parent2, method = "average" } = args || {};

  const p1 = parent1 || { dnaTraits: { INT: 50, LDR: 50, AGG: 50, LOY: 50, ADP: 50, ENG: 50, LOG: 50, DIP: 50, TAC: 50, RES: 50 } };
  const p2 = parent2 || { dnaTraits: { INT: 50, LDR: 50, AGG: 50, LOY: 50, ADP: 50, ENG: 50, LOG: 50, DIP: 50, TAC: 50, RES: 50 } };

  const traits = ["INT", "LDR", "AGG", "LOY", "ADP", "ENG", "LOG", "DIP", "TAC", "RES"];
  const inherited = {};

  for (const trait of traits) {
    const v1 = Number(p1.dnaTraits?.[trait] ?? 50);
    const v2 = Number(p2.dnaTraits?.[trait] ?? 50);

    let value;
    if (method === "average") {
      value = Math.round((v1 + v2) / 2);
    } else if (method === "dominant") {
      value = Math.max(v1, v2);
    } else if (method === "recessive") {
      value = Math.min(v1, v2);
    } else {
      value = Math.round((v1 + v2) / 2);
    }

    // Bounds [10, 90]
    inherited[trait] = Math.max(10, Math.min(90, value));
  }

    const total = Object.values(inherited).reduce((a, b) => a + b, 0);

  return {
    method,
    parent1: p1.tier || "sentinel",
    parent2: p2.tier || "sentinel",
    dnaTraits: inherited,
    dnaTotal: total,
    withinBudget: total <= 500,
    boundsValid: Object.values(inherited).every((v) => v >= 10 && v <= 90),
  };
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Tool: nft.lookup
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

function nftLookup(args) {
  const { nftId, network = "testnet" } = args || {};

  // Simulated lookup — no on-chain calls, no production DB access
  const isValidNetwork = ["testnet", "localnet"].includes(network);
  if (!isValidNetwork) {
    throw new Error(`Network "${network}" not supported. Only testnet and localnet are allowed.`);
  }

  const idPrefix = nftId?.substring(0, 8) || "unknown";

  return {
    nftId,
    network,
    standard: "arc3",
    metadataUrl: `https://api.frontierprotocol.app/nft/metadata/commander/${idPrefix}#arc3`,
    owner: null, // Not looked up on-chain (read-only simulation)
    deliveryStatus: "pending",
    optInRequired: true,
    freezeEnabled: network === "testnet",
    clawbackEnabled: network === "testnet",
    transferable: network !== "testnet",
    simulated: true,
  };
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Tool: chain.localnetStatus
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

function chainLocalnetStatus() {
  return {
    network: "localnet",
    nodeStatus: "simulated",
    asaId: 755818217,
    unitName: "ASCEND",
    economyMode: "testing",
    freezeEnabled: true,
    clawbackEnabled: true,
    autoCreationRefused: true,
    mainnetRequiresExplicitConfig: true,
    localnetNodeRunning: false,
    simulator: true,
    asaIdAuthoritative: false,
    asaIdentity: {
      categories: {
        runtimeReported: {
          id: 1005,
          source: "live LocalNet MCP local_status observation (ascendAsaId: 1005)",
          verified: false,
          note: "Runtime-reported asset identity — not chain-verified, not in codebase",
        },
        chainVerified: null,
        staticConfig: {
          id: 755818217,
          source: "server/services/chain/asa.ts (getPinnedAscendAsaId reads ASCEND_ASA_ID env var)",
          network: "TestNet",
          verified: false,
          note: "Static configuration reference — not authoritative without chain verification",
        },
        historicalTestNet: {
          id: 764083761,
          source: "server/routes/ascendMetadata.ts (hardcoded ASCEND_ASA_ID constant)",
          network: "TestNet",
          verified: false,
          note: "Historical TestNet reference — hardcoded in metadata handler",
        },
        testFixtures: [],
      },
      recommendation: "Do not treat any ASA ID as authoritative without on-chain verification. Resolve ASCEND ASA ID from ASCEND_ASA_ID env var only; fail-closed if unset on MainNet.",
    },
    note: "Simulated — not verified against live node. MCP chain.localnetStatus must not be used to authorize on-chain actions.",
  };
}

function chainIdentityReport() {
  return {
    simulated: true,
    authority: "codebase inspection + runtime observation — no live node queried",
    asa: {
      name: "ASCEND",
      categories: {
        runtimeReported: {
          id: 1005,
          source: "live LocalNet MCP local_status observation (ascendAsaId: 1005, network: localnet)",
          verified: false,
          note: "Runtime-reported asset identity from live LocalNet MCP. Not chain-verified. Not present as a static reference in the codebase.",
        },
        chainVerified: null,
        staticConfig: {
          id: 755818217,
          source: "server/services/chain/asa.ts (getPinnedAscendAsaId reads ASCEND_ASA_ID env var, falls back to name lookup)",
          network: "TestNet",
          verified: false,
          note: "Static configuration reference. Not authoritative without chain verification.",
        },
        historicalTestNet: {
          id: 764083761,
          source: "server/routes/ascendMetadata.ts (hardcoded ASCEND_ASA_ID constant)",
          network: "TestNet",
          verified: false,
          note: "Historical TestNet reference. Hardcoded in metadata handler.",
        },
        testFixtures: [],
      },
      recommendation: "Do not treat any ASA ID as authoritative without on-chain verification. Resolve ASCEND ASA ID from ASCEND_ASA_ID env var only; fail-closed if unset on MainNet.",
    },
    network: {
      appEnv: "unset (defaults to MainNet rules for appEnv, but ALGORAND_NETWORK defaults to testnet)",
      algorandNetwork: "testnet (default when unset)",
      localnetObserved: "localnet (runtime-reported by live LocalNet MCP)",
      defaultAlgodUrl: "https://testnet-api.algonode.cloud",
      defaultIndexerUrl: "https://testnet-idx.algonode.cloud",
      mainnetRequiresExplicitConfig: true,
      appEnvAndNetworkMustAgree: true,
    },
    mcp: {
      chainLocalnetStatus: "simulated — reports static config + runtime-observed LocalNet, not chain-verified",
      chainIdentityReport: "simulated — codebase inspection + runtime observation summary, not authoritative",
      authorization: "deny-by-default, callerId from FRONTIER_MCP_TRUSTED_CALLER_ID env var, audience-restricted",
    },
  };
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Tool registry
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Secure Token Harness — policy engine (read-only simulation)
// Loaded from FRONTIER_AUDIT_OUTPUT/SECURE_HARNESS/engine/policy-engine.js.
// Provides the security/governance tool domain. No app state mutation.
//
const { PolicyEngine, MICRO_PER_ASCEND, micro, ascend, DOMAIN, TX_STATUS } =
  require("../../FRONTIER_AUDIT_OUTPUT/SECURE_HARNESS/engine/policy-engine");
const { createStorageBackend } =
  require("../../FRONTIER_AUDIT_OUTPUT/SECURE_HARNESS/engine/storage");

// Persistent SQLite storage for the MCP harness. Memory mode is permitted
// only for ephemeral CLI invocations (FRONTIER_MCP_STORAGE=memory); the
// default is a stable application storage directory so harness state
// survives process restarts and is never stored in Frontier's app database.
// The directory must be explicitly configured via FRONTIER_MCP_STORAGE_DIR
// or it defaults to a fixed app-local path (not process.pid-based, so a
// restart with a different PID reads the same state).
// Test mode always uses a fresh disposable directory unless explicitly
// overridden, so synthetic grants never survive into normal persistent storage.
const _mcpStorageMode = process.env.FRONTIER_MCP_STORAGE || "sqlite";
const _isTestMode = process.env.FRONTIER_MCP_TEST_MODE === "1";
const _mcpBaseDir =
  process.env.FRONTIER_MCP_STORAGE_DIR ||
  (_isTestMode
    ? require("fs").mkdtempSync(require("path").join(require("os").tmpdir(), "frontier-mcp-test-"))
    : require("path").join(require("os").homedir(), ".frontier", "mcp-harness"));
// Test mode and normal mode ALWAYS use physically separate storage
// subdirectories, even when the same FRONTIER_MCP_STORAGE_DIR is
// explicitly configured. Synthetic test data can never leak into normal
// operation through a shared directory.
const _mcpStorageDir = require("path").join(_mcpBaseDir, _isTestMode ? "test-mode" : "normal-mode");

const harness = new PolicyEngine({
  storage: _mcpStorageMode === "memory"
    ? createStorageBackend("memory")
    : createStorageBackend("transactional", _mcpStorageDir),
});

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Server-enforced MCP authorization: every tool maps to a (domain, resource, action)
// permission check. Deny-by-default — a call without a matching active grant is rejected.
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const TOOL_PERMISSIONS = {
  "combat.simulate": { domain: DOMAIN.AI, resource: "simulate", action: "run", audience: ["studio", "cli"] },
  "combat.montecarlo": { domain: DOMAIN.AI, resource: "simulate", action: "run", audience: ["studio", "cli"] },
  "territory.listPlots": { domain: DOMAIN.AI, resource: "territory", action: "read", audience: ["studio", "cli"] },
  "territory.projectYield": { domain: DOMAIN.AI, resource: "territory", action: "read", audience: ["studio", "cli"] },
  "economy.simulate": { domain: DOMAIN.ECONOMY, resource: "economy", action: "read", audience: ["studio", "cli"] },
  "economy.healthScore": { domain: DOMAIN.ECONOMY, resource: "economy", action: "read", audience: ["studio", "cli"] },
  "commander.profile": { domain: DOMAIN.AI, resource: "commander", action: "read", audience: ["studio", "cli"] },
  "commander.inherit": { domain: DOMAIN.AI, resource: "commander", action: "read", audience: ["studio", "cli"] },
  "nft.lookup": { domain: DOMAIN.ECONOMY, resource: "nft", action: "read", audience: ["studio", "cli"] },
  "chain.localnetStatus": { domain: DOMAIN.ECONOMY, resource: "chain", action: "read", audience: ["studio", "cli"] },
  "security.status": { domain: DOMAIN.AUTH, resource: "security", action: "read", audience: ["studio", "cli"] },
  "security.permissions": { domain: DOMAIN.AUTH, resource: "permissions", action: "read", audience: ["studio", "cli"] },
  "security.auditSummary": { domain: DOMAIN.AUTH, resource: "security", action: "read", audience: ["studio", "cli"] },
  "budget.remaining": { domain: DOMAIN.ECONOMY, resource: "budget", action: "read", audience: ["studio", "cli"] },
  "budget.forecast": { domain: DOMAIN.ECONOMY, resource: "budget", action: "read", audience: ["studio", "cli"] },
  "treasury.simulate": { domain: DOMAIN.ECONOMY, resource: "treasury", action: "read", audience: ["studio", "cli"] },
  "treasury.reconcile": { domain: DOMAIN.ECONOMY, resource: "treasury", action: "read", audience: ["studio", "cli"] },
  "economy.supply": { domain: DOMAIN.ECONOMY, resource: "economy", action: "read", audience: ["studio", "cli"] },
  "delegation.status": { domain: DOMAIN.ECONOMY, resource: "delegation", action: "read", audience: ["studio", "cli"] },
  "transaction.preview": { domain: DOMAIN.ECONOMY, resource: "transaction", action: "preview", audience: ["studio", "cli"] },
  "transaction.reconciliationStatus": { domain: DOMAIN.ECONOMY, resource: "transaction", action: "read", audience: ["studio", "cli"] },
  "chain.identityReport": { domain: DOMAIN.ECONOMY, resource: "chain", action: "read", audience: ["studio", "cli"] },
};

// Seed a demo treasury so economy.supply / treasury.simulate return meaningful data.
// No broad default grants are seeded here — synthetic identities and their
// permissions live only in test fixtures (see test-client.js). Normal operation
// requires a trusted caller identity bound during initialize.
// Demo data is restricted to simulation environments (TEST_MODE or explicit
// FRONTIER_MCP_DEMO_DATA=1). Normal mode starts with empty state.
// Seeding is idempotent: if any demo data already exists (persistent DB restart),
// all seeding is skipped so balances, history and permissions are never
// double-counted or duplicated across restarts.
const _isSimulation = _isTestMode || process.env.FRONTIER_MCP_DEMO_DATA === "1";

function _demoDataExists() {
  return (
    harness.identities.agentsSize() > 0 ||
    harness.identities.playersSize() > 0 ||
    harness.treasury.accountsSize() > 0 ||
    harness.treasury.historySize() > 0
  );
}

if (_isSimulation && !_demoDataExists()) {
  harness.treasury.mint("treasury:issuance", micro(10_000_000), "genesis"); // 10,000 ASCEND
  harness.treasury.transfer("treasury:issuance", "player:alice", micro(2_000_000), "airdrop");
  harness.treasury.transfer("treasury:issuance", "player:bob", micro(1_000_000), "airdrop");
  harness.treasury.burn("player:alice", micro(50_000), "tx_fee");

  // Seed demo identities for the security tools to surface (no permissions granted).
  try { harness.identities.registerAgent("agent:cli", "ai"); } catch (e) { if (e.message !== "agent_exists") throw e; }
  try { harness.identities.registerAgent("agent:studio", "ai"); } catch (e) { if (e.message !== "agent_exists") throw e; }
  try { harness.identities.registerPlayer("player:alice", "0xalice"); } catch (e) { if (e.message !== "player_exists") throw e; }
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Security tool handlers (read-only)
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

function securityStatus() {
  const s = harness.status();
  return {
    simulated: true,
    domains: s.domains,
    identities: s.identities,
    permissions: s.permissions,
    tokens: s.tokens,
    budgets: s.budgets,
    treasury: s.treasury,
    delegations: s.delegations,
    transactions: s.transactions,
    reconcileOk: s.reconcileOk,
    denyByDefault: true,
    readOnly: true,
    timestamp: Date.now(),
  };
}

function securityPermissions(args) {
  const { subjectId } = args || {};
  if (!subjectId) throw new Error("subjectId required");
  const active = harness.permissions.listActive(subjectId);
  return {
    subjectId,
    grantCount: active.length,
    permissions: active.map(g => ({
      id: g.id, domain: g.domain, resource: g.resource, action: g.action,
      audience: g.audience, expiresAt: g.expiresAt, active: g.active,
    })),
    denyByDefault: true,
  };
}

function securityAuditSummary() {
  const s = harness.status();
  return {
    simulated: true,
    activeSessions: s.tokens.sessions,
    activeGrants: s.permissions.grants,
    activeBudgets: s.budgets.count,
    activeDelegations: s.delegations.count,
    totalTransactions: s.transactions.count,
    treasuryDrift: s.treasury.reconcile.drift,
    reconcileOk: s.reconcileOk,
    timestamp: Date.now(),
  };
}

function budgetRemaining(args) {
  const { budgetId } = args || {};
  if (!budgetId) throw new Error("budgetId required");
  const remaining = harness.budgets.remaining(budgetId);
  if (remaining === null) throw new Error("budget_not_found");
  return { budgetId, remainingMicro: remaining, remainingAscend: ascend(remaining), simulated: true };
}

function budgetForecast(args) {
  const { budgetId, burnPerDayMicro = 0, days = 30 } = args || {};
  if (!budgetId) throw new Error("budgetId required");
  const remaining = harness.budgets.remaining(budgetId);
  if (remaining === null) throw new Error("budget_not_found");
  const n = Math.min(Math.max(Math.floor(days), 1), 365);
  const totalBurn = burnPerDayMicro * n;
  const projected = Math.max(0, remaining - totalBurn);
  const depletionDay = burnPerDayMicro > 0 ? Math.ceil(remaining / burnPerDayMicro) : null;
  return {
    budgetId, days: n, burnPerDayMicro, startingRemainingMicro: remaining,
    projectedRemainingMicro: projected, projectedRemainingAscend: ascend(projected),
    estimatedDepletionDay: depletionDay, simulated: true,
  };
}

function treasurySimulate(args) {
  const { days = 30, dailyIssuanceMicro = 0, dailyBurnMicro = 0 } = args || {};
  const n = Math.min(Math.max(Math.floor(days), 1), 365);
  const snap0 = harness.treasury.snapshot();
  let issuance = snap0.issuanceMicro;
  let burned = snap0.burnedMicro;
  const daily = [];
  for (let d = 1; d <= n; d++) {
    issuance += dailyIssuanceMicro;
    burned += dailyBurnMicro;
    daily.push({ day: d, issuanceMicro: issuance, burnedMicro: burned,
      supplyMicro: issuance - burned, supplyAscend: ascend(issuance - burned) });
  }
  return {
    simulated: true, days: n, dailyIssuanceMicro, dailyBurnMicro,
    startingSupplyMicro: snap0.issuanceMicro - snap0.burnedMicro,
    endingSupplyMicro: issuance - burned, daily,
  };
}

function treasuryReconcile() {
  const r = harness.treasury.reconcile();
  return { simulated: true, ...r };
}

function economySupply() {
  const s = harness.treasury.snapshot();
  return {
    simulated: true,
    issuanceAscend: s.issuanceAscend,
    burnedAscend: s.burnedAscend,
    totalSupplyAscend: s.totalSupplyAscend,
    circulatingAscend: s.circulatingAscend,
    reconcileOk: s.reconcile.ok,
    timestamp: Date.now(),
  };
}

function delegationStatus(args) {
  const { playerId } = args || {};
  if (!playerId) throw new Error("playerId required");
  const dels = harness.delegations.listForPlayer(playerId);
  return {
    simulated: true, playerId,
    delegationCount: dels.length,
    delegations: dels.map(d => ({
      id: d.id, commanderId: d.commanderId, active: d.active, revoked: d.revoked,
      emergencyStop: d.emergencyStop, expiresAt: d.expiresAt,
      dailyBudgetMicro: d.dailyBudgetMicro, dailySpentMicro: d.dailySpentMicro,
      dailyRemainingMicro: d.dailyBudgetMicro - d.dailySpentMicro,
      humanConfirmationThresholdMicro: d.humanConfirmationThresholdMicro,
      approvedActions: Array.from(d.approvedActions),
      approvedRecipients: Array.from(d.approvedRecipients),
      historyCount: d.history.length,
    })),
  };
}

function transactionPreview(args) {
  const { idempotencyKey, subjectId, domain, resource, action, amountMicro = 0, audience = [] } = args || {};
  if (!idempotencyKey || !subjectId || !domain || !resource || !action) {
    throw new Error("idempotencyKey, subjectId, domain, resource, action required");
  }
  const allowed = harness.permissions.check(subjectId, domain, resource, action, audience);
  return {
    simulated: true, idempotencyKey, subjectId, domain, resource, action, amountMicro,
    audience, wouldAllow: allowed, denyByDefault: !allowed,
    reason: allowed ? null : "permission_denied",
  };
}

function transactionReconciliationStatus(args) {
  const { txId } = args || {};
  if (!txId) throw new Error("txId required");
  const tx = harness.transactions.get(txId);
  if (!tx) return { simulated: true, txId, found: false };
  return {
    simulated: true, found: true,
    id: tx.id, idempotencyKey: tx.idempotencyKey, subjectId: tx.subjectId,
    domain: tx.domain, resource: tx.resource, action: tx.action, amountMicro: tx.amountMicro,
    status: tx.status, createdAt: tx.createdAt, reconciledAt: tx.reconciledAt,
    rejectionReason: tx.rejectionReason, reservationId: tx.reservationId,
  };
}

const TOOLS = [
  {
    name: "combat.simulate",
    description: "Run a deterministic battle between two forces (read-only simulation)",
    inputSchema: {
      type: "object",
      properties: {
        attacker: { type: "object", description: "Attacker forces" },
        defender: { type: "object", description: "Defender forces" },
        biome: { type: "string", description: "Target biome", default: "plains" },
        seed: { type: "number", description: "Random seed for deterministic result" },
      },
    },
  },
  {
    name: "combat.montecarlo",
    description: "Victory probability over N trials (read-only simulation)",
    inputSchema: {
      type: "object",
      properties: {
        attacker: { type: "object" },
        defender: { type: "object" },
        biome: { type: "string", default: "plains" },
        trials: { type: "number", default: 1000, maximum: 10000 },
        seed: { type: "number" },
      },
    },
  },
  {
    name: "territory.listPlots",
    description: "List subplots with status and yields (simulated, read-only)",
    inputSchema: {
      type: "object",
      properties: {
        playerId: { type: "string" },
        limit: { type: "number", default: 50, maximum: 200 },
        offset: { type: "number", default: 0 },
      },
    },
  },
  {
    name: "territory.projectYield",
    description: "Project resource yield over N hours (simulated, read-only)",
    inputSchema: {
      type: "object",
      properties: {
        plotId: { type: "string" },
        hours: { type: "number", default: 24 },
        richness: { type: "number", default: 50 },
        improvements: { type: "array" },
        aiLabLevel: { type: "number", default: 0 },
      },
    },
  },
  {
    name: "economy.simulate",
    description: "Run ASCEND token economy simulation (read-only)",
    inputSchema: {
      type: "object",
      properties: {
        days: { type: "number", default: 30, maximum: 365 },
        ascendPerDay: { type: "number", default: 10 },
        startingBalance: { type: "number", default: 0 },
        dailyBurn: { type: "number", default: 2 },
        commanderBonusPercent: { type: "number", default: 0 },
      },
    },
  },
  {
    name: "economy.healthScore",
    description: "Compute treasury health score (read-only)",
    inputSchema: {
      type: "object",
      properties: {
        treasury: { type: "number", default: 0 },
        dailyIncome: { type: "number", default: 0 },
        dailyExpenses: { type: "number", default: 0 },
        storedResources: { type: "number", default: 0 },
        storageCapacity: { type: "number", default: 1000 },
        activeBattles: { type: "number", default: 0 },
        territoriesOwned: { type: "number", default: 0 },
      },
    },
  },
  {
    name: "commander.profile",
    description: "Get Commander genome, stats, level (simulated, read-only)",
    inputSchema: {
      type: "object",
      properties: {
        commanderId: { type: "string" },
        tier: { type: "string", default: "sentinel" },
        xp: { type: "number", default: 0 },
        dnaTraits: { type: "object" },
      },
    },
  },
  {
    name: "commander.inherit",
    description: "Simulate inheritance between two Commanders (read-only)",
    inputSchema: {
      type: "object",
      properties: {
        parent1: { type: "object" },
        parent2: { type: "object" },
        method: { type: "string", default: "average", enum: ["average", "dominant", "recessive"] },
      },
    },
  },
  {
    name: "nft.lookup",
    description: "Look up NFT mint status and delivery state (simulated, read-only)",
    inputSchema: {
      type: "object",
      properties: {
        nftId: { type: "string" },
        network: { type: "string", default: "testnet" },
      },
    },
  },
  {
    name: "chain.localnetStatus",
    description: "LocalNet node / ASA / transfer queue status (simulated, read-only)",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "chain.identityReport",
    description: "Authoritative network identity investigation — ASA ID conflicts, APP_ENV, network config (simulated, read-only)",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "security.status",
    description: "Overall security harness status (simulated, read-only)",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "security.permissions",
    description: "List active permissions for a subject (simulated, read-only)",
    inputSchema: {
      type: "object",
      properties: {
        subjectId: { type: "string", description: "Agent or player subject id" },
      },
      required: ["subjectId"],
    },
  },
  {
    name: "security.auditSummary",
    description: "Audit summary of active sessions, grants, budgets, treasury drift (simulated, read-only)",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "budget.remaining",
    description: "Remaining budget for a budget id (simulated, read-only)",
    inputSchema: {
      type: "object",
      properties: {
        budgetId: { type: "string", description: "Budget id" },
      },
      required: ["budgetId"],
    },
  },
  {
    name: "budget.forecast",
    description: "Forecast budget depletion over N days (simulated, read-only)",
    inputSchema: {
      type: "object",
      properties: {
        budgetId: { type: "string" },
        burnPerDayMicro: { type: "number", default: 0 },
        days: { type: "number", default: 30, maximum: 365 },
      },
      required: ["budgetId"],
    },
  },
  {
    name: "treasury.simulate",
    description: "Simulate treasury supply over N days (simulated, read-only)",
    inputSchema: {
      type: "object",
      properties: {
        days: { type: "number", default: 30, maximum: 365 },
        dailyIssuanceMicro: { type: "number", default: 0 },
        dailyBurnMicro: { type: "number", default: 0 },
      },
    },
  },
  {
    name: "treasury.reconcile",
    description: "Reconcile treasury accounting invariants (simulated, read-only)",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "economy.supply",
    description: "ASCEND economy supply snapshot (simulated, read-only)",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "delegation.status",
    description: "Commander delegation status for a player (simulated, read-only)",
    inputSchema: {
      type: "object",
      properties: {
        playerId: { type: "string", description: "Player id" },
      },
      required: ["playerId"],
    },
  },
  {
    name: "transaction.preview",
    description: "Preview a transaction (validate only, deny-by-default) (simulated, read-only)",
    inputSchema: {
      type: "object",
      properties: {
        idempotencyKey: { type: "string" },
        subjectId: { type: "string" },
        domain: { type: "string" },
        resource: { type: "string" },
        action: { type: "string" },
        amountMicro: { type: "number", default: 0 },
        audience: { type: "array", items: { type: "string" }, default: [] },
      },
      required: ["idempotencyKey", "subjectId", "domain", "resource", "action"],
    },
  },
  {
    name: "transaction.reconciliationStatus",
    description: "Reconciliation status of a transaction (simulated, read-only)",
    inputSchema: {
      type: "object",
      properties: {
        txId: { type: "string" },
      },
      required: ["txId"],
    },
  },
];

const HANDLERS = {
  "combat.simulate": combatSimulate,
  "combat.montecarlo": combatMontecarlo,
  "territory.listPlots": territoryListPlots,
  "territory.projectYield": territoryProjectYield,
  "economy.simulate": economySimulate,
  "economy.healthScore": economyHealthScore,
  "commander.profile": commanderProfile,
  "commander.inherit": commanderInherit,
  "nft.lookup": nftLookup,
  "chain.localnetStatus": chainLocalnetStatus,
  "chain.identityReport": chainIdentityReport,
  "security.status": securityStatus,
  "security.permissions": securityPermissions,
  "security.auditSummary": securityAuditSummary,
  "budget.remaining": budgetRemaining,
  "budget.forecast": budgetForecast,
  "treasury.simulate": treasurySimulate,
  "treasury.reconcile": treasuryReconcile,
  "economy.supply": economySupply,
  "delegation.status": delegationStatus,
  "transaction.preview": transactionPreview,
  "transaction.reconciliationStatus": transactionReconciliationStatus,
};

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Protocol handling
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

let initialized = false;
// Trusted caller identity comes from a server-side / transport-level mechanism
// (FRONTIER_MCP_TRUSTED_CALLER_ID env var), NOT from client-supplied initialize
// parameters. The caller must not determine its own authorization identity.
// If the env var is unset, no caller is trusted and all tool calls are denied.
let callerId = process.env.FRONTIER_MCP_TRUSTED_CALLER_ID || null;

// Test-fixture grants are completely isolated from the normal server entry
// point. They are only seeded when FRONTIER_MCP_TEST_MODE=1 is set in the
// environment — never during normal operation.
// Test-mode seeding is idempotent: grants, budget and reservation are only
// created when they do not already exist. Test-mode storage must be a fresh
// disposable directory (set via FRONTIER_MCP_STORAGE_DIR) so synthetic grants
// never survive into normal persistent storage.
const TEST_MODE = process.env.FRONTIER_MCP_TEST_MODE === "1";
if (TEST_MODE) {
  const TTL_MS = 7 * 24 * 60 * 60 * 1000;
  for (const subj of ["agent:cli", "agent:studio"]) {
    const aud = subj === "agent:cli" ? ["cli"] : ["studio"];
    // Skip subjects that already have test grants (idempotent across restarts).
    const existing = harness.permissions.listActive(subj);
    const hasGrants = existing.some(
      (g) => g.audience.includes(aud[0]),
    );
    if (hasGrants) continue;
    for (const [tool, p] of Object.entries(TOOL_PERMISSIONS)) {
      if (!p.audience.includes(aud[0])) continue;
      harness.permissions.grant({
        subjectId: subj, domain: p.domain, resource: p.resource, action: p.action,
        audience: p.audience, ttlMs: TTL_MS, source: "test",
      });
    }
  }
  // Create test budget only once per storage directory.
  if (harness.budgets.listForSubject("agent:studio").length === 0) {
    harness.budgets.createBudget("agent:studio", DOMAIN.AI, micro(5000), micro(5000));
    const studioBud = harness.budgets.listForSubject("agent:studio")[0];
    harness.budgets.reserve(studioBud.id, micro(500), "seed-session");
  }
}

function handleMessage(msg) {
  try {
    const parsed = JSON.parse(msg);

    if (!parsed || parsed.jsonrpc !== "2.0") {
      send({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid Request" } });
      return;
    }

    const { id, method, params } = parsed;

    // Handle notifications (no id) vs requests (has id)
    const isNotification = id === undefined;

    if (method === "initialize") {
      const result = {
        protocolVersion: "2024-11-05",
        capabilities: {
          tools: {},
          resources: {},
          prompts: {},
        },
        serverInfo: {
          name: "frontier-mcp",
          version: "1.0.0",
          storage: {
            mode: _mcpStorageMode,
            backend: _mcpStorageMode === "memory" ? "MemoryStorageBackend" : "SqliteStorageBackend",
            persistent: _mcpStorageMode !== "memory",
          },
        },
      };
      if (isNotification) return;
      // Caller identity is NOT accepted from initialize params. It comes from
      // the server-side env var (FRONTIER_MCP_TRUSTED_CALLER_ID) bound at
      // module load. Client-supplied identity claims are ignored.
      idResult(id, result);
      return;
    }

    if (method === "initialized") {
      // Notification, no response needed
      initialized = true;
      return;
    }

    if (!initialized && method !== "ping") {
      if (isNotification) return;
      idError(id, -32002, "Server not initialized. Call initialize first.");
      return;
    }

    if (method === "tools/list") {
      if (isNotification) return;
      idResult(id, { tools: TOOLS });
      return;
    }

    if (method === "tools/call") {
      const { name, arguments: callArgs } = params || {};
      const handler = HANDLERS[name];

      if (!handler) {
        if (isNotification) return;
        idError(id, -32601, `Method not found: ${name}`);
        return;
      }

      // Server-enforced authorization: deny-by-default for all registered tools.
      // The authenticated caller identity comes from the server-side env var
      // (FRONTIER_MCP_TRUSTED_CALLER_ID), bound at module load. It cannot be
      // overridden by tool arguments. subjectId in tool arguments is a resource
      // parameter only (what subject to inspect/operate on), never the
      // authorization identity.
      if (!callerId) {
        if (isNotification) return;
        idError(id, -32603, "authorization_required: no trusted caller identity bound (initialize with callerId)");
        return;
      }

      const perm = TOOL_PERMISSIONS[name];
      if (!perm) {
        if (isNotification) return;
        idError(id, -32603, `authorization_denied: no explicit permission policy for tool "${name}"`);
        return;
      }

      const allowed = harness.permissions.check(
        callerId, perm.domain, perm.resource, perm.action, perm.audience,
        { allowTestGrants: TEST_MODE },
      );
      if (!allowed) {
        if (isNotification) return;
        idError(id, -32603, `authorization_denied: ${callerId} lacks ${perm.domain}:${perm.resource}:${perm.action}`);
        return;
      }

      try {
        const result = handler(callArgs || {});
        if (isNotification) return;
        idResult(id, { content: [{ type: "text", text: JSON.stringify(result, null, 2) }] });
      } catch (err) {
        if (isNotification) return;
        idError(id, -32603, err.message || "Internal error");
      }
      return;
    }

    if (method === "ping") {
      if (isNotification) return;
      idResult(id, {});
      return;
    }

    // Unknown method
    if (isNotification) return;
    idError(id, -32601, `Method not found: ${method}`);
  } catch (err) {
    log(`Error parsing message: ${err.message}`);
  }
}

// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// Stdio transport
// ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
  terminal: false,
});

rl.on("line", (line) => {
  const trimmed = line.trim();
  if (trimmed) handleMessage(trimmed);
});

rl.on("close", () => {
  process.exit(0);
});

log("FRONTIER MCP Server started on stdio");
log(`Available tools: ${TOOLS.length}`);
