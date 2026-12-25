/**
 * Attack authorization for free personal Commanders, on real Postgres (DbStorage) in a
 * database this file creates and drops. Mirrors personal-commander.spec.ts (MemStorage):
 * a named personal Commander authorizes one concurrent attack with no NFT, an Officer
 * keeps its tier, nothing else about the gate (resources, ownership, cooldown) is relaxed.
 * Run with `pnpm run test:db:local`.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { Pool, Client } from "pg";
import { NO_COMMANDER_MESSAGE } from "@shared/personalCommander";
import { COMMANDER_LOCK_MS } from "@shared/schema";

const BASE = process.env.DATABASE_URL;

describe.skipIf(!BASE)("free personal Commander attack authorization (DbStorage / Postgres)", () => {
  const name = `pcatk_${randomUUID().slice(0, 8)}`;
  let storage: any;
  let db: any;
  let s: any;
  let pool: Pool;
  let plot = 0;

  const url = (database: string) => { const u = new URL(BASE!); u.pathname = `/${database}`; return u.toString(); };

  beforeAll(async () => {
    const admin = new Client({ connectionString: BASE });
    await admin.connect();
    await admin.query(`CREATE DATABASE ${admin.escapeIdentifier(name)}`);
    await admin.end();
    const { migrate } = await import("../../script/local/database");
    await migrate(url(name));
    process.env.DATABASE_URL = url(name);
    pool = new Pool({ connectionString: url(name) });
    await pool.query("INSERT INTO game_meta (id, initialized, current_turn, last_update_ts) VALUES (1, true, 1, 0)");
    const { DbStorage } = await import("./db");
    ({ db } = await import("../db"));
    s = await import("../db-schema");
    storage = new DbStorage();
    await storage.initialize();
  }, 60_000);

  afterAll(async () => {
    process.env.DATABASE_URL = BASE;
    await pool?.end();
    const admin = new Client({ connectionString: BASE });
    await admin.connect();
    await admin.query(`DROP DATABASE ${admin.escapeIdentifier(name)} WITH (FORCE)`);
    await admin.end();
  });

  const officer = (tier: "sentinel" | "phantom" | "reaper") => ({
    id: randomUUID(), tier, name: `${tier} officer`, attackBonus: 12, defenseBonus: 4,
    specialAbility: "None", mintedAt: 1_797_000_000_000, totalKills: 0,
  });

  async function newPlayer(values: Record<string, unknown> = {}) {
    const id = randomUUID();
    await db.insert(s.players).values({ id, address: id, name: `P-${id.slice(0, 4)}`, iron: 1000, fuel: 1000, crystal: 50, ...values });
    return id;
  }
  async function newParcel(ownerId: string) {
    const id = randomUUID();
    plot += 1;
    await db.insert(s.parcels).values({
      id, plotId: plot, lat: 0, lng: plot, biome: "plains", richness: 80, ownerId,
      ownerType: "player", lastAscendClaimTs: Date.now(),
    });
    return id;
  }
  const attack = (attackerId: string, targetParcelId: string, extra: Record<string, unknown> = {}) => storage.deployAttack({
    attackerId, targetParcelId, troopsCommitted: 10, resourcesBurned: { iron: 100, fuel: 50 }, ...extra,
  });
  const state = async (playerId: string) => (await pool.query(
    "SELECT iron, fuel, crystal, commanders FROM players WHERE id = $1", [playerId])).rows[0];
  const battleCount = async (playerId: string) => Number((await pool.query(
    "SELECT count(*) FROM battles WHERE attacker_id = $1", [playerId])).rows[0].count);

  it("refuses a player with no Officer and no personal Commander, without charging or locking anything", async () => {
    const attacker = await newPlayer();
    const target = await newParcel(await newPlayer());
    await expect(attack(attacker, target)).rejects.toThrow(NO_COMMANDER_MESSAGE);
    expect(await state(attacker)).toMatchObject({ iron: 1000, fuel: 1000, crystal: 50 });
    expect(await battleCount(attacker)).toBe(0);
    const [{ active_battle_id }] = (await pool.query("SELECT active_battle_id FROM parcels WHERE id = $1", [target])).rows;
    expect(active_battle_id).toBeNull();
  });

  it("lets a named personal Commander attack with no NFT: costs charged, no Officer involved", async () => {
    const attacker = await newPlayer();
    await storage.createPersonalCommander(attacker, "Vesper");
    const target = await newParcel(await newPlayer());
    const battle = await attack(attacker, target);
    expect(battle.status).toBe("pending");
    expect(battle.commanderId ?? null).toBeNull();
    expect(await state(attacker)).toMatchObject({ iron: 900, fuel: 950, commanders: [] });
    expect(await battleCount(attacker)).toBe(1);
    const [{ active_battle_id }] = (await pool.query("SELECT active_battle_id FROM parcels WHERE id = $1", [target])).rows;
    expect(active_battle_id).toBe(battle.id);
  });

  it("holds a free player to ONE concurrent attack and charges nothing for the refused one", async () => {
    const attacker = await newPlayer();
    await storage.createPersonalCommander(attacker, "Ostrava");
    const owner = await newPlayer();
    const [t1, t2] = [await newParcel(owner), await newParcel(owner)];
    await attack(attacker, t1);
    await expect(attack(attacker, t2)).rejects.toThrow(/Attack limit reached/);
    expect(await state(attacker)).toMatchObject({ iron: 900, fuel: 950 });
    expect(await battleCount(attacker)).toBe(1);
  });

  it("serializes five simultaneous attacks from one free player into exactly one battle", async () => {
    const attacker = await newPlayer();
    await storage.createPersonalCommander(attacker, "Halcyon");
    const owner = await newPlayer();
    const targets = await Promise.all([1, 2, 3, 4, 5].map(() => newParcel(owner)));
    const results = await Promise.allSettled(targets.map(t => attack(attacker, t)));
    expect(results.filter(r => r.status === "fulfilled")).toHaveLength(1);
    expect(await battleCount(attacker)).toBe(1);
    expect(await state(attacker)).toMatchObject({ iron: 900, fuel: 950 });
  });

  it("keeps every other rule: own territory, insufficient resources, post-loss cooldown", async () => {
    const attacker = await newPlayer({ iron: 20 });
    await storage.createPersonalCommander(attacker, "Marrow");
    const own = await newParcel(attacker);
    await expect(attack(attacker, own)).rejects.toThrow("Cannot attack your own territory");
    const target = await newParcel(await newPlayer());
    await expect(attack(attacker, target)).rejects.toThrow(/Insufficient resources/);

    const cooling = await newPlayer({ attackCooldownUntil: Date.now() + 60_000 });
    await storage.createPersonalCommander(cooling, "Tallow");
    await expect(attack(cooling, await newParcel(await newPlayer()))).rejects.toThrow(/attack cooldown/i);
    expect(await state(cooling)).toMatchObject({ iron: 1000, fuel: 1000 });
  });

  it("does not let one player's personal Commander authorize another player's attack", async () => {
    const named = await newPlayer();
    await storage.createPersonalCommander(named, "Isolde");
    const other = await newPlayer();
    await expect(attack(other, await newParcel(await newPlayer()))).rejects.toThrow(NO_COMMANDER_MESSAGE);
    expect(await battleCount(other)).toBe(0);
  });

  it("an Officer owner is unchanged: tier cap, Officer locked, bonus applied, no personal Commander needed", async () => {
    const reaper = officer("reaper");
    const attacker = await newPlayer({ commanders: [reaper] });
    const owner = await newPlayer();
    const [t1, t2, t3, t4] = await Promise.all([1, 2, 3, 4].map(() => newParcel(owner)));
    await attack(attacker, t1, { commanderId: reaper.id });
    const after = await state(attacker);
    expect(after.commanders[0].lockedUntil).toBeGreaterThan(Date.now() + COMMANDER_LOCK_MS - 60_000);
    await expect(attack(attacker, t2, { commanderId: reaper.id })).rejects.toThrow(/currently deployed/);
    // The reaper tier allows three at once; attacks 2 and 3 without naming an Officer count against the same cap.
    await attack(attacker, t2);
    await attack(attacker, t3);
    await expect(attack(attacker, t4)).rejects.toThrow(/Attack limit reached/);
  });

  it("an Officer owner who also has a personal Commander keeps the Officer's tier cap, not the free baseline", async () => {
    const phantom = officer("phantom");
    const attacker = await newPlayer({ commanders: [phantom] });
    await storage.createPersonalCommander(attacker, "Corvin");
    const owner = await newPlayer();
    const [t1, t2, t3] = await Promise.all([1, 2, 3].map(() => newParcel(owner)));
    await attack(attacker, t1);
    await attack(attacker, t2);
    await expect(attack(attacker, t3)).rejects.toThrow(/Attack limit reached/);
  });

  async function newSubParcel(ownerId: string) {
    const id = randomUUID();
    plot += 1;
    await db.insert(s.subParcels).values({ id, parentPlotId: plot, subIndex: 0, ownerId, ownerType: "player", createdAt: Date.now() });
    return id;
  }
  const strike = (attackerId: string, subParcelId: string, extra: Record<string, unknown> = {}) =>
    storage.attackSubParcel(subParcelId, attackerId, { attackerParcelId: "", troops: 10, iron: 100, fuel: 50, crystal: 0, ...extra });

  it("sub-parcel strike: refused without a Commander, allowed with a named one (no Officer lock)", async () => {
    const attacker = await newPlayer();
    const target = await newSubParcel(await newPlayer());
    const refused = await strike(attacker, target);
    expect(refused.error).toBe(NO_COMMANDER_MESSAGE);
    expect(await state(attacker)).toMatchObject({ iron: 1000, fuel: 1000 });

    await storage.createPersonalCommander(attacker, "Wren");
    const result = await strike(attacker, target);
    expect(result.error).toBeUndefined();
    expect(["attacker_wins", "defender_wins"]).toContain(result.outcome);
    expect(await state(attacker)).toMatchObject({ iron: 900, fuel: 950, commanders: [] });
  });

  it("the personal Commander takes the Officer deployment lock: after a battle resolves the next attack waits, charging nothing", async () => {
    const attacker = await newPlayer();
    await storage.createPersonalCommander(attacker, "Sable");
    const owner = await newPlayer();
    const [t1, t2] = [await newParcel(owner), await newParcel(owner)];
    const first = await attack(attacker, t1);
    const lock = (await storage.getPersonalCommander(attacker)).lockedUntil;
    expect(lock).toBeGreaterThan(Date.now() + COMMANDER_LOCK_MS - 60_000);
    // The battle resolves; the cap is free again, but the Commander is still on its deployment lock.
    await pool.query("UPDATE battles SET status = 'resolved' WHERE id = $1", [first.id]);
    await pool.query("UPDATE parcels SET active_battle_id = NULL WHERE id = $1", [t1]);
    await expect(attack(attacker, t2)).rejects.toThrow(/still leading the last deployment/);
    expect(await state(attacker)).toMatchObject({ iron: 900, fuel: 950 });
    expect(await battleCount(attacker)).toBe(1);
    // Once the lock passes, the Commander leads again.
    await pool.query("UPDATE personal_commanders SET locked_until = $2 WHERE player_id = $1", [attacker, Date.now() - 1]);
    await attack(attacker, t2);
    expect(await battleCount(attacker)).toBe(2);
  });

  it("sub-parcel strike: the personal Commander's deployment lock applies, so free strikes cannot repeat back to back", async () => {
    const attacker = await newPlayer();
    await storage.createPersonalCommander(attacker, "Lark");
    const owner = await newPlayer();
    const first = await strike(attacker, await newSubParcel(owner));
    expect(first.error).toBeUndefined();
    const second = await strike(attacker, await newSubParcel(owner));
    expect(second.error).toMatch(/still leading the last deployment/);
    expect(await state(attacker)).toMatchObject({ iron: 900, fuel: 950 });
  });

  it("sub-parcel strike: an Officer owner must still choose an Officer", async () => {
    const attacker = await newPlayer({ commanders: [officer("sentinel")] });
    await storage.createPersonalCommander(attacker, "Dace");
    const result = await strike(attacker, await newSubParcel(await newPlayer()));
    expect(result.error).toBe("Choose an Officer to lead the strike");
    expect(await state(attacker)).toMatchObject({ iron: 1000, fuel: 1000 });
  });
});
