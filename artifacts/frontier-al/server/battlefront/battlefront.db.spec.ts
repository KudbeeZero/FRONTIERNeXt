/**
 * The Battlefront's answers on real battles: storage decides, these routes report. Real Postgres only, in a database this
 * file creates and drops (`pnpm run test:db:local`).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import express from "express";
import { Client, Pool } from "pg";
import type { BattleBriefing, TargetBriefing } from "@shared/battlefront";

const BASE = process.env.DATABASE_URL;

describe.skipIf(!BASE)("the Battlefront, for each side of a real battle", () => {
  const name = `front_${randomUUID().slice(0, 8)}`;
  let storage: any, db: any, s: any, pool: Pool, server: Server, origin = "", sign: (p: { address: string; playerId: string }) => string, plot = 0;
  const url = (database: string) => { const u = new URL(BASE!); u.pathname = `/${database}`; return u.toString(); };

  beforeAll(async () => {
    const admin = new Client({ connectionString: BASE });
    await admin.connect(); await admin.query(`CREATE DATABASE ${name}`); await admin.end();
    const { migrate } = await import("../../script/local/database");
    await migrate(url(name));
    process.env.DATABASE_URL = url(name);
    pool = new Pool({ connectionString: url(name) });
    await pool.query("INSERT INTO game_meta (id, initialized, current_turn, last_update_ts) VALUES (1, true, 1, 0)");
    ({ db } = await import("../db"));
    s = await import("../db-schema");
    ({ storage } = await import("../storage"));
    await storage.initialize();
    ({ signSession: sign } = await import("../auth"));
    const { registerBattlefrontRoutes } = await import("./routes");
    const app = express();
    registerBattlefrontRoutes(app);
    server = app.listen(0, "127.0.0.1");
    await new Promise((r) => server.once("listening", r));
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/battlefront`;
  }, 60_000);

  afterAll(async () => {
    server?.close();
    process.env.DATABASE_URL = BASE;
    await pool?.end();
    const admin = new Client({ connectionString: BASE });
    await admin.connect(); await admin.query(`DROP DATABASE ${name} WITH (FORCE)`); await admin.end();
  });

  const player = async (label: string, values: Record<string, unknown> = {}) => {
    const id = randomUUID();
    await db.insert(s.players).values({ id, address: id, name: label, iron: 1000, fuel: 1000, crystal: 0, ...values });
    await storage.createPersonalCommander(id, `${label} Prime`);
    return id;
  };
  const land = async (ownerId: string, values: Record<string, unknown> = {}) => {
    const id = randomUUID();
    plot += 1;
    await db.insert(s.parcels).values({ id, plotId: plot, lat: plot * 10, lng: 0, biome: "forest", richness: 80, ownerId, ownerType: "player", lastAscendClaimTs: Date.now(), ...values });
    return id;
  };
  const ask = async <T>(viewer: string | null, path: string): Promise<{ status: number; body: T }> => {
    const r = await fetch(origin + path, { headers: viewer ? { authorization: `Bearer ${sign({ address: viewer, playerId: viewer })}` } : {} });
    return { status: r.status, body: (await r.json()) as T };
  };
  it("records the ground a battle was fought on, not what the plot became", async () => {
    const [a, b] = [await player("Grounder"), await player("Shaper")];
    const [from, target] = [await land(a), await land(b, { ironStored: 500 })];
    const { battleHistory } = await import("./history");
    const launched = await storage.deployAttack({ attackerId: a, targetParcelId: target, sourceParcelId: from, troopsCommitted: 4, resourcesBurned: { iron: 120, fuel: 80 } });
    const become = (biome: string) => pool.query("UPDATE parcels SET biome = $2 WHERE id = $1", [target, biome]);
    await become("volcanic"); // terraformed while the battle runs
    await settle(launched.id);
    await become("desert"); // and again afterwards
    const seen = (await view(a, launched.id)).result!;
    expect(seen.sequence!.biome).toBe("forest");
    expect(seen.log.join(" ")).not.toMatch(/volcanic|desert/i);
    expect((await battleHistory({ limit: 50, offset: 0, viewer: null })).battles.find((x) => x.id === launched.id)?.biome).toBe("forest");
    await pool.query("DELETE FROM parcels WHERE id = ANY($1)", [[from, target]]);
  }, 60_000);
  it("replays a settled battle for each side by what it may know, from the records alone if it must, and changes nothing", async () => {
    const [a, b, c] = [await player("Raider"), await player("Holder"), await player("Watcher")];
    const [from, target] = [await land(a), await land(b, { ironStored: 500, defenseLevel: 1 })];
    const launched = await storage.deployAttack({ attackerId: a, targetParcelId: target, sourceParcelId: from, troopsCommitted: 40, resourcesBurned: { iron: 600, fuel: 400 } });
    const replay = async (viewer: string | null) => { const r = await ask<any>(viewer, `/battles/${launched.id}/replay`); return r.status === 200 ? r.body.replay : r.status; };
    expect(await replay(a)).toBe(404); // still under way
    await settle(launched.id);
    delete process.env.BATTLE_REPLAY_ENABLED; expect(await replay(a)).toBe(404); // off unless switched on
    process.env.BATTLE_REPLAY_ENABLED = "true";
    expect([await replay(null), (await ask(a, "/battles/none/replay")).status]).toEqual([401, 404]);
    const all = async () => (await pool.query("SELECT (SELECT jsonb_agg(p ORDER BY id) FROM players p) p, (SELECT jsonb_agg(l ORDER BY id) FROM parcels l) l, (SELECT jsonb_agg(b ORDER BY id) FROM battles b) b")).rows[0];
    const before = await all(), seen = await replay(a);
    expect(seen).toMatchObject({ role: "attacker", outcome: "attacker_wins", sent: { troops: 40, iron: 600 }, attacker: { name: "Raider" } });
    expect(seen.spoils.iron).toBeGreaterThan(0);
    expect((await replay(b)).role).toBe("defender");
    const other = await replay(c);
    expect(other).toMatchObject({ role: "spectator", outcome: "attacker_wins" });
    expect(JSON.stringify(other)).not.toMatch(/troops|"iron"|spoils|works|seed/);
    expect(JSON.stringify([seen, other])).not.toMatch(new RegExp(`${a}|${b}|${target}`)); // no ids of people or plots
    // The lasting replay row lost: the battle's own row still tells it, except what was taken.
    await pool.query("DELETE FROM battle_replays WHERE battle_id = $1", [launched.id]);
    const again = await replay(a);
    expect(again).toMatchObject({ outcome: "attacker_wins", chance: seen.chance, attacker: seen.attacker, place: seen.place, sent: seen.sent });
    expect(again.spoils).toBeUndefined();
    for (let i = 0; i < 20; i++) await replay(a);
    expect(await all()).toEqual(before);
    await pool.query("DELETE FROM parcels WHERE id = ANY($1)", [[from, target]]);
  }, 60_000);
  it("lists a player only plots they could raid, never their own", async () => {
    const [a, b] = [await player("Lister"), await player("Listed")];
    const [mine, theirs] = [await land(a, { ironStored: 900 }), await land(b, { ironStored: 800 })];
    const list = async (viewer: string | null) => {
      const r = await fetch(origin.replace("/api/battlefront", "/api/parcels/attackable"), { headers: viewer ? { authorization: `Bearer ${sign({ address: viewer, playerId: viewer })}` } : {} });
      return ((await r.json()) as { parcels: { id: string }[] }).parcels.map((p) => p.id);
    };
    const seen = await list(a);
    expect(seen).toContain(theirs);
    expect(seen).not.toContain(mine);
    // Signed out there is no own plot to leave out.
    expect(await list(null)).toEqual(expect.arrayContaining([mine, theirs]));
    await pool.query("DELETE FROM parcels WHERE id = ANY($1)", [[mine, theirs]]);
  }, 60_000);
  const view = async (viewer: string, battleId: string) => (await ask<BattleBriefing>(viewer, `/battles/${battleId}`)).body;
  const raid = (attackerId: string, targetParcelId: string, sourceParcelId: string, troops = 4) =>
    storage.deployAttack({ attackerId, targetParcelId, sourceParcelId, troopsCommitted: troops, resourcesBurned: { iron: 30 * troops, fuel: 20 * troops } });
  const settle = async (battleId: string) => {
    await pool.query("UPDATE battles SET resolve_ts = $2 WHERE id = $1", [battleId, Date.now() - 1]);
    await storage.resolveBattles();
    // The lasting record is written just after the battle settles.
    for (let i = 0; i < 40 && !(await storage.getPersistedBattleReplay(battleId)); i++) await new Promise((r) => setTimeout(r, 25));
  };
  const scene = async (stores = {}) => {
    const [a, b] = [await player("Alice"), await player("Bravo")];
    const [home, target] = [await land(a), await land(b, { ironStored: 500, fuelStored: 300, crystalStored: 101, ...stores })];
    return { a, b, home, target };
  };

  it("answers only a signed-in player, and is never cached", async () => {
    const { target } = await scene();
    for (const path of ["", `/targets/${target}`, `/battles/${randomUUID()}`]) expect((await ask(null, path)).status).toBe(401);
    expect((await ask(await player("Eve"), `/battles/${randomUUID()}`)).status).toBe(404);
  });

  it("tells a rival's stores only while the target list does, and never as zero", async () => {
    const { a, b, home, target } = await scene();
    const before = (await ask<TargetBriefing>(a, `/targets/${target}`)).body;
    expect(before.stores).toEqual({ known: true, iron: 500, fuel: 300, crystal: 101 });
    expect(before.raid.haul).toEqual({ known: true, iron: 150, fuel: 90, crystal: 30 });
    const battle = await raid(a, target, home);
    expect((await ask<TargetBriefing>(a, `/targets/${target}`)).body.stores).toEqual({ known: false });
    expect((await ask<TargetBriefing>(b, `/targets/${target}`)).body.stores).toMatchObject({ known: true, iron: 500 });
    expect((await view(a, battle.id)).orders).toBeNull();
    // Whole numbers, in values and in sentences: random ids may contain the same digits.
    const amounts = (v: unknown): number[] => {
      const found: number[] = [];
      JSON.stringify(v, (key, x) => {
        if (typeof x === "number") found.push(x);
        else if (typeof x === "string" && !/id$/i.test(key)) found.push(...(x.match(/\d+/g) ?? []).map(Number));
        return x;
      });
      return found;
    };
    expect(amounts(await view(b, battle.id))).toEqual(expect.arrayContaining([500, 150]));
    expect(amounts(await view(a, battle.id)).filter((n) => [500, 300, 101, 150].includes(n))).toEqual([]);
  });

  it("says nothing about the result while the battle runs, to anyone", async () => {
    const { a, b, home, target } = await scene();
    const { id } = await raid(a, target, home);
    for (const who of [a, b, await player("Eve")]) {
      const v = await view(who, id);
      expect(v).toMatchObject({ phase: "underway", result: null, next: [] });
      expect(JSON.stringify(v)).not.toMatch(/randFactor|outcome/);
    }
  });

  it("gives the defender real orders, and each one is recorded as it happens", async () => {
    const { a, b, home, target } = await scene();
    const other = await land(b, { ironStored: 40 });
    const { id } = await raid(a, target, home);
    let v = await view(b, id);
    expect(v.side).toBe("defender");
    expect(v.orders!.collect).toEqual({ useful: true, atStake: { iron: 150, fuel: 90, crystal: 30 }, total: { iron: 540, fuel: 300, crystal: 101 } });
    expect(v.orders!.counter).toMatchObject({ parcelId: home });
    const turret = v.orders!.fortify.find((f) => f.type === "turret")!;
    expect(turret).toMatchObject({ level: 0, affordable: true, influenceDamageAfter: 14 });

    await storage.collectAll(b);
    await storage.buildImprovement({ playerId: b, parcelId: target, improvementType: "turret" });
    await storage.buildImprovement({ playerId: b, parcelId: other, improvementType: "radar" });
    await raid(b, home, target, 1);
    v = await view(b, id);
    expect(v.orders!.collect.useful).toBe(false);
    expect(v.orders!.influenceAtStake).toBe(14);
    expect(v.orders!.counterBlockers).toEqual(expect.arrayContaining(["commander_locked", "attack_limit", "target_engaged"]));
    expect(v.events.map((e) => `${e.by} ${e.kind}`)).toEqual(["attacker launched", "defender stores_collected", "defender built", "defender counterattack"]);
    // The raider sees what anyone can see on the map, not that the stores are gone.
    expect((await view(a, id)).events.map((e) => e.kind)).toEqual(["launched", "built", "counterattack"]);
  });

  it("debriefs both sides from the record, with the defences as they stood at launch", async () => {
    const { a, b, home, target } = await scene();
    const { id } = await raid(a, target, home);
    await storage.buildImprovement({ playerId: b, parcelId: target, improvementType: "fortress" });
    await settle(id);
    const [mine, theirs] = [await view(a, id), await view(b, id)];
    expect(mine.phase).toBe("resolved");
    expect(mine.result).toMatchObject({ outcome: "attacker_wins", spoils: { iron: 150, fuel: 90, crystal: 30 }, influenceDamage: 14, ownerChanged: false, atLaunch: { defenceLevel: 1, improvements: [] } });
    expect(theirs.result).toEqual(mine.result);
    // Anyone signed in may read a finished battle, so it carries neither plot's stores.
    const bystander = await view(await player("Cole"), id);
    expect(JSON.stringify([mine, theirs, bystander])).not.toMatch(/ironStored|fuelStored|crystalStored|ascendAccumulated/);
    // Who took no part learns how it ended, not what was sent, taken or built.
    expect(bystander).toMatchObject({ side: "observer", committed: null, result: { outcome: "attacker_wins", spoils: null, influenceDamage: null, atLaunch: null, log: [] } });
    expect(JSON.stringify(bystander)).not.toMatch(/Pillaged|pillages|4 troops|150 iron|morale/);
    // The scene plays the record: no fortress, which was built after the launch, and no change of owner.
    const caption = Object.fromEntries(mine.result!.sequence.beats.map((x) => [x.kind, x.caption]));
    expect(caption).toMatchObject({
      muster: "Alice musters 4 troops", brace: "Bravo brace for impact",
      resolve: "BREAKTHROUGH — Alice raids plot #" + mine.plot.plotId, aftermath: "Alice pillages 150 iron, 90 fuel, 30 crystal",
    });
    expect(mine.result!.sequence).toMatchObject({ outcome: "attacker_wins", randFactor: mine.result!.randFactor, defender: { name: "Bravo", power: 16.5 } });
    expect(mine.result!.log.join("\n")).toContain("defense L1, no fortifications → defender power 16.50");
    expect(mine.next.map((n) => n.id)).toEqual(["raid_again"]);
    expect(mine.next[0]).toMatchObject({ blockers: ["commander_locked"] });
    expect(theirs.next.map((n) => n.id)).toEqual(["rebuild", "strike_back"]);
    expect(theirs.next[1]).toMatchObject({ blockers: ["attack_cooldown"] });
    expect((await storage.getPersistedBattleReplay(id)).defenderName).toBe("Bravo");
    expect((await pool.query("SELECT owner_id FROM parcels WHERE id = $1", [target])).rows[0].owner_id).toBe(b);
  });

  it("keeps what a raid really took in the battle history, for its two sides only", async () => {
    const { a, b, home, target } = await scene();
    const { id } = await raid(a, target, home);
    await settle(id);
    const { battleHistory } = await import("./history");
    const row = async (viewer: string | null) => (await battleHistory({ limit: 100, offset: 0, viewer })).battles.find((x) => x.id === id);
    for (const side of [a, b]) expect(await row(side)).toMatchObject({ attackerName: "Alice", defenderName: "Bravo", outcome: "attacker_wins", pillagedIron: 150, pillagedFuel: 90, pillagedCrystal: 30 });
    for (const other of [await player("Nosy"), null]) expect(await row(other)).toMatchObject({ attackerName: "Alice", outcome: "attacker_wins", pillagedIron: null, pillagedFuel: null, pillagedCrystal: null });
  });

  it("accepts one of two raids launched on a plot at the same moment, and charges only that one", async () => {
    const { a, home, target } = await scene();
    const c = await player("Cole");
    const base = await land(c);
    const tried = await Promise.allSettled([raid(a, target, home), raid(c, target, base)]);
    expect(tried.map((t) => t.status).sort()).toEqual(["fulfilled", "rejected"]);
    const iron = await Promise.all([a, c].map(async (p) => (await storage.getPlayer(p)).iron));
    expect(iron.sort()).toEqual([1000, 880]);
  });

  it("pays out once when two servers settle the same battle together", async () => {
    const { a, home, target } = await scene();
    const { id } = await raid(a, target, home);
    await pool.query("UPDATE battles SET resolve_ts = $2 WHERE id = $1", [id, Date.now() - 1]);
    const settled = await Promise.all([storage.resolveBattles(), storage.resolveBattles()]);
    expect(settled.flat().filter((x: { id: string }) => x.id === id)).toHaveLength(1);
    expect((await storage.getPlayer(a)).iron).toBe(1000 - 120 + 150);
    // One entry in the feed, which says that a raid is not a conquest; the owner is still the owner.
    const told = (await pool.query("SELECT description FROM game_events WHERE battle_id = $1 AND type = 'battle_resolved'", [id])).rows;
    expect(told).toHaveLength(1);
    expect(told[0].description).toMatch(/^Raid won at plot #\d+\. The plot keeps its owner\./);
    expect((await storage.getParcel(target)).ownerId).not.toBe(a);
  });

  it("promises for each special strike exactly the defence storage leaves, and storage takes the ASCEND named", async () => {
    const officer = { id: "o", tier: "reaper", name: "Reaper", attackBonus: 25, defenseBonus: 0, specialAbility: "", mintedAt: 0, totalKills: 0 };
    for (const level of [1, 2, 3, 6, 10]) {
      for (const type of ["orbital_strike", "emp_blast", "siege_barrage", "sabotage"]) {
        const a = await player("Alice", { commanders: [officer], ascendBalanceMicro: 100_000_000 });
        const target = await land(await player("Bravo"), { defenseLevel: level });
        const told = (await ask<TargetBriefing>(a, `/targets/${target}`)).body.strikes.find((x) => x.type === type)!;
        expect(told.blockers).toEqual([]);
        await storage.executeSpecialAttack({ playerId: a, targetParcelId: target, attackType: type });
        expect((await storage.getParcel(target)).defenseLevel, `${type} at ${level}`).toBe(told.defenceAfter);
        expect((await storage.getPlayer(a)).ascend).toBeCloseTo(100 - told.costAscend, 5);
      }
    }
  });

  it("lists the player's own battles with what the launch would refuse now", async () => {
    const { a, home, target } = await scene();
    const { id } = await raid(a, target, home);
    const { body } = await ask<any>(a, "");
    expect(body.battles).toEqual([expect.objectContaining({ battleId: id, side: "attacker", status: "pending", outcome: null })]);
    expect(body.readiness).toMatchObject({ activeAttacks: 1, maxAttacks: 1, blockers: ["commander_locked", "attack_limit"] });
    await expect(raid(a, await land(await player("Cole")), home)).rejects.toThrow(/limit/i);
  });

  it("lets the dev clock end a Commander's rest, for the personal one and for officers, and a loser's cooldown", async () => {
    const { advancePlayerTimers } = await import("../dev/playerTimers");
    const { a, b, target, home } = await scene();
    const officer = { id: "o", tier: "reaper", name: "Reaper", attackBonus: 25, defenseBonus: 0, specialAbility: "", mintedAt: 0, totalKills: 0, lockedUntil: Date.now() + 12 * 3_600_000 };
    const led = await player("Dora", { commanders: [officer] });
    await settle((await raid(a, target, home)).id);
    const blockers = async (who: string) => (await ask<any>(who, "")).body.readiness.blockers;
    expect(await blockers(a)).toEqual(["commander_locked"]);
    expect(await blockers(b)).toEqual(["attack_cooldown"]);
    await db.transaction((tx: any) => advancePlayerTimers(tx, 60 * 60_000));
    expect((await ask<any>(b, "")).body.readiness).toMatchObject({ blockers: [], cooldownUntil: null, moraleUntil: null });
    expect(await blockers(a)).toEqual(["commander_locked"]);
    await db.transaction((tx: any) => advancePlayerTimers(tx, 12 * 60 * 60_000));
    expect(await blockers(a)).toEqual([]);
    const [after] = (await storage.getPlayer(led)).commanders;
    expect(after).toMatchObject({ id: "o", name: "Reaper" });
    expect(after.lockedUntil).toBeLessThan(Date.now());
  });
});
