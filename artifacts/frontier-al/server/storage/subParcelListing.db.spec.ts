/**
 * Subplot listings move ASCEND and ownership between players, so price, identity
 * and single execution are decided on the server.
 *
 * Real Postgres only, in a database this file creates and drops. Run with
 * `pnpm run test:db:local`.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import express from "express";
import { Pool, Client } from "pg";
import { evaluateOwnership } from "../routeOwnership";

const BASE = process.env.DATABASE_URL;
const MICRO = 1_000_000;

describe.skipIf(!BASE)("subplot listings (DbStorage / Postgres)", () => {
  const name = `listing_${randomUUID().slice(0, 8)}`;
  let storage: any;
  let db: any;
  let s: any;
  let pool: Pool;
  let server: any;
  let base = "";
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

    const { registerSubParcelListingRoutes } = await import("../subParcelListingRoutes");
    const app = express();
    app.use(express.json());
    registerSubParcelListingRoutes(app, {
      storage,
      broadcast: () => {},
      markDirty: () => {},
      // The session is the header; the ownership decision is the game's own.
      authorize: async (req: express.Request, res: express.Response, claimed: string) => {
        const session = req.header("x-session-player");
        const auth = session ? ({ playerId: session } as any) : null;
        const verdict = evaluateOwnership({ authRequired: true, auth, ownerId: claimed });
        if (!verdict.ok) { res.status(verdict.status).json({ error: verdict.error }); return null; }
        return session!;
      },
    } as any);
    server = app.listen(0);
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/sub-parcels/listings`;
  }, 60_000);

  afterAll(async () => {
    server?.close();
    process.env.DATABASE_URL = BASE;
    await pool?.end();
    const admin = new Client({ connectionString: BASE });
    await admin.connect();
    await admin.query(`DROP DATABASE ${name} WITH (FORCE)`);
    await admin.end();
  });

  async function player(ascend = 0) {
    const id = randomUUID();
    await db.insert(s.players).values({ id, address: id, name: "P", ascendBalanceMicro: ascend * MICRO });
    return id;
  }
  async function subplot(ownerId: string) {
    const id = randomUUID();
    plot += 1;
    await db.insert(s.subParcels).values({ id, parentPlotId: plot, subIndex: 0, ownerId, ownerType: "player", createdAt: Date.now() });
    return id;
  }
  /** A row written past the validation, as one already in a database could be. */
  async function storedListing(sellerId: string, subParcelId: string, price: number) {
    const id = randomUUID();
    await db.insert(s.subParcelListings).values({ id, subParcelId, parentPlotId: plot, subIndex: 0, sellerId, sellerName: "P", askPriceAscend: price, status: "open", createdAt: Date.now() });
    return id;
  }
  const micro = async (id: string) => Number((await pool.query("SELECT frntr_balance_micro AS m FROM players WHERE id=$1", [id])).rows[0].m);
  const owner = async (id: string) => (await pool.query("SELECT owner_id FROM sub_parcels WHERE id=$1", [id])).rows[0].owner_id;
  const status = async (id: string) => (await pool.query("SELECT status FROM sub_parcel_listings WHERE id=$1", [id])).rows[0].status;
  const rows = async (sub: string) => Number((await pool.query("SELECT count(*) n FROM sub_parcel_listings WHERE sub_parcel_id=$1", [sub])).rows[0].n);
  const call = async (method: string, path: string, session: string | null, body: unknown) => {
    const r = await fetch(base + path, { method, headers: { "content-type": "application/json", ...(session ? { "x-session-player": session } : {}) }, body: JSON.stringify(body) });
    return { status: r.status, body: await r.json() };
  };

  describe("price", () => {
    it.each([0, -1, -500, 100_001, 1.5, 0.5, NaN, Infinity, -Infinity, "500", null, true, [5]])(
      "cannot be listed at %s", async (price) => {
        const seller = await player();
        const sp = await subplot(seller);
        const r = await storage.createSubParcelListing(seller, sp, price);
        expect(r.error).toBeTruthy();
        expect(await rows(sp)).toBe(0);
      });

    it.each(["500", -500, 0, 100_001, true, [5]])("the request is refused for %s", async (price) => {
      const seller = await player();
      const sp = await subplot(seller);
      const r = await call("POST", "", seller, { sellerId: seller, subParcelId: sp, askPriceAscend: price });
      expect(r.status).toBe(400);
      expect(await rows(sp)).toBe(0);
    });

    it.each([1, 100_000])("sells at the limit %i and conserves the total", async (price) => {
      const seller = await player(7);
      const buyer = await player(100_000);
      const sp = await subplot(seller);
      const { listing, error } = await storage.createSubParcelListing(seller, sp, price);
      expect(error).toBeUndefined();
      expect((await storage.buySubParcelListing(buyer, listing.id)).error).toBeUndefined();
      expect(await micro(seller)).toBe((7 + price) * MICRO);
      expect(await micro(buyer)).toBe((100_000 - price) * MICRO);
      expect(await owner(sp)).toBe(buyer);
    });

    it.each([0, -500, 100_001, 1.5, NaN, Infinity])("a stored listing at %s cannot be bought and is left as it is", async (price) => {
      const seller = await player(1000);
      const buyer = await player(200_000);
      const sp = await subplot(seller);
      const id = await storedListing(seller, sp, price);
      expect((await storage.buySubParcelListing(buyer, id)).error).toBeTruthy();
      expect([await micro(seller), await micro(buyer), await owner(sp), await status(id)])
        .toEqual([1000 * MICRO, 200_000 * MICRO, seller, "open"]);
      expect((await storage.getOpenSubParcelListings()).map((l: any) => l.id)).not.toContain(id);
      // It does not stop the owner from listing properly.
      expect((await storage.createSubParcelListing(seller, sp, 10)).error).toBeUndefined();
    });
  });

  describe("purchase", () => {
    it("refuses a buyer who cannot pay and changes nothing", async () => {
      const seller = await player();
      const buyer = await player(9);
      const sp = await subplot(seller);
      const { listing } = await storage.createSubParcelListing(seller, sp, 10);
      expect((await storage.buySubParcelListing(buyer, listing.id)).error).toMatch(/Insufficient/);
      expect([await micro(seller), await micro(buyer), await owner(sp), await status(listing.id)])
        .toEqual([0, 9 * MICRO, seller, "open"]);
    });

    it("happens once when two buyers and a repeat arrive together", async () => {
      const seller = await player();
      const a = await player(100);
      const b = await player(100);
      const sp = await subplot(seller);
      const { listing } = await storage.createSubParcelListing(seller, sp, 40);
      const results = await Promise.all([a, b, a].map((who) => storage.buySubParcelListing(who, listing.id)));
      expect(results.filter((r) => !r.error)).toHaveLength(1);
      expect(await micro(seller)).toBe(40 * MICRO);
      expect((await micro(a)) + (await micro(b))).toBe(160 * MICRO);
    });

    it("rolls everything back when a write fails part way", async () => {
      const seller = await player();
      const buyer = await player(100);
      const sp = await subplot(seller);
      const { listing } = await storage.createSubParcelListing(seller, sp, 40);
      await pool.query(`CREATE FUNCTION refuse_sale() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'write refused'; END $$;
        CREATE TRIGGER refuse_sale BEFORE UPDATE ON sub_parcel_listings FOR EACH ROW WHEN (NEW.status = 'sold') EXECUTE FUNCTION refuse_sale()`);
      try {
        await expect(storage.buySubParcelListing(buyer, listing.id)).rejects.toThrow();
      } finally {
        await pool.query("DROP TRIGGER refuse_sale ON sub_parcel_listings; DROP FUNCTION refuse_sale()");
      }
      expect([await micro(seller), await micro(buyer), await owner(sp), await status(listing.id)])
        .toEqual([0, 100 * MICRO, seller, "open"]);
    });

    it("does not sell a subplot the seller loses while the sale waits", async () => {
      const seller = await player();
      const buyer = await player(100);
      const raider = await player();
      const sp = await subplot(seller);
      const { listing } = await storage.createSubParcelListing(seller, sp, 40);
      const other = await pool.connect();
      try {
        await other.query("BEGIN");
        await other.query("UPDATE sub_parcels SET owner_id=$1 WHERE id=$2", [raider, sp]);
        const sale = storage.buySubParcelListing(buyer, listing.id);
        await new Promise((resolve) => setTimeout(resolve, 250));
        await other.query("COMMIT");
        expect((await sale).error).toBeTruthy();
      } finally {
        other.release();
      }
      expect([await micro(seller), await micro(buyer), await owner(sp)]).toEqual([0, 100 * MICRO, raider]);
    });
  });

  describe("cancel and relist", () => {
    it("can be listed again after a cancel, and by the buyer after a sale", async () => {
      const seller = await player();
      const buyer = await player(100);
      const sp = await subplot(seller);
      const first = await storage.createSubParcelListing(seller, sp, 10);
      expect((await storage.createSubParcelListing(seller, sp, 11)).error).toMatch(/already listed/);
      expect((await storage.cancelSubParcelListing(seller, first.listing.id)).error).toBeUndefined();
      const second = await storage.createSubParcelListing(seller, sp, 20);
      expect(second.error).toBeUndefined();
      expect((await storage.buySubParcelListing(buyer, second.listing.id)).error).toBeUndefined();
      expect((await storage.createSubParcelListing(buyer, sp, 30)).error).toBeUndefined();
      expect([await status(first.listing.id), await status(second.listing.id)]).toEqual(["cancelled", "sold"]);
    });

    it("opens one listing when two requests arrive together", async () => {
      const seller = await player();
      const sp = await subplot(seller);
      const results = await Promise.all([10, 20].map((p) => storage.createSubParcelListing(seller, sp, p)));
      expect(results.filter((r) => !r.error)).toHaveLength(1);
      expect(await rows(sp)).toBe(1);
    });

    it("does not overwrite a sale that completes while the cancel waits", async () => {
      const seller = await player();
      const sp = await subplot(seller);
      const { listing } = await storage.createSubParcelListing(seller, sp, 10);
      const other = await pool.connect();
      try {
        await other.query("BEGIN");
        await other.query("UPDATE sub_parcel_listings SET status='sold' WHERE id=$1", [listing.id]);
        const cancel = storage.cancelSubParcelListing(seller, listing.id);
        await new Promise((resolve) => setTimeout(resolve, 250));
        await other.query("COMMIT");
        expect((await cancel).error).toBeTruthy();
      } finally {
        other.release();
      }
      expect(await status(listing.id)).toBe("sold");
    });
  });

  describe("after ownership changes", () => {
    it("a former seller who gets the subplot back must list it again", async () => {
      const seller = await player(100);
      const buyer = await player(100);
      const sp = await subplot(seller);
      const old = await storage.createSubParcelListing(seller, sp, 10);
      // Lost and regained, as a strike and a counter-strike would do it.
      await pool.query("UPDATE sub_parcels SET owner_id=$1, acquired_at=$2 WHERE id=$3", [buyer, Date.now() + 1, sp]);
      await pool.query("UPDATE sub_parcels SET owner_id=$1, acquired_at=$2 WHERE id=$3", [seller, Date.now() + 2, sp]);
      await new Promise((resolve) => setTimeout(resolve, 5));
      expect((await storage.getOpenSubParcelListings()).map((l: any) => l.id)).not.toContain(old.listing.id);
      expect((await storage.buySubParcelListing(buyer, old.listing.id)).error).toBeTruthy();
      expect([await owner(sp), await micro(buyer), await status(old.listing.id)]).toEqual([seller, 100 * MICRO, "open"]);
      const fresh = await storage.createSubParcelListing(seller, sp, 20);
      expect(fresh.error).toBeUndefined();
      expect((await storage.getOpenSubParcelListings()).map((l: any) => l.id)).toContain(fresh.listing.id);
      expect((await storage.buySubParcelListing(buyer, fresh.listing.id)).error).toBeUndefined();
    });
  });

  // The timestamps come from a clock that can step back, so a change of owner also closes what was open.
  describe("an ownership change closes open listings", () => {
    /** An open listing by someone who no longer holds the subplot, stamped as if the clock had since stepped back. */
    async function leftOver(sp: string) {
      const former = await player();
      const id = await storedListing(former, sp, 5);
      await pool.query("UPDATE sub_parcel_listings SET created_at=$1 WHERE id=$2", [Date.now() + 3_600_000, id]);
      return id;
    }

    it("on a sale", async () => {
      const seller = await player();
      const buyer = await player(100);
      const sp = await subplot(seller);
      const old = await leftOver(sp);
      const { listing } = await storage.createSubParcelListing(seller, sp, 10);
      expect((await storage.buySubParcelListing(buyer, listing.id)).error).toBeUndefined();
      expect([await status(old), await status(listing.id)]).toEqual(["cancelled", "sold"]);
    });

    it("on a strike that captures the subplot", async () => {
      const seller = await player();
      const sp = await subplot(seller);
      const { listing } = await storage.createSubParcelListing(seller, sp, 10);
      const raider = await player();
      await pool.query("UPDATE players SET iron=100000, fuel=100000, crystal=100000, commanders=$1 WHERE id=$2",
        [JSON.stringify([{ id: "c1", tier: "phantom", name: "O", attackBonus: 100000, defenseBonus: 0, lockedUntil: 0 }]), raider]);
      const r = await storage.attackSubParcel(sp, raider, { attackerParcelId: "x", commanderId: "c1", troops: 10, iron: 100, fuel: 100, crystal: 10 });
      expect([r.error, r.outcome]).toEqual([undefined, "attacker_wins"]);
      expect(await status(listing.id)).toBe("cancelled");
    });
  });

  describe("who is acting", () => {
    it("a signed-in player cannot list, cancel or buy as someone else by adding their own id", async () => {
      const attacker = await player(100);
      const victim = await player(1000);
      const sp = await subplot(victim);
      expect((await call("POST", "", attacker, { playerId: attacker, sellerId: victim, subParcelId: sp, askPriceAscend: 1 })).status).toBe(403);
      expect(await rows(sp)).toBe(0);

      const mine = await storage.createSubParcelListing(victim, sp, 10);
      expect((await call("DELETE", `/${mine.listing.id}`, attacker, { playerId: attacker, sellerId: victim })).status).toBe(403);
      expect(await status(mine.listing.id)).toBe("open");

      const theirs = await storage.createSubParcelListing(attacker, await subplot(attacker), 500);
      expect((await call("POST", `/${theirs.listing.id}/buy`, attacker, { playerId: attacker, buyerId: victim })).status).toBe(403);
      expect([await micro(victim), await micro(attacker)]).toEqual([1000 * MICRO, 100 * MICRO]);
    });

    it("the signed-in seller and buyer still work", async () => {
      const seller = await player();
      const buyer = await player(100);
      const sp = await subplot(seller);
      const listed = await call("POST", "", seller, { sellerId: seller, subParcelId: sp, askPriceAscend: 10 });
      expect(listed.status).toBe(200);
      expect((await call("POST", `/${listed.body.listing.id}/buy`, buyer, { buyerId: buyer })).status).toBe(200);
      expect(await owner(sp)).toBe(buyer);
    });
  });
});
