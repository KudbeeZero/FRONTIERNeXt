(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.Phase10Model = api;
})(typeof globalThis === "undefined" ? this : globalThis, function () {
  "use strict";

  // These are the five accepted zero-seed DNA V1 vectors. They feed a
  // simulation-only comparison and never alter game rules.
  const TRAITS = ["INT", "LDR", "AGG", "LOY", "ADP", "ENG", "LOG", "DIP", "TAC", "RES"];
  const DNA = Object.freeze({
    sentinel: Object.freeze([50, 62, 42, 58, 46, 50, 54, 42, 58, 38]),
    phantom: Object.freeze([60, 45, 55, 40, 60, 45, 45, 40, 65, 45]),
    reaper: Object.freeze([45, 50, 65, 40, 55, 45, 45, 40, 60, 55]),
    architect: Object.freeze([60, 45, 35, 55, 50, 65, 65, 45, 45, 35]),
    diplomat: Object.freeze([58, 60, 40, 60, 50, 42, 45, 65, 40, 40]),
  });
  const ARCHETYPES = ["sentinel", "phantom", "reaper", "architect", "diplomat"];
  const LABELS = { sentinel: "Sentinel", phantom: "Phantom", reaper: "Reaper", architect: "Architect", diplomat: "Diplomat" };
  const BIOMES = Object.freeze({
    volcanic: { iron: 1.8, fuel: 0.6, crystal: 2.5 },
    mountain: { iron: 2.0, fuel: 0.4, crystal: 0.5 },
    desert: { iron: 0.6, fuel: 2.5, crystal: 0.3 },
    forest: { iron: 1.2, fuel: 1.0, crystal: 1.5 },
    plains: { iron: 1.0, fuel: 1.0, crystal: 1.0 },
    tundra: { iron: 0.8, fuel: 1.8, crystal: 0.8 },
    swamp: { iron: 0.7, fuel: 0.9, crystal: 2.0 },
    water: { iron: 0.3, fuel: 0.3, crystal: 3.0 },
  });
  const MINERAL_DROPS = Object.freeze({
    volcanic: { xenorite: 0.08, plasma_core: 0.05 },
    mountain: { xenorite: 0.04, void_shard: 0.03 },
    forest: { void_shard: 0.04, plasma_core: 0.02 },
    desert: { plasma_core: 0.05, xenorite: 0.03 },
    tundra: { void_shard: 0.06, dark_matter: 0.01 },
    swamp: { dark_matter: 0.03, void_shard: 0.02 },
    plains: { xenorite: 0.02 },
    water: { dark_matter: 0.02, plasma_core: 0.02 },
  });
  const BASE_COSTS = Object.freeze({
    headquarters: { iron: 60, fuel: 40 },
    mine: { iron: 50, fuel: 20 },
    power_plant: { iron: 60, fuel: 10 },
    farm: { iron: 30, fuel: 20 },
    warehouse: { iron: 60, fuel: 20, food: 20 },
    research_facility: { iron: 80, fuel: 40, food: 30, crystal: 10 },
  });
  const LEVEL_FACTORS = { 1: 1, 2: 2.5, 3: 5 };
  const ACTION_WEIGHTS = Object.freeze({
    production: { ENG: 1, RES: 1 },
    construction: { ENG: 1, LOG: 1 },
    defense: { TAC: 1, LDR: 1 },
    expansion: { LDR: 1, ADP: 1 },
    trade: { DIP: 1, INT: 1 },
  });

  function assert(condition, message) {
    if (!condition) throw new Error(message);
  }

  function modifierBasisPoints(score) {
    assert(Number.isInteger(score) && score >= 10 && score <= 90, "trait values must be integers from 10 through 90");
    const distance = Math.abs(score - 50);
    if (distance === 0) return 0;
    const denominator = distance + 80;
    const magnitude = Math.floor((2400 * distance + Math.floor(denominator / 2)) / denominator);
    return score > 50 ? magnitude : -magnitude;
  }

  function weightedModifierBasisPoints(dna, weights) {
    assert(Array.isArray(dna) && dna.length === 10 && dna.every(Number.isInteger), "DNA must contain ten integer traits");
    assert(dna.reduce((sum, value) => sum + value, 0) === 500, "DNA must total exactly 500 points");
    const entries = Object.entries(weights);
    const denominator = entries.reduce((sum, [, weight]) => sum + Math.abs(weight), 0);
    assert(denominator > 0, "at least one trait weight must be non-zero");
    const numerator = entries.reduce((sum, [trait, weight]) => {
      const index = TRAITS.indexOf(trait);
      assert(index >= 0, "weights must use known trait IDs");
      return sum + modifierBasisPoints(dna[index]) * weight;
    }, 0);
    const magnitude = Math.floor((Math.abs(numerator) + Math.floor(denominator / 2)) / denominator);
    return Math.max(-800, Math.min(800, numerator >= 0 ? magnitude : -magnitude));
  }

  function simulateCommanders(days) {
    const horizon = Number.isFinite(days) && days > 0 ? days : 90;
    return ARCHETYPES.map((archetype) => {
      const dna = DNA[archetype];
      const modifiers = Object.fromEntries(Object.entries(ACTION_WEIGHTS).map(([action, weights]) => [action, weightedModifierBasisPoints(dna, weights)]));
      const scale = (action) => 1 + modifiers[action] / 10_000;
      return {
        archetype,
        label: LABELS[archetype],
        modifiers,
        productionUnits: Math.round(100 * scale("production") * horizon * 100) / 100,
        constructionDays: Math.round((30 / scale("construction")) * 100) / 100,
        defenseIndex: Math.round(100 * scale("defense") * 100) / 100,
        expansionIndex: Math.round(100 * scale("expansion") * 100) / 100,
        tradeReturnPer100: Math.round(100 * scale("trade") * 100) / 100,
      };
    });
  }

  function legacyMine(input) {
    const biome = BIOMES[input.biome] || BIOMES.plains;
    const richness = Math.max(0, Number(input.richness ?? 100)) / 100;
    const influence = Math.max(0, Number(input.influence ?? 100)) / 100;
    const yieldMultiplier = Math.max(0, Number(input.yieldMultiplier ?? 1));
    const satellite = input.satellite ? 1.25 : 1;
    const raw = {
      iron: Math.floor(20 * biome.iron * richness * influence * yieldMultiplier * satellite),
      fuel: Math.floor(12 * biome.fuel * richness * influence * yieldMultiplier * satellite),
      crystal: Math.floor(4 * biome.crystal * richness * influence * yieldMultiplier * satellite),
    };
    const capacity = Math.max(0, Number(input.capacity ?? 800));
    const stored = input.stored || { iron: 0, fuel: 0, crystal: 0 };
    const remaining = capacity - stored.iron - stored.fuel - stored.crystal;
    assert(remaining > 0, "Storage is full");
    const totalRaw = raw.iron + raw.fuel + raw.crystal;
    const ratio = remaining < totalRaw ? remaining / totalRaw : 1;
    const gained = {
      iron: Math.floor(raw.iron * ratio),
      fuel: Math.floor(raw.fuel * ratio),
      crystal: Math.floor(raw.crystal * ratio),
    };
    const aiLabLevel = Math.max(0, Number(input.aiLabLevel ?? 0));
    return {
      raw,
      gained,
      rareMineralDropChances: MINERAL_DROPS[input.biome] || {},
      combinedCapacity: capacity,
      remainingBefore: remaining,
      cooldownSeconds: Math.max(60, 300 - aiLabLevel * 30),
      satelliteBonus: input.satellite ? 0.25 : 0,
    };
  }

  function livingPower(buildings) {
    const supply = 10 * (buildings.headquarters || 0) + 25 * (buildings.power_plant || 0);
    const demand = 8 * (buildings.mine || 0) + 5 * (buildings.farm || 0) + 12 * (buildings.research_facility || 0) + 2 * (buildings.warehouse || 0);
    return { supply, demand, efficiency: demand > supply ? supply / demand : 1 };
  }

  function livingProduction(input) {
    const b = input.buildings || {};
    const terrain = input.terrain || {};
    const rich = (terrain.richness ?? 100) / 100;
    const efficiency = livingPower(b).efficiency;
    const ratesPerMinute = {
      iron: 8 * (b.mine || 0) * (terrain.ore ?? 1) * rich * efficiency,
      crystal: 1 * (b.mine || 0) * (terrain.crystal ?? 1) * rich * efficiency,
      fuel: 4 * (b.power_plant || 0) * (terrain.fuel ?? 1),
      food: 5 * (b.farm || 0) * (terrain.fertility ?? 1) * efficiency,
      research: 2 * (b.research_facility || 0) * efficiency,
    };
    const capacity = 100 + 200 * (b.headquarters || 0) + 400 * (b.warehouse || 0);
    const minutes = Math.max(0, Number(input.minutes ?? 0));
    const previous = input.stock || {};
    const stock = {};
    for (const resource of ["iron", "fuel", "crystal", "food", "research"]) {
      const before = Number(previous[resource] || 0);
      stock[resource] = Math.max(before, Math.min(capacity, before + ratesPerMinute[resource] * minutes));
    }
    return { ratesPerMinute, capacityPerResource: capacity, stock, capped: Object.keys(stock).filter((resource) => stock[resource] >= capacity) };
  }

  function collectWholeUnits(stock) {
    const moved = {};
    const retained = {};
    for (const [resource, amount] of Object.entries(stock)) {
      moved[resource] = Math.floor(amount);
      retained[resource] = amount - moved[resource];
    }
    return { moved, retained };
  }

  function buildingCost(type, targetLevel) {
    assert(BASE_COSTS[type], "unknown building type");
    assert(LEVEL_FACTORS[targetLevel], "building target level must be 1, 2, or 3");
    const cost = {};
    for (const [resource, base] of Object.entries(BASE_COSTS[type])) cost[resource] = Math.round(base * LEVEL_FACTORS[targetLevel]);
    if (targetLevel >= 2) cost.research = (cost.research || 0) + (targetLevel === 2 ? 15 : 40);
    if (targetLevel === 3) cost.crystal = (cost.crystal || 0) + 10;
    return cost;
  }

  function subplotEconomics(input) {
    const amount = Math.max(0, Number(input.purchaseAscend || 0));
    const tradeVolume = Math.max(0, Number(input.tradeVolume || 0));
    const proposedRoyaltyPercent = Math.max(0, Math.min(20, Number(input.proposedRoyaltyPercent || 0)));
    return {
      currentSale: {
        treasury: amount * 0.3,
        faction: amount * 0.2,
        centerOwner: amount * 0.3,
        burned: amount * 0.2,
        recurringRoyalty: 0,
        majorityControlImplemented: false,
      },
      proposed: {
        cellsForMajority: 5,
        cellsInGrid: 9,
        onePeriodRoyalty: tradeVolume * proposedRoyaltyPercent / 100,
        royaltyPercent: proposedRoyaltyPercent,
        simulationOnly: true,
      },
    };
  }

  return Object.freeze({
    TRAITS, DNA, ARCHETYPES, LABELS, BIOMES, MINERAL_DROPS, ACTION_WEIGHTS,
    modifierBasisPoints, weightedModifierBasisPoints, simulateCommanders,
    legacyMine, livingProduction, collectWholeUnits, buildingCost, subplotEconomics,
  });
});
