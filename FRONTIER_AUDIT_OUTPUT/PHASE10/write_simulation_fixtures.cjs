const { writeFileSync } = require("node:fs");
const { join } = require("node:path");
const model = require("./phase10_model.js");

const fixture = {
  schema_version: 1,
  simulation_only: true,
  starting_conditions: {
    horizon_days: 90,
    production_units_per_day: 100,
    construction_baseline_days: 30,
    defense_index: 100,
    expansion_index: 100,
    trade_return_per_100: 100,
  },
  commanders: model.simulateCommanders(90),
};
writeFileSync(join(__dirname, "phase10_simulation_fixtures.json"), `${JSON.stringify(fixture, null, 2)}\n`, "utf8");
console.log(`wrote ${fixture.commanders.length} deterministic Commander acceptance rows`);
