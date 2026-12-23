'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');

const lab = require(path.resolve(
  __dirname,
  '..',
  'BATTLE_COMMAND_LAB',
  'BATTLE_COMMAND_ENGINE.js',
));

const input = {
  troopsCommitted: 0,
  resourcesBurned: { iron: 0, fuel: 0, crystal: 0 },
  commanderBonus: 100,
  moraleDebuffActive: true,
  defenseLevel: 0,
  biome: 'plains',
  improvements: [],
  orbitalHazardActive: false,
  randomSeed: 7,
};

const helperPower = lab.computeAttackerPower(0, 0, 0, 0, 100, true);
const result = lab.resolveBattle(input);
const powerLog = result.log.find((entry) => entry.phase === 'power_calc');
const moraleLog = result.log.find((entry) => entry.phase === 'morale');
const liveExpectedBeforeRandom = 100 * (1 - 0.15);

assert.equal(helperPower, 75, 'standalone helper uses its 25% morale constant');
assert.match(powerLog.message, /Raw attacker power: 75/);
assert.match(moraleLog.message, /reduced 25% → 56\.25/);
assert.equal(liveExpectedBeforeRandom, 85, 'live server applies 15% morale once');
assert.notEqual(56.25, liveExpectedBeforeRandom);

console.log(JSON.stringify({
  standaloneHelperWithMorale: helperPower,
  standalonePreRandomAfterResolve: 56.25,
  liveServerExpectedPreRandom: liveExpectedBeforeRandom,
  seededStandaloneFinalPower: result.attackerPower,
  finding: 'standalone engine uses stale 25% morale and applies it twice in resolveBattle',
}, null, 2));
