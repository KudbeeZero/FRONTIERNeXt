/**
 * What a battle was launched with, on real Postgres: kept with the battle, unchanged by later play, a restart or the settlement, and enough
 * to work the battle out again. And its lasting replay: written with the settlement or not at all. In a database this file creates and drops.
 */
import { randomUUID } from "node:crypto";
import { Client, Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resolveBattle } from "../engine/battle/resolve";
import { parseStoredBattleSnapshot, replayBattleInputFromStoredBattle } from "../engine/battle/snapshotReplay";

const BASE = process.env.DATABASE_URL;

describe.skipIf(!BASE)("battle snapshots and replays (Postgres)", () => {
  const name = `snapshot_${randomUUID().slice(0, 8)}`, url = () => { const u = new URL(BASE!); u.pathname = `/${name}`; return u.toString(); };
  let pool: Pool, storage: any, fresh: () => Promise<any>, db: any, s: typeof import("../db-schema"), plot = 0;

  beforeAll(async () => {
    const admin = new Client({ connectionString: BASE });
    await admin.connect();
    await admin.query(`CREATE DATABASE ${admin.escapeIdentifier(name)}`);
    await admin.end();
    await (await import("../../script/local/database")).migrate(url());
    process.env.DATABASE_URL = url();
    pool = new Pool({ connectionString: url() });
    await pool.query("INSERT INTO game_meta (id, initialized, current_turn, last_update_ts) VALUES (1, true, 1, 0)");
    const { DbStorage } = await import("./db");
    ({ db } = await import("../db"));
    s = await import("../db-schema");
    fresh = async () => { const x = new DbStorage(); await x.initialize(); return x; };
    storage = await fresh();
  }, 90_000);
  afterAll(async () => {
    process.env.DATABASE_URL = BASE;
    await pool?.end();
    const admin = new Client({ connectionString: BASE });
    await admin.connect();
    await admin.query(`DROP DATABASE ${admin.escapeIdentifier(name)} WITH (FORCE)`);
    await admin.end();
  });

  const row = async (id: string) => (await pool.query("SELECT * FROM battles WHERE id=$1", [id])).rows[0];
  const replays = async (id: string) => (await pool.query("SELECT * FROM battle_replays WHERE battle_id=$1", [id])).rows;
  const due = (id: string) => pool.query("UPDATE battles SET resolve_ts=1 WHERE id=$1", [id]);
  async function launch(troops = 10) {
    const person = async () => { const id = randomUUID(); await db.insert(s.players).values({ id, address: id, name: `P-${id.slice(0, 4)}`, iron: 1000, fuel: 1000, crystal: 100 }); await pool.query("INSERT INTO personal_commanders (id, player_id, name, created_at) VALUES ($1, $2, 'Test', 1)", [randomUUID(), id]); return id; };
    const land = async (ownerId: string, extra: object = {}) => { const id = randomUUID(); plot += 1; await db.insert(s.parcels).values({ id, plotId: plot, lat: 0, lng: plot * 10, biome: "mountain", richness: 80, ownerId, ownerType: "player", ironStored: 100, fuelStored: 40, ...extra }); return id; };
    const attacker = await person(), defender = await person(), from = await land(attacker), target = await land(defender, { defenseLevel: 2, improvements: [{ type: "turret", level: 1 }] });
    const battle = await storage.deployAttack({ attackerId: attacker, targetParcelId: target, sourceParcelId: from, troopsCommitted: troops, resourcesBurned: { iron: 100, fuel: 50 }, crystalBurned: 7 });
    return { attacker, defender, target, id: battle.id as string };
  }

  it("keeps the launch with the battle, and the engine works out the same battle from it", async () => {
    const { id } = await launch(), kept = await row(id), snapshot = parseStoredBattleSnapshot(kept.battle_snapshot);
    expect(snapshot.profile.commitment).toEqual({ troops: 10, iron: 100, fuel: 50, crystal: 7 });
    expect(snapshot.profile.targetDefense).toMatchObject({ defenseLevel: 2, biome: "mountain", improvements: [{ type: "turret", level: 1 }] });
    const again = resolveBattle(replayBattleInputFromStoredBattle(id, snapshot));
    // The columns hold 4-byte numbers.
    expect(again.attackerPower / (1 + again.randFactor / 100)).toBeCloseTo(kept.attacker_power, 3);
    expect(again.defenderPower).toBeCloseTo(kept.defender_power, 3);
    const turned = Object.fromEntries(Object.entries(kept.battle_snapshot).reverse());
    expect(parseStoredBattleSnapshot(turned)).toEqual(snapshot);
  });

  it("is untouched by later building, a restart and the settlement, which gives the result the launch foretold", async () => {
    const { id, target } = await launch(), before = await row(id), foretold = resolveBattle(replayBattleInputFromStoredBattle(id, parseStoredBattleSnapshot(before.battle_snapshot)));
    await pool.query("UPDATE parcels SET defense_level=10, biome='desert', improvements='[]' WHERE id=$1", [target]);
    await due(id);
    const settled = await (await fresh()).resolveBattles();
    const after = await row(id);
    expect(settled.map((b: { id: string }) => b.id)).toContain(id);
    expect(after.battle_snapshot).toEqual(before.battle_snapshot);
    expect([after.outcome, after.rand_factor]).toEqual([foretold.outcome, foretold.randFactor]);
    const [r] = await replays(id);
    expect(r).toMatchObject({ outcome: foretold.outcome, biome: "mountain", rand_factor: foretold.randFactor });
    expect(await (await fresh()).resolveBattles()).toEqual([]);
    expect(await row(id)).toEqual(after);
  });

  it("writes the lasting replay with the settlement: a settlement that fails leaves none behind", async () => {
    const { id } = await launch();
    await due(id);
    await pool.query("CREATE FUNCTION no_meta() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'power cut'; END $$");
    await pool.query("CREATE TRIGGER no_meta BEFORE UPDATE ON game_meta FOR EACH ROW EXECUTE FUNCTION no_meta()");
    await expect(storage.resolveBattles()).rejects.toThrow(/power cut/);
    await new Promise((r) => setTimeout(r, 300));
    expect([(await row(id)).status, (await replays(id)).length]).toEqual(["pending", 0]);
    await pool.query("DROP FUNCTION no_meta CASCADE");
    await storage.resolveBattles();
    expect([(await row(id)).status, (await replays(id)).length]).toEqual(["resolved", 1]);
  });

  it("settles the battle even if the replay cannot be written", async () => {
    const { id } = await launch();
    await due(id);
    await pool.query("ALTER TABLE battle_replays RENAME TO battle_replays_away");
    try {
      await storage.resolveBattles();
      expect((await row(id)).status).toBe("resolved");
    } finally { await pool.query("ALTER TABLE battle_replays_away RENAME TO battle_replays"); }
  });

  it("two servers settling at once, twice over, settle once and leave one replay", async () => {
    const { id, attacker, defender } = await launch(), other = await fresh(), purse = async () => (await pool.query("SELECT id, iron, fuel, crystal FROM players WHERE id = ANY($1) ORDER BY id", [[attacker, defender]])).rows;
    await due(id);
    const settled = (await Promise.all([storage.resolveBattles(), other.resolveBattles(), storage.resolveBattles(), other.resolveBattles()])).flat().filter((b: { id: string }) => b.id === id);
    expect(settled.length).toBe(1); expect((await replays(id)).length).toBe(1);
    const after = await purse(); await (await fresh()).resolveBattles(); expect(await purse()).toEqual(after);
  });

  it("settles, pays and keeps the replay while Redis never answers, and does not wait for it", async () => {
    const { FakeRedis } = await import("../testing/fakeRedis"), { resetRedisPause } = await import("../services/redis"), fake = await new FakeRedis().start(); fake.mood = "hangs";
    process.env.UPSTASH_REDIS_REST_URL = fake.url; process.env.UPSTASH_REDIS_REST_TOKEN = "test"; resetRedisPause();
    try {
      const { id } = await launch(); await due(id); const t = performance.now(), settled = await storage.resolveBattles(); const waited = performance.now() - t;
      expect(settled.map((b: { id: string }) => b.id)).toContain(id); expect((await replays(id)).length).toBe(1); expect(waited).toBeLessThan(1_500);
      await expect.poll(() => fake.seen.some(([c]) => /set/i.test(c))).toBe(true);
      const seen = fake.seen.length; await storage.getSlimGameState(); expect(fake.seen.length).toBe(seen);
    } finally { delete process.env.UPSTASH_REDIS_REST_URL; delete process.env.UPSTASH_REDIS_REST_TOKEN; await fake.stop(); resetRedisPause(); }
  });
});
