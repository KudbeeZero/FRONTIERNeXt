/**
 * POST /api/dev/tools/enemy, driven through the real route on real Postgres (a database this file creates and drops).
 *
 * The tool lets an AI faction strike a human. Before this unit it credited the AI the cost of the strike, skipped every
 * governance rule and wrote no record that said where the attack came from. Now it is off unless DEV_ENEMY_TOOL=1, it
 * never credits resources, and every strike is authorized by shared/aiGovernance.authorizeAttack first.
 *
 * Run with `pnpm run test:db:local server/dev/enemy.db.spec.ts`.
 */
import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { Pool, Client } from "pg";
import { ATTACK_BASE_COST } from "@shared/schema";

const BASE = process.env.DATABASE_URL;
const DAY = 24 * 60 * 60_000;
const MIN = 60_000;

describe.skipIf(!BASE)("dev enemy tool (real route, Postgres)", () => {
  const name = `devenemy_${randomUUID().slice(0, 8)}`;
  const saved: Record<string, string | undefined> = {};
  let db: any;
  let s: any;
  let pool: Pool;
  let server: Server;
  let origin = "";
  let plot = 0;
  const AI_ID = "ai-nexus";
  const AI_NAME = "NEXUS-7";

  const url = (database: string) => { const u = new URL(BASE!); u.pathname = `/${database}`; return u.toString(); };

  beforeAll(async () => {
    const admin = new Client({ connectionString: BASE });
    await admin.connect();
    await admin.query(`CREATE DATABASE ${admin.escapeIdentifier(name)}`);
    await admin.end();
    const { migrate } = await import("../../script/local/database");
    await migrate(url(name));
    // The dev panel exists only on a local stack: describe one, then restore the real environment afterwards.
    for (const k of ["DATABASE_URL", "APP_ENV", "ALGORAND_NETWORK", "ALGOD_URL", "DEV_ENEMY_TOOL"]) saved[k] = process.env[k];
    process.env.DATABASE_URL = url(name);
    process.env.APP_ENV = "local";
    process.env.ALGORAND_NETWORK = "localnet";
    process.env.ALGOD_URL = "http://127.0.0.1:4001";
    delete process.env.DEV_ENEMY_TOOL;
    pool = new Pool({ connectionString: url(name) });
    await pool.query("INSERT INTO game_meta (id, initialized, current_turn, last_update_ts) VALUES (1, true, 1, 0)");
    ({ db } = await import("../db"));
    s = await import("../db-schema");
    const { default: express } = await import("express");
    const { registerDevRoutes } = await import("./routes");
    const app = express();
    app.use(express.json());
    registerDevRoutes(app, { markDirty: () => undefined });
    await new Promise<void>((resolve) => { server = app.listen(0, "127.0.0.1", () => resolve()); });
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }, 60_000);

  afterAll(async () => {
    await new Promise<void>((resolve) => { if (server) server.close(() => resolve()); else resolve(); });
    for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
    await pool?.end();
    const admin = new Client({ connectionString: BASE });
    await admin.connect();
    await admin.query(`DROP DATABASE ${admin.escapeIdentifier(name)} WITH (FORCE)`);
    await admin.end();
  });

  afterEach(() => { delete process.env.DEV_ENEMY_TOOL; });

  // ── fixtures ──────────────────────────────────────────────────────────────
  async function resetAi(iron = 500, fuel = 500) {
    await pool.query("DELETE FROM battles");
    await pool.query("UPDATE parcels SET active_battle_id = NULL");
    await pool.query("DELETE FROM players WHERE id = $1", [AI_ID]);
    await db.insert(s.players).values({ id: AI_ID, address: AI_ID, name: AI_NAME, isAi: true, aiBehavior: "raider", iron, fuel });
  }
  async function newHuman(o: { ageMs?: number; seenMsAgo?: number | null; plots?: number; faction?: string | null } = {}) {
    const { ageMs = 5 * DAY, seenMsAgo = 1 * MIN, plots = 3, faction = null } = o;
    const id = randomUUID();
    await db.insert(s.players).values({ id, address: id, name: `H-${id.slice(0, 4)}`, playerFactionId: faction });
    const now = Date.now();
    await db.insert(s.gameEvents).values({ id: randomUUID(), type: "mine", playerId: id, description: "first", ts: now - ageMs });
    if (seenMsAgo !== null) await db.insert(s.gameEvents).values({ id: randomUUID(), type: "mine", playerId: id, description: "recent", ts: now - seenMsAgo });
    for (let i = 0; i < plots; i++) {
      plot += 1;
      await db.insert(s.parcels).values({
        id: randomUUID(), plotId: plot, lat: 0, lng: plot, biome: "plains", richness: 80, ownerId: id, ownerType: "player", lastAscendClaimTs: now,
      });
    }
    return id;
  }
  const post = async (playerId: string, attack: boolean) => {
    const res = await fetch(`${origin}/api/dev/tools/enemy`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ playerId, attack }),
    });
    const text = await res.text();
    let body: any = null;
    try { body = text ? JSON.parse(text) : null; } catch { body = text; }
    return { status: res.status, body };
  };
  const ai = async () => (await pool.query("SELECT iron, fuel FROM players WHERE id = $1", [AI_ID])).rows[0] as { iron: number; fuel: number };
  const battles = async () => Number((await pool.query("SELECT count(*) FROM battles")).rows[0].count);
  const aiParcels = async () => Number((await pool.query("SELECT count(*) FROM parcels WHERE owner_id = $1", [AI_ID])).rows[0].count);

  // ── off by default ────────────────────────────────────────────────────────
  it("is off unless DEV_ENEMY_TOOL=1: 404, and nothing is credited, settled or launched", async () => {
    await resetAi(0, 0);
    const h = await newHuman();
    for (const attack of [true, false]) {
      const r = await post(h, attack);
      expect(r.status).toBe(404);
    }
    expect(await ai()).toEqual({ iron: 0, fuel: 0 });
    expect(await battles()).toBe(0);
    expect(await aiParcels()).toBe(0);
  });

  it("only the values 1 and true switch it on", async () => {
    await resetAi();
    const h = await newHuman({ ageMs: 1 * MIN });
    for (const v of ["0", "", "yes", "TRUE", "on"]) {
      process.env.DEV_ENEMY_TOOL = v;
      expect((await post(h, true)).status, `value ${JSON.stringify(v)}`).toBe(404);
    }
    process.env.DEV_ENEMY_TOOL = "true";
    expect((await post(h, true)).status).not.toBe(404);
  });

  // ── governance on every strike ────────────────────────────────────────────
  it("refuses a brand-new player (NEW_PLAYER_SHIELD): reason in the body, nothing launched or credited", async () => {
    process.env.DEV_ENEMY_TOOL = "1";
    await resetAi();
    const before = await ai();
    const h = await newHuman({ ageMs: 1 * 60 * MIN });
    const r = await post(h, true);
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ reason: "NEW_PLAYER_SHIELD" });
    expect(r.body.allFailures).toContain("NEW_PLAYER_SHIELD");
    expect(await battles()).toBe(0);
    expect(await ai()).toEqual(before);
    expect(await aiParcels()).toBe(0); // a refused strike does not settle a plot either
  });

  it("refuses an offline player, a one-plot player and a member of the attacking faction", async () => {
    process.env.DEV_ENEMY_TOOL = "1";
    await resetAi();
    const offline = await newHuman({ seenMsAgo: null });
    expect((await post(offline, true)).body).toMatchObject({ reason: "OFFLINE_TARGET" });
    const lastPlot = await newHuman({ plots: 1 });
    expect((await post(lastPlot, true)).body).toMatchObject({ reason: "LAST_PLOT" });
    const member = await newHuman({ faction: AI_NAME });
    expect((await post(member, true)).body).toMatchObject({ reason: "AFFILIATED_TARGET" });
    expect(await battles()).toBe(0);
  });

  it("never credits the AI: a faction that cannot pay is refused (CANNOT_AFFORD) and stays at zero", async () => {
    process.env.DEV_ENEMY_TOOL = "1";
    await resetAi(0, 0);
    const h = await newHuman();
    const r = await post(h, true);
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ reason: "CANNOT_AFFORD" });
    expect(await ai()).toEqual({ iron: 0, fuel: 0 });
    expect(await battles()).toBe(0);
  });

  it("an allowed strike launches a normal battle and is paid for from the AI's own stock, with a dev-marked record", async () => {
    process.env.DEV_ENEMY_TOOL = "1";
    await resetAi(500, 400);
    const h = await newHuman();
    const r = await post(h, true);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ faction: AI_NAME });
    expect(await battles()).toBe(1);
    const battle = (await pool.query("SELECT attacker_id, defender_id, status, resources_burned FROM battles")).rows[0];
    expect(battle).toMatchObject({ attacker_id: AI_ID, defender_id: h, status: "pending" });
    // Net cost only: the old tool credited the same amount first, so the AI never paid.
    expect(await ai()).toEqual({ iron: 500 - ATTACK_BASE_COST.iron, fuel: 400 - ATTACK_BASE_COST.fuel });
    const events = (await pool.query("SELECT type, description FROM game_events WHERE player_id = $1 ORDER BY ts", [AI_ID])).rows;
    expect(events.some((e: any) => e.type === "attack")).toBe(true); // the engine's normal launch record
    expect(events.some((e: any) => e.type === "ai_action" && /dev tool/i.test(e.description))).toBe(true); // and where it came from
  });

  it("a second strike straight after is refused: the first is still in flight and the player was just attacked", async () => {
    process.env.DEV_ENEMY_TOOL = "1";
    await resetAi();
    const h = await newHuman();
    expect((await post(h, true)).status).toBe(200);
    const again = await post(h, true);
    expect(again.status).toBe(409);
    expect(again.body.allFailures).toEqual(expect.arrayContaining(["FACTION_IN_FLIGHT_CAP", "HUMAN_COOLDOWN"]));
    expect(await battles()).toBe(1);
  });

  it("judges a parcel target, with human protection on and no Officer rule, from the human's record at the moment of the strike", async () => {
    await resetAi();
    const { authorizeEnemyStrike } = await import("./enemy");
    const h = await newHuman({ faction: "KRONOS" });
    const [parcel] = (await pool.query("SELECT id, owner_type FROM parcels WHERE owner_id = $1", [h])).rows;
    const strike = { now: Date.now(), ai: { id: AI_ID, name: AI_NAME, iron: 500, fuel: 500 }, aiPlayers: [{ id: AI_ID, name: AI_NAME }],
      target: { parcelId: parcel.id, ownerId: h, ownerType: parcel.owner_type } };
    const { verdict, input } = await authorizeEnemyStrike(db, strike);
    expect(input.target).toMatchObject({ kind: "parcel", ownerKind: "human", affiliation: "KRONOS", ownedCount: 3 });
    expect(input.flags).toEqual({ humanProtection: true, requireOfficer: false });
    expect(verdict).toEqual({ ok: true });
    // membership is read when the strike is judged, not remembered: the player joins the attacker's faction
    await pool.query("UPDATE players SET player_faction_id = $1 WHERE id = $2", [AI_NAME, h]);
    const after = await authorizeEnemyStrike(db, strike);
    expect(after.verdict).toMatchObject({ ok: false, reason: "AFFILIATED_TARGET" });
  });

  it("the settle-only action still works and still grants nothing", async () => {
    process.env.DEV_ENEMY_TOOL = "1";
    await resetAi(7, 7);
    const h = await newHuman();
    plot += 1;
    await db.insert(s.parcels).values({
      id: randomUUID(), plotId: plot, lat: 0.5, lng: 400 + plot, biome: "plains", richness: 80, ownerId: null, ownerType: null, purchasePriceAlgo: 1,
    });
    const r = await post(h, false);
    expect(r.status).toBe(200);
    expect(r.body.settledPlot).toBe(plot);
    expect(await aiParcels()).toBe(1);
    expect(await ai()).toEqual({ iron: 7, fuel: 7 });
    expect(await battles()).toBe(0);
  });
});
