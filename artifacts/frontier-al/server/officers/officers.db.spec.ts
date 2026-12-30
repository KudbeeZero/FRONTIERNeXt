/**
 * Officer careers on real Postgres, in a database this file creates and drops: confirmations, concurrency, time, ownership and
 * battles. Time is passed in, so hours of service take no waiting. Run with `pnpm run test:db:local`.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { Client, Pool } from "pg";
import { COMMANDER_LOCK_MS } from "@shared/schema";
import { capacityOf, ratesPerMinute, terrainOf } from "@shared/territory";
import { leadEffect, ratingsOf } from "@shared/officers";
import { WEAPON_BY_ID } from "@shared/weapons";

const BASE = process.env.DATABASE_URL, HOUR = 3_600_000;

describe.skipIf(!BASE)("officer careers (Postgres)", () => {
  const name = `officers_${randomUUID().slice(0, 8)}`;
  let db: any, s: any, pool: Pool, storage: any, S: typeof import("./service"), store: any, T: typeof import("../territory/service");
  let plot = 0, now = Date.now();
  const saved = { APP_ENV: process.env.APP_ENV, OFFICER_EVOLUTION: process.env.OFFICER_EVOLUTION, OFFICER_EFFECTS: process.env.OFFICER_EFFECTS };
  const url = (database: string) => { const u = new URL(BASE!); u.pathname = `/${database}`; return u.toString(); };

  beforeAll(async () => {
    const admin = new Client({ connectionString: BASE });
    await admin.connect();
    await admin.query(`CREATE DATABASE ${admin.escapeIdentifier(name)}`);
    await admin.end();
    const { migrate } = await import("../../script/local/database");
    await migrate(url(name));
    process.env.DATABASE_URL = url(name);
    Object.assign(process.env, { APP_ENV: "local", OFFICER_EVOLUTION: "true" });
    delete process.env.OFFICER_EFFECTS;
    pool = new Pool({ connectionString: url(name) });
    await pool.query("INSERT INTO game_meta (id, initialized, current_turn, last_update_ts) VALUES (1, true, 1, 0)");
    const { DbStorage } = await import("../storage/db");
    ({ db } = await import("../db"));
    s = await import("../db-schema");
    S = await import("./service");
    T = await import("../territory/service");
    const { DbTerritoryStore } = await import("../territory/dbStore");
    store = new DbTerritoryStore(db);
    storage = new DbStorage();
    await storage.initialize();
  }, 90_000);
  afterAll(async () => {
    for (const [k, v] of Object.entries(saved)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
    process.env.DATABASE_URL = BASE;
    await pool?.end();
    const admin = new Client({ connectionString: BASE });
    await admin.connect();
    await admin.query(`DROP DATABASE ${admin.escapeIdentifier(name)} WITH (FORCE)`);
    await admin.end();
  });
  beforeEach(() => { now = Date.now(); delete process.env.OFFICER_EFFECTS; process.env.OFFICER_EVOLUTION = "true"; });

  const svc = () => new S.OfficerService(db, () => now);
  const avatar = (tier: "sentinel" | "phantom" | "reaper" = "sentinel") => ({ id: randomUUID(), tier, name: `Vale ${tier}`, attackBonus: 12, defenseBonus: 4, specialAbility: "None", mintedAt: 1_797_000_000_000, totalKills: 0 });
  const FULL = { headquarters: 2, mine: 2, power_plant: 2, farm: 1, warehouse: 1, research_facility: 1 };
  async function newPlayer(officers = [avatar()], extra: object = {}) {
    const id = randomUUID();
    await db.insert(s.players).values({ id, address: id, name: `P-${id.slice(0, 4)}`, iron: 5000, fuel: 5000, crystal: 500, commanders: officers, ...extra });
    await db.insert(s.territoryPlayers).values({ playerId: id, food: 1000, research: 500 });
    return id;
  }
  async function newPlot(ownerId: string, buildings: object = FULL) {
    const id = randomUUID();
    plot += 1;
    await db.insert(s.parcels).values({ id, plotId: plot, lat: 0, lng: plot, biome: "mountain", richness: 80, ownerId, ownerType: "player", lastAscendClaimTs: now });
    await db.insert(s.territoryBases).values({ parcelId: id, ownerId, buildings, construction: null, stock: {}, accruedAt: now });
    return id;
  }
  const newSub = async (ownerId: string, parcelId: string) => {
    const id = randomUUID(), [{ plot_id }] = (await pool.query("SELECT plot_id FROM parcels WHERE id=$1", [parcelId])).rows;
    await db.insert(s.subParcels).values({ id, parentPlotId: plot_id, subIndex: 0, ownerId, ownerType: "player", createdAt: now });
    return id;
  };
  /** A career as it would stand after real service; only set-up, never the thing under test. */
  const career = async (playerId: string, officerId: string, values: object) => { await db.insert(s.officerRecords).values({ officerId, playerId, ...values }).onConflictDoUpdate({ target: s.officerRecords.officerId, set: values }); };
  const one = async (playerId: string, officerId: string) => (await S.getRoster(db, playerId, now)).officers.find((o) => o.id === officerId)!;
  const base = async (id: string) => (await pool.query("SELECT * FROM territory_bases WHERE parcel_id=$1", [id])).rows[0];
  const terrain = terrainOf("mountain", 80);
  async function set(rank = 2, allocation: object = { production: 20, command: 10 }, tier: "sentinel" | "phantom" | "reaper" = "sentinel") {
    const o = avatar(tier), playerId = await newPlayer([o]), parcelId = await newPlot(playerId);
    await career(playerId, o.id, { rank, allocation, service: { mine: 60 * 100 } });
    return { o, playerId, officerId: o.id, parcelId, a: { playerId, officerId: o.id } };
  }

  it("spends points once however often the player confirms", async () => {
    const o = avatar(), playerId = await newPlayer([o]), a = { playerId, officerId: o.id }, v = (await one(playerId, o.id)).version;
    const tries = await Promise.allSettled([1, 2, 3, 4].map(() => svc().develop({ ...a, version: v, allocation: { production: 15 } })));
    expect(tries.filter((t) => t.status === "fulfilled")).toHaveLength(1);
    const after = await one(playerId, o.id);
    expect(after).toMatchObject({ points: { earned: 15, spent: 15 }, ratings: { production: 55 } });
    await expect(svc().develop({ ...a, version: after.version, allocation: { production: 16 } })).rejects.toThrow(/16 points and 15/);
    expect((await S.getLog(db, playerId, o.id))).toHaveLength(1);
  });

  it("lets nobody touch another player's officer, land, subplot or weapon", async () => {
    const mine = await set(), other = await set(), sub = await newSub(other.playerId, other.parcelId);
    await expect(svc().develop({ playerId: mine.playerId, officerId: other.officerId, version: 0, allocation: { production: 1 } })).rejects.toThrow(/no such officer/);
    await expect(svc().assign({ ...mine.a, duty: "mine", parcelId: other.parcelId })).rejects.toThrow(/do not own this territory/);
    await expect(svc().assign({ ...mine.a, duty: "garrison", parcelId: other.parcelId, subParcelId: sub })).rejects.toThrow(/do not own this subplot/);
    await expect(svc().equip({ ...mine.a, weaponId: randomUUID() })).rejects.toThrow(/do not own this weapon/);
    const seen = JSON.stringify(await S.getRoster(db, mine.playerId, now));
    expect(seen).not.toContain(other.officerId);
    expect(seen).not.toContain(other.parcelId);
    expect(await S.getLog(db, mine.playerId, other.officerId)).toEqual([]);
  });

  it("starts a benefit at the confirmed moment, ends it at the next, and pays each stretch at its own rate", async () => {
    const { a, playerId, parcelId } = await set(), start = now;
    now += 10 * 60_000;
    await svc().assign({ ...a, duty: "mine", parcelId });
    const plain = ratesPerMinute(FULL, terrain).iron;
    expect((await base(parcelId)).stock.iron).toBeCloseTo(plain * 10, 6); // the ten minutes before: nothing extra
    const bp = (await one(playerId, a.officerId)).posts[0].effect.total;
    expect(bp).toBeGreaterThan(0);
    now += 5 * 60_000;
    await svc().relieve(a);
    expect((await base(parcelId)).stock.iron).toBeCloseTo(plain * 10 + plain * 5 * (1 + bp / 10_000), 6);
    now += 5 * 60_000;
    const seen = (await T.getOverview(store, playerId, now, false)).territories[0];
    expect(seen.base.stock.iron).toBeCloseTo(plain * 15 + plain * 5 * (1 + bp / 10_000), 6);
    expect((await one(playerId, a.officerId)).service.mine).toBeCloseTo(60 * 100 + 5, 6);
    expect(now - start).toBe(20 * 60_000);
  });

  it("gives nothing for changing posts quickly just before collecting", async () => {
    const { a, playerId, parcelId } = await set();
    const o2 = await set();
    now += 10 * 60_000;
    for (let i = 0; i < 5; i++) { await svc().assign({ ...a, duty: "mine", parcelId }); await svc().relieve(a); }
    await svc().assign({ ...a, duty: "mine", parcelId });
    const rich = await T.collect(store, playerId, parcelId, now, () => 0.999), poor = await T.collect(store, o2.playerId, o2.parcelId, now, () => 0.999);
    expect(rich.moved).toEqual(poor.moved);
  });

  it("answers a repeated or simultaneous assignment with one post, one start and one benefit", async () => {
    const { a, playerId, parcelId } = await set();
    await Promise.all([1, 2, 3, 4].map(() => svc().assign({ ...a, duty: "mine", parcelId })));
    const first = await one(playerId, a.officerId), crew = (await base(parcelId)).crew;
    now += HOUR;
    await svc().assign({ ...a, duty: "mine", parcelId });
    const again = await one(playerId, a.officerId);
    expect(again.posts).toHaveLength(1);
    expect(again.posts[0].since).toBe(first.posts[0].since);
    expect((await base(parcelId)).crew).toEqual(crew);
    expect((await S.getLog(db, playerId, a.officerId))).toHaveLength(1);
  });

  it("gives a contested post to exactly one of two officers, and only replaces when asked", async () => {
    const o1 = avatar(), o2 = avatar(), playerId = await newPlayer([o1, o2]), parcelId = await newPlot(playerId), at = (officerId: string, replace = false) => svc().assign({ playerId, officerId, duty: "mine", parcelId, replace });
    const r = await Promise.allSettled([at(o1.id), at(o2.id)]);
    expect(r.map((x) => x.status).sort()).toEqual(["fulfilled", "rejected"]);
    const holder = (await one(playerId, o1.id)).posts.length ? o1 : o2, other = holder === o1 ? o2 : o1;
    now += HOUR;
    await at(other.id, true);
    expect((await one(playerId, holder.id))).toMatchObject({ posts: [], service: { mine: 60 } });
    expect((await one(playerId, other.id)).posts).toHaveLength(1);
    await expect(svc().assign({ playerId, officerId: other.id, duty: "farm", parcelId })).rejects.toThrow(/already has a post/);
  });

  it("shortens only construction that starts after the chief arrived", async () => {
    const { a, playerId, parcelId } = await set(2, { engineering: 20, logistics: 10 });
    await T.build(store, playerId, parcelId, "farm", 2, now);
    const planned = (await base(parcelId)).construction.completesAt;
    await svc().assign({ ...a, duty: "headquarters", parcelId });
    expect((await base(parcelId)).construction.completesAt).toBe(planned);
    now = planned + 1;
    await T.build(store, playerId, parcelId, "warehouse", 2, now);
    const next = (await base(parcelId)).construction;
    expect((next.completesAt - next.startedAt) / 1000).toBeLessThan(90);
    expect((next.completesAt - next.startedAt) / 1000).toBeGreaterThanOrEqual(81);
  });

  it("splits production at a construction's end even when a post changes in the middle", async () => {
    const one = await set(), two = await set();
    await pool.query("UPDATE territory_bases SET buildings = buildings || '{\"headquarters\":3}' WHERE parcel_id = ANY($1)", [[one.parcelId, two.parcelId]]);
    for (const x of [one, two]) await T.build(store, x.playerId, x.parcelId, "mine", 3, now);
    now += 100_000; // still building (240 s)
    await svc().assign({ ...one.a, duty: "farm", parcelId: one.parcelId }); await svc().relieve(one.a);
    now += 400_000;
    const a = (await T.getOverview(store, one.playerId, now, false)).territories[0], b = (await T.getOverview(store, two.playerId, now, false)).territories[0];
    expect(a.base.buildings).toEqual(b.base.buildings);
    for (const r of ["iron", "crystal", "fuel", "food", "research"] as const) expect(a.base.stock[r]).toBeCloseTo(b.base.stock[r], 6);
    expect(a.base.rewardProgress).toBeCloseTo(b.base.rewardProgress ?? 0, 6);
  });

  it("keeps goods stored above the limit when the quartermaster leaves", async () => {
    const { a, playerId, parcelId } = await set(2, { logistics: 20 });
    await svc().assign({ ...a, duty: "warehouse", parcelId });
    now += 200 * HOUR;
    await svc().relieve(a);
    const kept = (await base(parcelId)).stock.iron;
    expect(kept).toBeGreaterThan(capacityOf(FULL));
    now += HOUR;
    expect((await T.getOverview(store, playerId, now, false)).territories[0].base.stock.iron).toBe(kept);
  });

  it("ends every post in the same transaction as a change of owner, and never hands an officer over", async () => {
    const { a, playerId, parcelId } = await set(), buyer = await newPlayer([]), sub = await newSub(playerId, parcelId);
    await svc().assign({ ...a, duty: "mine", parcelId });
    await pool.query("UPDATE parcels SET owner_id=$1 WHERE id=$2", [buyer, parcelId]);
    expect((await base(parcelId)).crew).toBeNull();
    now = Date.now() + 5 * HOUR;
    const o = await one(playerId, a.officerId);
    expect(o.posts).toEqual([]);
    expect(o.service.mine!).toBeLessThan(60 * 100 + 60); // service stops at the sale, not five hours later
    expect((await S.getLog(db, playerId, a.officerId))[0].text).toMatch(/changed hands/);
    expect(JSON.stringify(await S.getRoster(db, buyer, now))).not.toContain(a.officerId);
    const theirs = (await T.getOverview(store, buyer, now, false)).territories[0];
    expect(theirs.terrain.crew ?? null).toBeNull();
    expect(theirs.rates).toEqual(ratesPerMinute(FULL, terrain));
    // The subplot is still theirs, on land that is no longer: it can be held, the plot cannot.
    await svc().assign({ ...a, duty: "garrison", parcelId, subParcelId: sub });
    expect((await one(playerId, a.officerId)).posts[0]).toMatchObject({ duty: "garrison", subParcelId: sub, subIndex: 0 });
    await pool.query("UPDATE sub_parcels SET owner_id=$1 WHERE id=$2", [buyer, sub]);
    expect((await one(playerId, a.officerId)).posts).toEqual([]);
    expect(await S.defenceFor(db, { subParcelId: sub, ownerId: buyer })).toBe(0);
  });

  it("survives a sale and an assignment at the same moment without a deadlock or a stray post", async () => {
    for (let i = 0; i < 16; i++) {
      const { a, playerId, parcelId } = await set(), buyer = await newPlayer([]);
      if (i % 2) await svc().assign({ ...a, duty: "mine", parcelId });
      const r = await Promise.allSettled([pool.query("UPDATE parcels SET owner_id=$1 WHERE id=$2", [buyer, parcelId]), i % 2 ? svc().relieve(a) : svc().assign({ ...a, duty: "mine", parcelId })]);
      for (const x of r) if (x.status === "rejected") expect(String(x.reason)).toMatch(/do not own/);
      expect((await one(playerId, a.officerId)).posts).toEqual([]);
      expect((await base(parcelId)).crew).toBeNull();
    }
  });

  it("trains for food, research and time, refuses conflicts, and returns points only through Reassessment", async () => {
    const { a, playerId, parcelId } = await set(2, { production: 10 }), v = async () => (await one(playerId, a.officerId)).version;
    const bill = async () => (await pool.query("SELECT food, research FROM territory_players WHERE player_id=$1", [playerId])).rows[0];
    await svc().assign({ ...a, duty: "mine", parcelId });
    await expect(svc().train({ ...a, course: "gunnery", version: await v() })).rejects.toThrow(/Relieve them first/);
    await svc().relieve(a);
    const version = await v(), before = await bill();
    const r = await Promise.allSettled([1, 2, 3].map(() => svc().train({ ...a, course: "gunnery", version })));
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(await bill()).toEqual({ food: before.food - 50, research: before.research - 10 });
    await expect(svc().assign({ ...a, duty: "mine", parcelId })).rejects.toThrow(/Academy/);
    now += 45 * 60_000;
    expect(await one(playerId, a.officerId)).toMatchObject({ training: null, courses: { gunnery: 1 }, earned: { precision_systems: 1 } });
    await svc().train({ ...a, course: "reassessment", version: await v() });
    now += HOUR;
    expect(await one(playerId, a.officerId)).toMatchObject({ allocation: {}, points: { spent: 0 } });
    await pool.query("UPDATE territory_players SET food=0 WHERE player_id=$1", [playerId]);
    await expect(svc().train({ ...a, course: "leadership", version: await v() })).rejects.toThrow(/costs 60 food/);
    expect((await one(playerId, a.officerId)).training).toBeNull();
  });

  it("promotes one step on real requirements and ignores a second click", async () => {
    const { a, playerId } = await set(0, {});
    await expect(svc().promote({ ...a, rank: 5 })).rejects.toThrow(/next rank/);
    await Promise.all([svc().promote({ ...a, rank: 1 }), svc().promote({ ...a, rank: 1 })]);
    expect((await one(playerId, a.officerId)).rank).toBe(1);
    await expect(svc().promote({ ...a, rank: 2 })).rejects.toThrow(/Qualifications held 0 of 1/);
    await svc().award(a);
    await expect(svc().promote({ ...a, rank: 2 })).rejects.toThrow(/Leadership courses finished 0 of 1/);
  });

  it("applies an awarded qualification from the award on, never backwards", async () => {
    const { a, playerId, parcelId } = await set();
    await svc().assign({ ...a, duty: "mine", parcelId });
    const old = (await one(playerId, a.officerId)).posts[0].effect.total, plain = ratesPerMinute(FULL, terrain).iron;
    now += 5 * 60_000;
    await svc().award(a);
    const after = (await one(playerId, a.officerId)).posts[0].effect;
    expect(after.total).toBe(old + 3 * 40);
    expect((await base(parcelId)).stock.iron).toBeCloseTo(plain * 5 * (1 + old / 10_000), 6);
  });

  it("lends one weapon to one officer at a time, only when trained for it", async () => {
    const w1 = { id: randomUUID(), specId: "msl_ballistic_1", upgradeTier: 1, acquiredAt: 0 }, w3 = { ...w1, id: randomUUID(), specId: "msl_ballistic_3" };
    const o1 = avatar("reaper"), o2 = avatar("reaper"), playerId = await newPlayer([o1, o2], { weaponProfile: { ownedWeapons: [w1, w3] } });
    await expect(svc().equip({ playerId, officerId: o1.id, weaponId: w3.id })).rejects.toThrow(/proficiency 65/);
    const r = await Promise.allSettled([o1, o2].map((o) => svc().equip({ playerId, officerId: o.id, weaponId: w1.id })));
    expect(r.map((x) => x.status).sort()).toEqual(["fulfilled", "rejected"]);
    const holder = (await one(playerId, o1.id)).weapon ? o1 : o2;
    await svc().equip({ playerId, officerId: holder.id, weaponId: null });
    await svc().equip({ playerId, officerId: (holder === o1 ? o2 : o1).id, weaponId: w1.id });
  });

  describe("battles", () => {
    const fight = (attackerId: string, targetParcelId: string, commanderId: string) => storage.deployAttack({ attackerId, targetParcelId, troopsCommitted: 10, resourcesBurned: { iron: 100, fuel: 50 }, commanderId });
    const row = async (id: string) => (await pool.query("SELECT attacker_power, defender_power, battle_snapshot FROM battles WHERE id=$1", [id])).rows[0];
    async function field(effects: boolean) {
      if (!effects) process.env.OFFICER_EFFECTS = "false";
      const w = { id: randomUUID(), specId: "msl_ballistic_1", upgradeTier: 1, acquiredAt: 0 }, o = avatar("reaper"), attacker = await newPlayer([o], { weaponProfile: { ownedWeapons: [w] } });
      const d = await set(2, { defense: 10 }), allocation = { offense: 20, tactics: 10, resilience: 10 };
      await career(attacker, o.id, { rank: 2, allocation, weaponId: w.id, service: { mine: 6000 } });
      await svc().assign({ ...d.a, duty: "territory", parcelId: d.parcelId });
      return { o, attacker, d, allocation };
    }
    it("adds the leader and the territory commander at launch, equal to the forecast, and keeps the battle as launched", async () => {
      const f = await field(true), { forecastAttack } = await import("../engine/battle/forecast");
      const target = await storage.getParcel(f.d.parcelId), who = await storage.getPlayer(f.attacker);
      const officers = await S.officerInputsFor(who, f.o.id, { parcelId: target.id, ownerId: target.ownerId });
      const said = forecastAttack(who, target, { troopsCommitted: 10, iron: 100, fuel: 50, crystal: 0, commanderId: f.o.id, pendingAttacks: 0, officers }, Date.now());
      const lead = leadEffect(ratingsOf("reaper", f.allocation), {}, WEAPON_BY_ID.msl_ballistic_1);
      expect(officers).toMatchObject({ attack: lead.total, defense: 1, problem: null });
      expect(said.breakdown.commanderBonus).toBe(12 + lead.total);
      const b = await fight(f.attacker, f.d.parcelId, f.o.id), kept = await row(b.id);
      expect(kept.attacker_power).toBeCloseTo(said.attackerPower, 6);
      expect(kept.defender_power).toBeCloseTo(said.defenderPower, 6);
      const resting = (await one(f.attacker, f.o.id)).restingUntil!;
      expect(resting - Date.now()).toBeLessThan(COMMANDER_LOCK_MS * 0.98);
      // Everything about both officers changes afterwards; the committed battle does not.
      await svc().relieve(f.d.a);
      await pool.query("UPDATE officer_records SET allocation='{}', weapon_id=NULL WHERE officer_id=$1", [f.o.id]);
      expect(await row(b.id)).toEqual(kept);
    });
    it("fights exactly today's battle when effects are switched off", async () => {
      const f = await field(false), b = await fight(f.attacker, f.d.parcelId, f.o.id), kept = await row(b.id);
      const p = await newPlayer([avatar("reaper")]), plainTarget = await newPlot(await newPlayer([]));
      const [{ commanders }] = (await pool.query("SELECT commanders FROM players WHERE id=$1", [p])).rows;
      const plain = await row((await fight(p, plainTarget, commanders[0].id)).id);
      expect([kept.attacker_power, kept.defender_power]).toEqual([plain.attacker_power, plain.defender_power]);
      expect((await T.getOverview(store, f.d.playerId, now, false)).territories[0].rates).toEqual(ratesPerMinute(FULL, terrain));
    });
    it("does not let a posted or training officer lead, nor a resting one take a post", async () => {
      const x = await set(), t = await newPlot(await newPlayer([]));
      await svc().assign({ ...x.a, duty: "mine", parcelId: x.parcelId });
      await expect(fight(x.playerId, t, x.officerId)).rejects.toThrow(/has a post as Mine Director/);
      await svc().relieve(x.a);
      await svc().train({ ...x.a, course: "gunnery", version: (await one(x.playerId, x.officerId)).version });
      await expect(fight(x.playerId, t, x.officerId)).rejects.toThrow(/Academy/);
      const y = await set();
      await fight(y.playerId, t, y.officerId);
      await expect(svc().assign({ ...y.a, duty: "mine", parcelId: y.parcelId })).rejects.toThrow(/resting/);
      await expect(svc().equip({ ...y.a, weaponId: randomUUID() })).rejects.toThrow(/resting/);
    });
    it("counts a garrison in a subplot strike and ends the post when the subplot falls", async () => {
      const x = await set(2, { defense: 10, production: 5 }), sub = await newSub(x.playerId, x.parcelId), foe = avatar("reaper"), attacker = await newPlayer([foe]), home = await newPlot(attacker);
      await svc().assign({ ...x.a, duty: "garrison", parcelId: x.parcelId, subParcelId: sub });
      expect(await S.defenceFor(db, { subParcelId: sub, ownerId: x.playerId })).toBe(1);
      const r = await storage.attackSubParcel(sub, attacker, { attackerParcelId: home, commanderId: foe.id, troops: 20, iron: 500, fuel: 500, crystal: 50 });
      expect(r.error).toBeUndefined();
      expect(r.outcome).toBe("attacker_wins");
      expect((await one(x.playerId, x.officerId)).posts).toEqual([]);
    });
  });

  it("leaves nothing half done when a change fails", async () => {
    const { a, playerId, parcelId } = await set(), before = [await base(parcelId), await one(playerId, a.officerId)];
    await pool.query("ALTER TABLE officer_log ADD CONSTRAINT stop CHECK (kind <> 'assigned') NOT VALID");
    now += HOUR;
    await expect(svc().assign({ ...a, duty: "mine", parcelId })).rejects.toThrow();
    await pool.query("ALTER TABLE officer_log DROP CONSTRAINT stop");
    now -= HOUR;
    expect([await base(parcelId), await one(playerId, a.officerId)]).toEqual(before);
  });

  it("stores everything, so a restart changes nothing", async () => {
    const { a, playerId, parcelId } = await set();
    await svc().assign({ ...a, duty: "mine", parcelId });
    const { drizzle } = await import("drizzle-orm/node-postgres"), fresh = new Pool({ connectionString: url(name) });
    try { expect(await S.getRoster(drizzle(fresh) as never, playerId, now)).toEqual(await S.getRoster(db, playerId, now)); } finally { await fresh.end(); }
  });

  it("does not exist when the feature is off", async () => {
    const { a, playerId, parcelId } = await set();
    await svc().assign({ ...a, duty: "mine", parcelId });
    process.env.OFFICER_EVOLUTION = "false";
    expect(await S.getRoster(db, playerId, now)).toMatchObject({ enabled: false, officers: [], places: [] });
    await expect(svc().relieve(a)).rejects.toThrow(/not switched on/);
    now += HOUR;
    const t = (await T.getOverview(store, playerId, now, false)).territories[0];
    expect(t.rates).toEqual(ratesPerMinute(FULL, terrain));
  });
});
