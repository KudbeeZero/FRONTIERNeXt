const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const model = require("./phase10_model.js");

const genesisFixtures = JSON.parse(readFileSync(join(__dirname, "..", "CODEX_GENESIS", "acceptance_fixtures.json"), "utf8"));
const commanderV2Profiles = JSON.parse(readFileSync(join(__dirname, "commander_v2_profiles.json"), "utf8"));
const simulationFixtures = JSON.parse(readFileSync(join(__dirname, "phase10_simulation_fixtures.json"), "utf8"));

test("accepted zero-seed fixtures remain the exact five balanced 500-point profiles", () => {
  const vectors = genesisFixtures.vectors.filter((vector) => vector.id.endsWith("zero-seed"));
  assert.equal(vectors.length, 5);
  assert.deepEqual(vectors.map((vector) => vector.archetype).sort(), [...model.ARCHETYPES].sort());
  for (const vector of vectors) {
    assert.equal(vector.dna.reduce((sum, value) => sum + value, 0), 500, `${vector.id} budget changed`);
    assert.ok(vector.dna.every((value) => value >= 10 && value <= 90), `${vector.id} escaped trait bounds`);
    assert.equal(createHash("sha256").update(Buffer.from(vector.dna)).digest("hex"), vector.dna_sha256);
  }
});

test("Commander simulations use the exact five browser-verified V2 profile vectors", () => {
  assert.deepEqual(Object.keys(commanderV2Profiles.profiles).sort(), [...model.ARCHETYPES].sort());
  for (const [archetype, profile] of Object.entries(commanderV2Profiles.profiles)) {
    assert.deepEqual(model.DNA[archetype], profile.dna, `${archetype} V2 profile changed`);
    assert.equal(profile.dna.reduce((sum, value) => sum + value, 0), 500, `${archetype} budget changed`);
    assert.ok(profile.dna.every((value) => value >= 10 && value <= 90), `${archetype} escaped bounds`);
  }
});

test("all five Commander simulations use identical starts and produce deterministic bounded modifiers", () => {
  const first = model.simulateCommanders(90);
  assert.deepEqual(model.simulateCommanders(90), first);
  assert.deepEqual(first, simulationFixtures.commanders);
  assert.equal(simulationFixtures.simulation_only, true);
  assert.equal(first.length, 5);
  for (const commander of first) {
    assert.ok(Object.values(commander.modifiers).every((value) => value >= -800 && value <= 800));
    assert.equal(commander.productionUnits, Math.round(100 * (1 + commander.modifiers.production / 10000) * 90 * 100) / 100);
    assert.equal(commander.defenseIndex, Math.round(100 * (1 + commander.modifiers.defense / 10000) * 100) / 100);
  }
});

test("legacy mining mirrors biome, richness, influence, satellite, cooldown and combined-cap math", () => {
  const normal = model.legacyMine({ biome: "mountain", richness: 80, influence: 75, yieldMultiplier: 1.2, satellite: true, aiLabLevel: 2, capacity: 100 });
  assert.deepEqual(normal.raw, { iron: 36, fuel: 4, crystal: 1 });
  assert.equal(normal.cooldownSeconds, 240);
  assert.equal(normal.remainingBefore, 100);
  const capped = model.legacyMine({ biome: "plains", capacity: 10, stored: { iron: 8, fuel: 0, crystal: 0 } });
  assert.deepEqual(capped.gained, { iron: 1, fuel: 0, crystal: 0 });
  assert.throws(() => model.legacyMine({ biome: "plains", capacity: 10, stored: { iron: 10, fuel: 0, crystal: 0 } }), { message: "Storage is full" });
});

test("Living Territory production caps each resource independently and collect leaves fractions", () => {
  const result = model.livingProduction({
    buildings: { headquarters: 1, mine: 1, power_plant: 1 },
    terrain: { ore: 1.2, fuel: 0.8, crystal: 1, richness: 100 },
    minutes: 60,
    stock: { iron: 295, fuel: 0, crystal: 0, food: 0, research: 0 },
  });
  assert.equal(result.capacityPerResource, 300);
  assert.equal(result.stock.iron, 300);
  assert.equal(result.stock.fuel, 192);
  const collected = model.collectWholeUnits({ iron: 2.75, fuel: 0, crystal: 5.01 });
  assert.deepEqual(collected.moved, { iron: 2, fuel: 0, crystal: 5 });
  assert.equal(collected.retained.iron, 0.75);
  assert.ok(Math.abs(collected.retained.crystal - 0.01) < 1e-12);
});

test("building costs keep the shared level multiplier and additive research/crystal costs", () => {
  assert.deepEqual(model.buildingCost("headquarters", 1), { iron: 60, fuel: 40 });
  assert.deepEqual(model.buildingCost("research_facility", 2), { iron: 200, fuel: 100, food: 75, crystal: 25, research: 15 });
  assert.deepEqual(model.buildingCost("mine", 3), { iron: 250, fuel: 100, research: 40, crystal: 10 });
});

test("current subplot sale split is one-time and proposed majority/royalty remain simulation-only", () => {
  const result = model.subplotEconomics({ purchaseAscend: 100, tradeVolume: 240, proposedRoyaltyPercent: 5 });
  assert.deepEqual(result.currentSale, { treasury: 30, faction: 20, centerOwner: 30, burned: 20, recurringRoyalty: 0, majorityControlImplemented: false });
  assert.equal(result.proposed.cellsForMajority, 5);
  assert.equal(result.proposed.cellsInGrid, 9);
  assert.equal(result.proposed.onePeriodRoyalty, 12);
  assert.equal(result.proposed.simulationOnly, true);
});
