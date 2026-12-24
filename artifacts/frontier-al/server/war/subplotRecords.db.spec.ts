/**
 * Subplot battle records and main-plot ownership, on real Postgres (DbStorage) in a database this file creates and
 * drops. Run with `pnpm run test:db:local`. Proves: every resolved subplot strike leaves one durable record that
 * both parties (and only they) can read; an offline defender still has it on return; acknowledging one side never
 * hides it from the other; recording is idempotent; and a main-plot raid never changes who owns the plot.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { Pool, Client } from "pg";

const BASE = process.env.DATABASE_URL;

describe.skipIf(!BASE)("Subplot war records (DbStorage / Postgres)", () => {
  const name = `swar_${randomUUID().slice(0, 8)}`;
  let storage: any; let db: any; let s: any; let pool: Pool;
  let rec: typeof import("./subplotRecords");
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
    const { DbStorage } = await import("../storage/db");
    ({ db } = await import("../db"));
    s = await import("../db-schema");
    rec = await import("./subplotRecords");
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

  async function newPlayer(label: string) {
    const id = randomUUID();
    await db.insert(s.players).values({ id, address: id, name: label, iron: 1000, fuel: 1000, crystal: 50 });
    await storage.createPersonalCommander(id, `${label} Prime`);
    return id;
  }
  async function newParcel(ownerId: string) {
    const id = randomUUID(); plot += 1;
    await db.insert(s.parcels).values({ id, plotId: plot, lat: 0, lng: plot, biome: "plains", richness: 80, ownerId, ownerType: "player", lastAscendClaimTs: Date.now() });
    return { id, plotId: plot };
  }
  async function newSubParcel(parentPlotId: number, ownerId: string, subIndex = 3) {
    const id = randomUUID();
    await db.insert(s.subParcels).values({ id, parentPlotId, subIndex, ownerId, ownerType: "player", createdAt: Date.now() });
    return id;
  }
  const strike = (attackerId: string, subParcelId: string) =>
    storage.attackSubParcel(subParcelId, attackerId, { attackerParcelId: "", troops: 10, iron: 100, fuel: 50, crystal: 0 });

  async function fight() {
    const alice = await newPlayer("Alice"); const bob = await newPlayer("Bob"); const eve = await newPlayer("Eve");
    const parent = await newParcel(bob);
    const sp = await newSubParcel(parent.plotId, bob);
    const result = await strike(alice, sp);
    return { alice, bob, eve, parent, sp, result };
  }

  it("writes one durable record per strike, naming both sides and the territory to open", async () => {
    const { alice, bob, parent, sp, result } = await fight();
    expect(result.error).toBeUndefined();
    const [row] = (await pool.query("SELECT * FROM subplot_battle_records WHERE id = $1", [result.battleId])).rows;
    expect(row).toMatchObject({ sub_parcel_id: sp, parent_plot_id: parent.plotId, parent_parcel_id: parent.id, sub_index: 3, attacker_id: alice, defender_id: bob, attacker_name: "Alice", defender_name: "Bob", outcome: result.outcome });
    expect(row.ownership_changed).toBe(result.outcome === "attacker_wins");
    const [owner] = (await pool.query("SELECT owner_id FROM sub_parcels WHERE id = $1", [sp])).rows;
    expect(owner.owner_id).toBe(result.outcome === "attacker_wins" ? alice : bob);
    // activity history carries the same fact
    const ev = (await pool.query("SELECT description FROM game_events WHERE battle_id = $1", [result.battleId])).rows;
    expect(ev).toHaveLength(1);
    expect(ev[0].description).toMatch(/subplot 4 of plot #/);
  });

  it("an offline defender still has the record on return; a bystander has none", async () => {
    const { alice, bob, eve, result } = await fight();
    const forBob = await rec.listSubplotRecordsFor(bob, { unseenOnly: true });
    expect(forBob.map((r) => r.id)).toContain(result.battleId);
    expect((await rec.listSubplotRecordsFor(alice)).map((r) => r.id)).toContain(result.battleId);
    expect(await rec.listSubplotRecordsFor(eve)).toEqual([]);
  });

  it("acknowledging marks only the caller's side, and a bystander cannot acknowledge anything", async () => {
    const { alice, bob, eve, result } = await fight();
    expect(await rec.acknowledgeSubplotRecords(eve, [result.battleId])).toBe(0);
    expect(await rec.acknowledgeSubplotRecords(bob, [result.battleId])).toBe(1);
    expect(await rec.acknowledgeSubplotRecords(bob, [result.battleId])).toBe(0); // repeat is a no-op
    expect((await rec.listSubplotRecordsFor(bob, { unseenOnly: true })).map((r) => r.id)).not.toContain(result.battleId);
    expect((await rec.listSubplotRecordsFor(alice, { unseenOnly: true })).map((r) => r.id)).toContain(result.battleId);
  });

  it("recording the same battle twice (a replay) never creates a second record", async () => {
    const { alice, bob, parent, sp, result } = await fight();
    const [rows] = [(await rec.listSubplotRecordsFor(bob))];
    const original = rows.find((r) => r.id === result.battleId)!;
    await rec.insertSubplotRecord(db, { ...original, ts: original.ts + 1 }, { attackerPower: 1, defenderPower: 1 });
    const n = Number((await pool.query("SELECT count(*) FROM subplot_battle_records WHERE id = $1", [result.battleId])).rows[0].count);
    expect(n).toBe(1);
    void alice; void parent; void sp;
  });

  it("what is read back or sent to a player never contains power numbers, though the table keeps them", async () => {
    const { bob, alice, result } = await fight();
    for (const who of [bob, alice]) expect(JSON.stringify(await rec.listSubplotRecordsFor(who))).not.toMatch(/power/i);
    const [row] = (await pool.query("SELECT attacker_power, defender_power FROM subplot_battle_records WHERE id = $1", [result.battleId])).rows;
    expect(row.attacker_power).toBeGreaterThan(0);
    expect(JSON.stringify(result.warRecord)).not.toMatch(/power/i);
  });

  it("a refused strike (own subplot) leaves no record", async () => {
    const bob = await newPlayer("Bob2");
    const parent = await newParcel(bob);
    const sp = await newSubParcel(parent.plotId, bob);
    const before = Number((await pool.query("SELECT count(*) FROM subplot_battle_records")).rows[0].count);
    const refused = await strike(bob, sp);
    expect(refused.error).toBeTruthy();
    expect(Number((await pool.query("SELECT count(*) FROM subplot_battle_records")).rows[0].count)).toBe(before);
  });

  it("a resolved main-plot raid never changes who owns the plot, whoever wins", async () => {
    const defender = await newPlayer("Dana");
    const outcomes = new Set<string>();
    for (let i = 0; i < 6; i++) {
      const attacker = await newPlayer(`Raider${i}`);
      const target = await newParcel(defender);
      const battle = await storage.deployAttack({ attackerId: attacker, targetParcelId: target.id, troopsCommitted: 10 + i * 40, resourcesBurned: { iron: 100, fuel: 50 } });
      await pool.query("UPDATE battles SET start_ts = start_ts - 7200000, resolve_ts = resolve_ts - 7200000 WHERE id = $1", [battle.id]);
      await storage.resolveBattles();
      const [b] = (await pool.query("SELECT status, outcome FROM battles WHERE id = $1", [battle.id])).rows;
      expect(b.status).toBe("resolved");
      outcomes.add(b.outcome);
      const [p] = (await pool.query("SELECT owner_id FROM parcels WHERE id = $1", [target.id])).rows;
      expect(p.owner_id).toBe(defender);
    }
    expect(outcomes.size).toBeGreaterThan(0);
  });
});
