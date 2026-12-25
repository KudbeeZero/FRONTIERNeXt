/**
 * The shadow's read-only human lookups against real Postgres (the real schema, no mocks), in a database this file
 * creates and drops. The unit spec injects facts; this proves the queries themselves run and read what they should.
 * Run with `pnpm run test:db:local`.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { Pool, Client } from "pg";
import { eq } from "drizzle-orm";
import { MILITARY_POLICY } from "@shared/aiGovernance";
import { loadHumanFacts, ShadowState, beginShadowTurn } from "./ai-governance-shadow";

const BASE = process.env.DATABASE_URL;
const NOW = 1_800_000_000_000;
const MIN = 60_000;

describe.skipIf(!BASE)("AI governance shadow: human lookups (Postgres)", () => {
  const name = `aishadow_${randomUUID().slice(0, 8)}`;
  let db: any;
  let s: any;
  let pool: Pool;
  let plot = 0;
  const url = (database: string) => { const u = new URL(BASE!); u.pathname = `/${database}`; return u.toString(); };
  const ai = new Map([["nexus", "NEXUS-7"], ["spectre", "SPECTRE"]]);

  beforeAll(async () => {
    const admin = new Client({ connectionString: BASE });
    await admin.connect();
    await admin.query(`CREATE DATABASE ${admin.escapeIdentifier(name)}`);
    await admin.end();
    const { migrate } = await import("../../script/local/database");
    await migrate(url(name));
    process.env.DATABASE_URL = url(name);
    pool = new Pool({ connectionString: url(name) });
    ({ db } = await import("../db"));
    s = await import("../db-schema");
  }, 60_000);

  afterAll(async () => {
    process.env.DATABASE_URL = BASE;
    await pool?.end();
    const admin = new Client({ connectionString: BASE });
    await admin.connect();
    await admin.query(`DROP DATABASE ${admin.escapeIdentifier(name)} WITH (FORCE)`);
    await admin.end();
  });

  async function human(values: Record<string, unknown> = {}) {
    const id = randomUUID();
    await db.insert(s.players).values({ id, address: id, name: `H-${id.slice(0, 4)}`, ...values });
    return id;
  }
  async function aiPlayer(id: string, nm: string) {
    await db.insert(s.players).values({ id, address: id, name: nm, isAi: true, aiBehavior: "raider" });
  }
  async function event(playerId: string, ts: number) {
    await db.insert(s.gameEvents).values({ id: randomUUID(), type: "mine", playerId, description: "x", ts });
  }
  async function battle(o: { attackerId: string; defenderId: string; startTs: number; resolveTs: number; status: string; outcome?: string | null }) {
    plot += 1;
    await db.insert(s.battles).values({
      id: randomUUID(), targetParcelId: `p-${plot}`, attackerPower: 10, defenderPower: 5, troopsCommitted: 1,
      resourcesBurned: { iron: 30, fuel: 20 }, outcome: null, ...o,
    });
  }

  it("reads the faction a human has joined, at the moment of the call", async () => {
    const h = await human({ playerFactionId: "KRONOS" });
    const st = new ShadowState();
    expect((await loadHumanFacts(db, h, NOW, ai, st)).affiliation).toBe("KRONOS");
    await db.update(s.players).set({ playerFactionId: "SPECTRE" }).where(eq(s.players.id, h));
    expect((await loadHumanFacts(db, h, NOW, ai, st)).affiliation).toBe("SPECTRE"); // membership changed: read fresh, not cached
    const none = await human();
    expect((await loadHumanFacts(db, none, NOW, ai, st)).affiliation).toBeNull();
    const junk = await human({ playerFactionId: "NOT-A-FACTION" });
    expect((await loadHumanFacts(db, junk, NOW, ai, st)).affiliation).toBeNull();
  });

  it("account age is the first game event; last seen is the latest event inside the offline window", async () => {
    const h = await human();
    const other = await human();
    await event(h, NOW - 5 * 24 * 60 * MIN);
    await event(h, NOW - 3 * MIN);
    await event(h, NOW - 8 * MIN);
    await event(other, NOW - 1 * MIN);
    const st = new ShadowState();
    const f = await loadHumanFacts(db, h, NOW, ai, st);
    expect(f.createdAt).toBe(NOW - 5 * 24 * 60 * MIN);
    expect(f.lastSeenAt).toBe(NOW - 3 * MIN);
    // outside the window a human reads as unseen
    const old = await human();
    await event(old, NOW - MILITARY_POLICY.offlineAfterMs - MIN);
    expect((await loadHumanFacts(db, old, NOW, ai, new ShadowState())).lastSeenAt).toBeNull();
    // a human with no events at all has neither
    const quiet = await human();
    expect(await loadHumanFacts(db, quiet, NOW, ai, new ShadowState())).toMatchObject({ createdAt: null, lastSeenAt: null });
  });

  it("folds only this human's battles: last AI attack, lost defence, factions inside the pile-on window", async () => {
    const h = await human();
    const other = await human();
    await aiPlayer("nexus", "NEXUS-7"); await aiPlayer("spectre", "SPECTRE");
    await battle({ attackerId: "nexus", defenderId: h, startTs: NOW - 40 * MIN, resolveTs: NOW - 35 * MIN, status: "resolved", outcome: "attacker_wins" });
    await battle({ attackerId: "spectre", defenderId: h, startTs: NOW - 2 * MIN, resolveTs: NOW + 3 * MIN, status: "pending" });
    await battle({ attackerId: "spectre", defenderId: other, startTs: NOW - 1 * MIN, resolveTs: NOW + 4 * MIN, status: "pending" }); // someone else's
    await battle({ attackerId: "nexus", defenderId: h, startTs: NOW - 6 * 60 * MIN, resolveTs: NOW - 6 * 60 * MIN + MIN, status: "resolved", outcome: "attacker_wins" }); // too old to read
    const f = await loadHumanFacts(db, h, NOW, ai, new ShadowState());
    expect(f.lastAttackedAt).toBe(NOW - 2 * MIN);
    expect(f.lastLostParcelAt).toBe(NOW - 35 * MIN);
    expect([...f.recentAttackerFactions].sort()).toEqual(["NEXUS-7", "SPECTRE"]);
    const o = await loadHumanFacts(db, other, NOW, ai, new ShadowState());
    expect(o.recentAttackerFactions).toEqual(["SPECTRE"]);
    expect(o.lastLostParcelAt).toBeNull();
  });

  it("is read-only: nothing in the database changes", async () => {
    const h = await human({ playerFactionId: "KRONOS" });
    await event(h, NOW - MIN);
    const count = async () => {
      const r = await pool.query("SELECT (SELECT count(*) FROM players) p, (SELECT count(*) FROM game_events) e, (SELECT count(*) FROM battles) b, (SELECT count(*) FROM parcels) c");
      return JSON.stringify(r.rows[0]);
    };
    const before = await count();
    await loadHumanFacts(db, h, NOW, ai, new ShadowState());
    expect(await count()).toBe(before);
  });

  it("end to end through the engine entry point: a human target is judged from real rows", async () => {
    const h = await human({ playerFactionId: "NEXUS-7" });
    await event(h, Date.now() - 2 * MIN);
    const lines: string[] = [];
    const turn = beginShadowTurn(db, { now: Date.now(), aiPlayers: [{ id: "nexus", name: "NEXUS-7" }], activeBattles: [], parcels: [] }, { AI_GOVERNANCE_SHADOW: "1" });
    expect(turn).not.toBeNull();
    (turn as any).o.sink = (l: string) => lines.push(l);
    await turn!.checkAttack({
      ai: { id: "nexus", name: "NEXUS-7", iron: 500, fuel: 500 },
      target: { parcelId: "pp-1", ownerId: h, ownerType: "player" }, ownedCount: 3, recoveredAt: null, aiInFlightTotal: 0,
    });
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0].slice(lines[0].indexOf("{")))).toMatchObject({ rule: "AFFILIATED_TARGET", faction: "NEXUS-7", target: "pp-1" });
    expect(beginShadowTurn(db, { now: Date.now(), aiPlayers: [], activeBattles: [], parcels: [] }, {})).toBeNull(); // flag off: nothing is created
  });
});
