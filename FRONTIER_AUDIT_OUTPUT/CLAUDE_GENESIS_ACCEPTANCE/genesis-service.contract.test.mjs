// Contract for Begin Genesis (unit B), from the owner's decisions of 2026-12-22.
// `runGenesisContract(makeService)` is written for Codex's real service; the test double at the bottom
// only proves the contract is executable today. The double delegates all DNA math to Codex's engine and
// is NOT a production implementation.
//
// Service interface the contract expects:
//   beginGenesis({ playerId, commanderId, doctrine }) -> { commanderId, archetype, dna, generatorVersion, created }
//   ownerView(playerId, commanderId)  -> object sent to the owner
//   publicView(viewerId, ownerId, commanderId) -> object sent to anyone else
//   legacyFields(commanderId) -> the stored CommanderAvatar fields (id, tier, name, attackBonus, ...)
//   seedFor(commanderId) -> Uint8Array (server-internal, for the leak check only)
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { pathToFileURL } from "node:url";
// GENESIS_ENGINE: path to the engine under test (default: Codex prototype). Point it at the integrated shared/commanderGenesis.ts.
const engine = await import(process.env.GENESIS_ENGINE ? pathToFileURL(process.env.GENESIS_ENGINE).href : "../CODEX_GENESIS/genesis_math.ts");

export function runGenesisContract(name, makeService) {
  const legacy = { id: "cmd-legacy-1", tier: "reaper", name: "Reaper #1", attackBonus: 33, defenseBonus: 5, specialAbility: "Annihilate", mintedAt: 1797000000000, totalKills: 4 };
  const fresh = () => makeService({ players: { p1: [structuredClone(legacy)], p2: [] } });

  test(`${name}: a legacy Commander is unseeded until its owner begins Genesis, and reads do not seed it`, async () => {
    const s = fresh();
    for (let i = 0; i < 3; i++) {
      const v = await s.ownerView("p1", legacy.id);
      assert.equal(v.dna ?? null, null);
      assert.match(JSON.stringify(v), /not seeded/i);
    }
    assert.deepEqual(await s.legacyFields(legacy.id), legacy);
  });

  test(`${name}: twenty concurrent Begin Genesis requests generate exactly once`, async () => {
    const s = fresh();
    const results = await Promise.all(Array.from({ length: 20 }, () => s.beginGenesis({ playerId: "p1", commanderId: legacy.id, doctrine: "architect" })));
    assert.equal(results.filter((r) => r.created).length, 1);
    const dnas = new Set(results.map((r) => r.dna.join(",")));
    assert.equal(dnas.size, 1);
    assert.equal(engine.validateDna(results[0].dna).length, 10);
  });

  test(`${name}: a retry, even with a different doctrine, returns the first committed DNA`, async () => {
    const s = fresh();
    const first = await s.beginGenesis({ playerId: "p1", commanderId: legacy.id, doctrine: "diplomat" });
    const retry = await s.beginGenesis({ playerId: "p1", commanderId: legacy.id, doctrine: "reaper" });
    assert.equal(retry.created, false);
    assert.equal(retry.archetype, "diplomat");
    assert.deepEqual(retry.dna, first.dna);
  });

  test(`${name}: only the authenticated owner may begin Genesis; unknown Commanders are rejected`, async () => {
    const s = fresh();
    await assert.rejects(() => s.beginGenesis({ playerId: "p2", commanderId: legacy.id, doctrine: "sentinel" }));
    await assert.rejects(() => s.beginGenesis({ playerId: "p1", commanderId: "cmd-missing", doctrine: "sentinel" }));
    await assert.rejects(() => s.beginGenesis({ playerId: "p1", commanderId: legacy.id, doctrine: "conqueror" }));
  });

  test(`${name}: identity, tier, name, battle values and kills are unchanged by Genesis`, async () => {
    const s = fresh();
    await s.beginGenesis({ playerId: "p1", commanderId: legacy.id, doctrine: "guardian" });
    assert.deepEqual(await s.legacyFields(legacy.id), legacy);
  });

  test(`${name}: Guardian seeds a Sentinel`, async () => {
    const s = fresh();
    const r = await s.beginGenesis({ playerId: "p1", commanderId: legacy.id, doctrine: "Guardian" });
    assert.equal(r.archetype, "sentinel");
  });

  test(`${name}: the raw seed never appears in owner or public views; rivals see no DNA`, async () => {
    const s = fresh();
    await s.beginGenesis({ playerId: "p1", commanderId: legacy.id, doctrine: "phantom" });
    const raw = Buffer.from(await s.seedFor(legacy.id));
    const owner = JSON.stringify(await s.ownerView("p1", legacy.id));
    const rival = JSON.stringify(await s.publicView("p2", "p1", legacy.id));
    for (const body of [owner, rival]) {
      assert.ok(!body.includes(raw.toString("hex")), "hex seed leaked");
      assert.ok(!body.includes(raw.toString("base64")), "base64 seed leaked");
      assert.ok(!/"seed"/i.test(body), "seed key present");
    }
    assert.ok(JSON.parse(owner).dna?.length === 10, "owner sees full DNA");
    assert.equal(JSON.parse(rival).dna ?? null, null, "rival must not see DNA");
  });
}

// ── Test double (proves the contract runs; delegates DNA math to Codex's engine) ─────────────────
function makeDouble({ players }) {
  const commanders = new Map();
  for (const [playerId, list] of Object.entries(players)) for (const c of list) commanders.set(c.id, { owner: playerId, avatar: c });
  const seeds = new Map(); // server-only
  const profiles = new Map();
  const inflight = new Map();
  return {
    async beginGenesis({ playerId, commanderId, doctrine }) {
      const entry = commanders.get(commanderId);
      if (!entry || entry.owner !== playerId) throw new Error("not your Commander");
      const archetype = engine.canonicalArchetype(doctrine);
      if (profiles.has(commanderId)) return { ...profiles.get(commanderId), created: false };
      if (!inflight.has(commanderId)) {
        inflight.set(commanderId, (async () => {
          const s = randomBytes(32);
          seeds.set(commanderId, s);
          const p = { commanderId, archetype, dna: [...engine.generateDna(s, archetype)], generatorVersion: engine.GENERATOR_VERSION };
          profiles.set(commanderId, p);
          return p;
        })());
        const p = await inflight.get(commanderId);
        return { ...p, created: true };
      }
      return { ...(await inflight.get(commanderId)), created: false };
    },
    async ownerView(playerId, commanderId) {
      const entry = commanders.get(commanderId);
      if (!entry || entry.owner !== playerId) throw new Error("not your Commander");
      const p = profiles.get(commanderId);
      return p ? { ...entry.avatar, dna: p.dna, archetype: p.archetype, generatorVersion: p.generatorVersion } : { ...entry.avatar, dna: null, status: "Legacy / DNA not seeded" };
    },
    async publicView(_viewer, _owner, commanderId) {
      const entry = commanders.get(commanderId);
      const p = profiles.get(commanderId);
      return { id: entry.avatar.id, name: entry.avatar.name, tier: entry.avatar.tier, archetype: p?.archetype ?? null };
    },
    async legacyFields(commanderId) { return structuredClone(commanders.get(commanderId).avatar); },
    async seedFor(commanderId) { return seeds.get(commanderId); },
  };
}

runGenesisContract("reference test double", makeDouble);
