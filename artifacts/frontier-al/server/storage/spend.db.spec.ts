/**
 * Spending must be decided on a locked balance. Each case has a second
 * connection hold the player's row and change the balance, starts the action,
 * then commits. An action that read without a lock restores or overdraws it.
 *
 * Real Postgres only, in a database this file creates and drops. Run with
 * `pnpm run test:db:local`.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { Pool, Client } from "pg";
import { DEFENSE_IMPROVEMENT_INFO, FACILITY_INFO, UPGRADE_COSTS, TERRAFORM_COSTS,
  SATELLITE_DEPLOY_COST_ASCEND, DRONE_MINT_COST_ASCEND, COMMANDER_INFO } from "@shared/schema";

const BASE = process.env.DATABASE_URL;
const MICRO = 1_000_000;

describe.skipIf(!BASE)("spending on a locked balance (DbStorage / Postgres)", () => {
  const name = `spend_${randomUUID().slice(0, 8)}`;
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
    // An already initialised world, so nothing seeds 21,000 plots.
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

  async function player(values: Record<string, unknown> = {}) {
    const id = randomUUID();
    await db.insert(s.players).values({ id, address: id, name: "P", ...values });
    return id;
  }
  async function parcel(ownerId: string | null, values: Record<string, unknown> = {}) {
    const id = randomUUID();
    plot += 1;
    await db.insert(s.parcels).values({
      id, plotId: plot, lat: 0, lng: plot, biome: "plains", richness: 80, ownerId,
      ownerType: ownerId ? "player" : null, lastAscendClaimTs: Date.now(), ...values,
    });
    return { id, plotId: plot };
  }
  const balance = async (id: string) =>
    (await pool.query(
      "SELECT iron, fuel, crystal, frontier AS ascend, frntr_balance_micro AS micro, territories_captured AS plots FROM players WHERE id = $1",
      [id],
    )).rows[0];

  /** Run `action` while another transaction holds the player and changes `set`. */
  async function during<T>(playerId: string, set: string, action: () => Promise<T>) {
    const other = await pool.connect();
    try {
      await other.query("BEGIN");
      await other.query(`UPDATE players SET ${set} WHERE id = $1`, [playerId]);
      const outcome = action().then((value) => ({ value }), (error: Error) => ({ error }));
      await new Promise((resolve) => setTimeout(resolve, 250));
      await other.query("COMMIT");
      return (await outcome) as { value?: any; error?: Error };
    } finally {
      other.release();
    }
  }
  const refused = (r: { value?: any; error?: Error }) => Boolean(r.error || r.value?.error || r.value?.success === false);
  const EMPTY = "iron = 0, fuel = 0, crystal = 0, frontier = 0, frntr_balance_micro = 0";

  it("upgradeBase", async () => {
    const id = await player({ ...UPGRADE_COSTS.defense && { iron: UPGRADE_COSTS.defense.iron, fuel: UPGRADE_COSTS.defense.fuel } });
    const p = await parcel(id);
    const r = await during(id, EMPTY, () => storage.upgradeBase({ playerId: id, parcelId: p.id, upgradeType: "defense" }));
    expect(refused(r)).toBe(true);
    expect(await balance(id)).toMatchObject({ iron: 0, fuel: 0 });
  });

  it("buildImprovement paid with iron and fuel", async () => {
    const { cost } = DEFENSE_IMPROVEMENT_INFO.turret;
    const id = await player({ iron: cost.iron, fuel: cost.fuel });
    const p = await parcel(id);
    const r = await during(id, EMPTY, () => storage.buildImprovement({ playerId: id, parcelId: p.id, improvementType: "turret" }));
    expect(refused(r)).toBe(true);
    expect(await balance(id)).toMatchObject({ iron: 0, fuel: 0 });
  });

  it("buildImprovement paid with ASCEND", async () => {
    const id = await player({ ascendBalanceMicro: FACILITY_INFO.electricity.costAscend[0] * MICRO });
    const p = await parcel(id);
    const r = await during(id, EMPTY, () => storage.buildImprovement({ playerId: id, parcelId: p.id, improvementType: "electricity" }));
    expect(refused(r)).toBe(true);
    expect(Number((await balance(id)).micro)).toBe(0);
  });

  it("terraformParcel", async () => {
    const id = await player({ ascendBalanceMicro: TERRAFORM_COSTS.boost_resources * MICRO });
    const p = await parcel(id);
    const r = await during(id, EMPTY, () => storage.terraformParcel(p.plotId, id, { type: "boost_resources" }));
    expect(refused(r)).toBe(true);
    expect(Number((await balance(id)).micro)).toBe(0);
  });

  it("spendAscend", async () => {
    const id = await player({ ascendBalanceMicro: 10 * MICRO });
    const r = await during(id, EMPTY, () => storage.spendAscend(id, 10));
    expect(refused(r)).toBe(true);
    expect(Number((await balance(id)).micro)).toBe(0);
  });

  it("mintAvatar", async () => {
    const tier = Object.keys(COMMANDER_INFO)[0] as keyof typeof COMMANDER_INFO;
    const id = await player({ ascendBalanceMicro: COMMANDER_INFO[tier].mintCostAscend * MICRO });
    const r = await during(id, EMPTY, () => storage.mintAvatar({ playerId: id, tier }));
    expect(refused(r)).toBe(true);
    expect(Number((await balance(id)).micro)).toBe(0);
  });

  it("deployDrone", async () => {
    const id = await player({ ascendBalanceMicro: DRONE_MINT_COST_ASCEND * MICRO });
    const enemy = await parcel(await player());
    const r = await during(id, EMPTY, () => storage.deployDrone({ playerId: id, targetParcelId: enemy.id }));
    expect(refused(r)).toBe(true);
    expect(Number((await balance(id)).micro)).toBe(0);
  });

  it("deploySatellite", async () => {
    const id = await player({ ascendBalanceMicro: SATELLITE_DEPLOY_COST_ASCEND * MICRO });
    const r = await during(id, EMPTY, () => storage.deploySatellite({ playerId: id }));
    expect(refused(r)).toBe(true);
    expect(Number((await balance(id)).micro)).toBe(0);
  });

  it("collectAll keeps what arrived meanwhile", async () => {
    const id = await player({ iron: 5 });
    await parcel(id, { ironStored: 100 });
    await during(id, "iron = iron + 40", () => storage.collectAll(id));
    expect((await balance(id)).iron).toBe(145);
  });

  it("collectAll twice at once pays once", async () => {
    const id = await player();
    await parcel(id, { ironStored: 100 });
    await during(id, "iron = iron", () => Promise.all([storage.collectAll(id), storage.collectAll(id)]));
    expect((await balance(id)).iron).toBe(100);
  });

  it("claimAscend keeps what arrived meanwhile", async () => {
    const id = await player();
    await parcel(id, { ascendAccumulated: 7 });
    await during(id, `frntr_balance_micro = frntr_balance_micro + ${3 * MICRO}`, () => storage.claimAscend(id));
    expect(Math.round(Number((await balance(id)).micro) / MICRO)).toBe(10);
  });

  it("purchaseLand counts both of two purchases", async () => {
    const id = await player();
    const a = await parcel(null, { purchasePriceAlgo: 1 });
    const b = await parcel(null, { purchasePriceAlgo: 1 });
    await during(id, "iron = iron", () => Promise.all([
      storage.purchaseLand({ playerId: id, parcelId: a.id }),
      storage.purchaseLand({ playerId: id, parcelId: b.id }),
    ]));
    expect((await balance(id)).plots).toBe(2);
  });

  async function subParcel(parentPlotId: number, ownerId: string | null, price = 10) {
    const id = randomUUID();
    await db.insert(s.subParcels).values({
      id, parentPlotId, subIndex: 0, ownerId, ownerType: ownerId ? "player" : null,
      purchasePriceAscend: price, createdAt: Date.now(),
    });
    return id;
  }

  it("purchaseSubParcel", async () => {
    const id = await player({ ascendBalanceMicro: 10 * MICRO });
    const sp = await subParcel((await parcel(await player())).plotId, null);
    const r = await during(id, EMPTY, () => storage.purchaseSubParcel(sp, id));
    expect(refused(r)).toBe(true);
    expect(Number((await balance(id)).micro)).toBe(0);
  });

  it("purchaseSubParcel sells one tile to one of two buyers", async () => {
    const [a, b] = [await player({ ascendBalanceMicro: 10 * MICRO }), await player({ ascendBalanceMicro: 10 * MICRO })];
    const sp = await subParcel((await parcel(await player())).plotId, null);
    const results = await Promise.all([storage.purchaseSubParcel(sp, a), storage.purchaseSubParcel(sp, b)]);
    expect(results.filter((r: any) => !r.error)).toHaveLength(1);
    const spent = [a, b].map(async (id) => 10 - Number((await balance(id)).micro) / MICRO);
    expect((await Promise.all(spent)).sort()).toEqual([0, 10]);
  });

  it("buildSubParcelImprovement", async () => {
    const id = await player({ iron: 40, fuel: 20 });
    const sp = await subParcel((await parcel(id)).plotId, id);
    const r = await during(id, EMPTY, () => storage.buildSubParcelImprovement(sp, id, "turret"));
    expect(refused(r)).toBe(true);
    expect(await balance(id)).toMatchObject({ iron: 0, fuel: 0 });
  });

  it("attackSubParcel", async () => {
    const id = await player({ iron: 30, fuel: 20 });
    const defender = await player();
    const home = await parcel(id);
    const sp = await subParcel((await parcel(defender)).plotId, defender);
    const r = await during(id, EMPTY, () =>
      storage.attackSubParcel(sp, id, { attackerParcelId: home.id, troops: 10, iron: 30, fuel: 20, crystal: 0 }));
    expect(refused(r)).toBe(true);
    expect(await balance(id)).toMatchObject({ iron: 0, fuel: 0 });
  });

  it("fillTradeOrder does not overdraw the filler", async () => {
    const offerer = await player({ iron: 10 });
    const filler = await player({ fuel: 10 });
    const orderId = randomUUID();
    await db.insert(s.tradeOrders).values({
      id: orderId, offererId: offerer, offererName: "P", giveResource: "iron", giveAmount: 10,
      wantResource: "fuel", wantAmount: 10, createdAt: Date.now(),
    });
    const r = await during(filler, "fuel = 0", () => storage.fillTradeOrder(orderId, filler));
    expect(refused(r)).toBe(true);
    expect((await balance(filler)).fuel).toBe(0);
  });

  it("buySubParcelListing does not overdraw the buyer", async () => {
    const seller = await player();
    const buyer = await player({ ascendBalanceMicro: 10 * MICRO });
    const plotId = (await parcel(seller)).plotId;
    const sp = await subParcel(plotId, seller);
    const listingId = randomUUID();
    await db.insert(s.subParcelListings).values({
      id: listingId, subParcelId: sp, parentPlotId: plotId, subIndex: 0, sellerId: seller,
      sellerName: "P", askPriceAscend: 10, createdAt: Date.now(),
    });
    const r = await during(buyer, EMPTY, () => storage.buySubParcelListing(buyer, listingId));
    expect(refused(r)).toBe(true);
    expect(Number((await balance(buyer)).micro)).toBe(0);
  });

  it("battle pillage keeps what the attacker spent meanwhile", async () => {
    const attacker = await player({ iron: 100 });
    const defender = await player();
    const target = await parcel(defender, { ironStored: 100 });
    const battleId = randomUUID();
    await db.insert(s.battles).values({
      id: battleId, attackerId: attacker, defenderId: defender, targetParcelId: target.id,
      attackerPower: 100000, defenderPower: 1, troopsCommitted: 1,
      resourcesBurned: { iron: 0, fuel: 0 }, startTs: Date.now() - 2000, resolveTs: Date.now() - 1000,
    });
    await during(attacker, "iron = iron - 60", () => storage.resolveBattles());
    const stored = (await pool.query("SELECT iron_stored FROM parcels WHERE id = $1", [target.id])).rows[0].iron_stored;
    expect((await balance(attacker)).iron).toBe(40 + (100 - stored));
  });
});
