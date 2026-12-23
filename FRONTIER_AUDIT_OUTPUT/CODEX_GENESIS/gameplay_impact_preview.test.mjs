import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

import {
  GAMEPLAY_DOMAINS,
  simulateGameplayImpact,
} from "./gameplay_impact_preview.mjs";

test("Commander preview compares all five doctrines under one shared baseline", () => {
  const result = simulateGameplayImpact();
  assert.equal(result.simulation_only, true);
  assert.deepEqual(Object.keys(result.domains), [
    "mining_efficiency",
    "construction",
    "terraforming",
    "resource_logistics",
    "defense",
    "offensive_strategy",
    "intelligence",
    "diplomacy",
    "faction_participation",
    "subplot_management",
  ]);
  assert.equal(Object.keys(result.archetypes).length, 5);
  assert.equal(Object.keys(GAMEPLAY_DOMAINS).length, 10);
  assert.equal(result.baseline_index, 100);
  assert.deepEqual(
    result.control.domains,
    Object.fromEntries(Object.keys(result.domains).map((domain) => [domain, { modifier_bp: 0, efficiency_index: 100 }])),
  );
});

test("every illustrative modifier is bounded and each doctrine has a visible tradeoff", () => {
  const result = simulateGameplayImpact();
  for (const [name, profile] of Object.entries(result.archetypes)) {
    assert.equal(profile.dna.reduce((sum, value) => sum + value, 0), 500, name);
    assert.ok(profile.dna.every((value) => value >= 10 && value <= 90), name);
    const indices = Object.values(profile.domains).map((impact) => impact.efficiency_index);
    assert.ok(indices.some((value) => value > 100), `${name} has no illustrative strength`);
    assert.ok(indices.some((value) => value < 100), `${name} has no illustrative tradeoff`);
    for (const impact of Object.values(profile.domains)) {
      assert.ok(impact.modifier_bp >= -800 && impact.modifier_bp <= 800, name);
      assert.ok(impact.efficiency_index >= 92 && impact.efficiency_index <= 108, name);
    }
  }
});

test("the preview is deterministic and has no seed or live-effect payload", () => {
  const first = simulateGameplayImpact();
  const second = simulateGameplayImpact();
  assert.deepEqual(first, second);
  assert.equal(JSON.stringify(first).includes("seed"), false);
  assert.equal(JSON.stringify(first).includes("transaction"), false);
});

test("checked-in gameplay fixture matches the deterministic preview", async () => {
  const fixture = JSON.parse(await readFile(new URL("./gameplay_impact_fixtures.json", import.meta.url), "utf8"));
  assert.deepEqual(fixture, simulateGameplayImpact());
});
