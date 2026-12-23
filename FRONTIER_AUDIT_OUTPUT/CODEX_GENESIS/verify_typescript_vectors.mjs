import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

import {
  ARCHETYPES,
  ARCHETYPE_BIASES,
  BASE_PROFILES,
  applyMonthlyEvolution,
  baseDna,
  canonicalArchetype,
  dnaSha256,
  generateDna,
  modifierBasisPoints,
} from "./genesis_math.ts";

const acceptance = JSON.parse(await readFile(new URL("./acceptance_fixtures.json", import.meta.url), "utf8"));
const simulation = JSON.parse(await readFile(new URL("./deterministic_simulation.json", import.meta.url), "utf8"));

assert.equal(canonicalArchetype("Guardian"), "sentinel");
assert.deepEqual(baseDna("guardian"), BASE_PROFILES.sentinel);
const guardianVector = acceptance.vectors.find((vector) => vector.id === "guardian-alias-ascending-bytes");
const sentinelVector = acceptance.vectors.find((vector) => vector.id === "sentinel-ascending-bytes");
assert.ok(guardianVector, "Guardian alias acceptance vector is missing");
assert.ok(sentinelVector, "Sentinel comparison vector is missing");
assert.equal(guardianVector.archetype, "Guardian");
assert.equal(guardianVector.seed_hex, sentinelVector.seed_hex);
assert.deepEqual(guardianVector.dna, sentinelVector.dna);
assert.equal(guardianVector.dna_sha256, sentinelVector.dna_sha256);
assert.deepEqual(
  [...generateDna(Buffer.from(guardianVector.seed_hex, "hex"), guardianVector.archetype)],
  guardianVector.dna,
);
for (const archetype of ARCHETYPES) {
  assert.equal(ARCHETYPE_BIASES[archetype].reduce((sum, value) => sum + value, 0), 0, archetype);
}

for (const vector of acceptance.vectors) {
  const dna = generateDna(Buffer.from(vector.seed_hex, "hex"), vector.archetype);
  assert.deepEqual([...dna], vector.dna, vector.id);
  assert.equal(dnaSha256(dna), vector.dna_sha256, vector.id);
}

for (const point of acceptance.modifier_curve_bp) {
  assert.equal(modifierBasisPoints(point.score), point.basis_points, `curve ${point.score}`);
}

for (const vector of acceptance.evolution_vectors) {
  const dna = applyMonthlyEvolution(
    baseDna(vector.archetype),
    vector.changes,
    vector.monthly_points_used,
    vector.prestige_points_used,
  );
  assert.deepEqual([...dna], vector.dna, vector.id);
}

const corpusHash = createHash("sha256");
let profiles = 0;
let maxJitter = 0;
for (const archetype of ARCHETYPES) {
  const perArchetypeHash = createHash("sha256");
  const template = BASE_PROFILES[archetype];
  for (let index = 0; index < simulation.samples_per_archetype; index += 1) {
    const indexBytes = Buffer.alloc(4);
    indexBytes.writeUInt32BE(index);
    const seed = createHash("sha256")
      .update(`${simulation.simulation_domain}\0`, "ascii")
      .update(archetype, "ascii")
      .update(indexBytes)
      .digest();
    const dna = generateDna(seed, archetype);
    const bytes = Buffer.from(dna);
    perArchetypeHash.update(bytes);
    corpusHash.update(bytes);
    maxJitter = Math.max(maxJitter, ...dna.map((value, position) => Math.abs(value - template[position])));
    profiles += 1;
  }
  assert.equal(
    perArchetypeHash.digest("hex"),
    simulation.per_archetype[archetype].dna_corpus_sha256,
    `${archetype} simulation corpus`,
  );
}

assert.equal(profiles, simulation.total_profiles);
assert.equal(maxJitter, simulation.max_abs_jitter_from_template);
assert.equal(corpusHash.digest("hex"), simulation.corpus_sha256);
console.log(`TypeScript parity passed: ${acceptance.vectors.length} acceptance vectors; ${profiles} simulated profiles.`);
