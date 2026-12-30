/**
 * A paid plot and the payment that bought it are recorded in one step, so a
 * failure never burns the payment and a retry never grants twice.
 *
 * Real Postgres only, in a database this file creates and drops. Synthetic
 * payment ids: nothing here signs or sends a transaction.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { Pool, Client } from "pg";

const BASE = process.env.DATABASE_URL;

describe.skipIf(!BASE)("paid land purchase (DbStorage / Postgres)", () => {
  const name = `paid_${randomUUID().slice(0, 8)}`;
  let storage: any;
  let db: any;
  let s: any;
  let pool: Pool;
  let plot = 0;

  const url = (database: string) => {
    const u = new URL(BASE!);
    u.pathname = `/${database}`;
    return u.toString();
  };

  beforeAll(async () => {
    const admin = new Client({ connectionString: BASE });
    await admin.connect();
    await admin.query(`CREATE DATABASE ${name}`);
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
    await admin.query(`DROP DATABASE ${name} WITH (FORCE)`);
    await admin.end();
  });

  async function player() {
    const id = randomUUID();
    await db.insert(s.players).values({ id, address: id, name: "P" });
    return id;
  }
  async function forSale() {
    const id = randomUUID();
    plot += 1;
    await db.insert(s.parcels).values({ id, plotId: plot, lat: 0, lng: plot, biome: "plains", richness: 50, purchasePriceAlgo: 0.5, lastAscendClaimTs: Date.now() });
    return id;
  }
  const buy = (playerId: string, parcelId: string, txId: string) => storage.purchaseLand({ playerId, parcelId }, { txId });
  const redemption = async (txId: string) => (await pool.query("SELECT ref_id, player_id FROM redeemed_payments WHERE tx_id=$1", [txId])).rows[0];
  const owner = async (id: string) => (await pool.query("SELECT owner_id FROM parcels WHERE id=$1", [id])).rows[0].owner_id;
  const captured = async (id: string) => (await pool.query("SELECT territories_captured AS n FROM players WHERE id=$1", [id])).rows[0].n;

  it("records the payment with the plot", async () => {
    const [who, where, tx] = [await player(), await forSale(), randomUUID()];
    await buy(who, where, tx);
    expect(await owner(where)).toBe(who);
    expect(await redemption(tx)).toEqual({ ref_id: where, player_id: who });
  });

  it("tells a repeat that the plot is already theirs and grants nothing more", async () => {
    const [who, where, tx] = [await player(), await forSale(), randomUUID()];
    await buy(who, where, tx);
    await expect(buy(who, where, tx)).rejects.toMatchObject({ code: "already_granted" });
    expect(await captured(who)).toBe(1);
  });

  it("refuses the same payment for another plot or another player", async () => {
    const [who, other, first, second, tx] = [await player(), await player(), await forSale(), await forSale(), randomUUID()];
    await buy(who, first, tx);
    await expect(buy(who, second, tx)).rejects.toMatchObject({ code: "payment_used" });
    await expect(buy(other, first, tx)).rejects.toMatchObject({ code: "payment_used" });
    expect(await owner(second)).toBeNull();
    expect(await captured(other)).toBe(0);
  });

  it("does not use up the payment when the plot was taken first", async () => {
    const [who, rival, where, tx] = [await player(), await player(), await forSale(), randomUUID()];
    await buy(rival, where, randomUUID());
    await expect(buy(who, where, tx)).rejects.toThrow(/already owned/);
    expect(await redemption(tx)).toBeUndefined();
  });

  it("does not use up the payment when a later write fails", async () => {
    const [who, where, tx] = [await player(), await forSale(), randomUUID()];
    await pool.query(`CREATE FUNCTION refuse_count() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'write refused'; END $$;
      CREATE TRIGGER refuse_count BEFORE UPDATE ON players FOR EACH ROW WHEN (NEW.territories_captured > OLD.territories_captured) EXECUTE FUNCTION refuse_count()`);
    try {
      await expect(buy(who, where, tx)).rejects.toThrow();
    } finally {
      await pool.query("DROP TRIGGER refuse_count ON players; DROP FUNCTION refuse_count()");
    }
    expect([await redemption(tx), await owner(where)]).toEqual([undefined, null]);
    await buy(who, where, tx);
    expect(await owner(where)).toBe(who);
  });

  it("finishes a purchase left half done by a stopped server", async () => {
    const [who, where, tx] = [await player(), await forSale(), randomUUID()];
    await db.insert(s.redeemedPayments).values({ txId: tx, purpose: "plot_purchase", refId: where, playerId: who, redeemedAt: Date.now() });
    await buy(who, where, tx);
    expect(await owner(where)).toBe(who);
  });

  it("grants once when the same payment arrives together", async () => {
    const [who, where, tx] = [await player(), await forSale(), randomUUID()];
    const results = await Promise.allSettled([buy(who, where, tx), buy(who, where, tx), buy(who, where, tx)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await captured(who)).toBe(1);
  });
});
