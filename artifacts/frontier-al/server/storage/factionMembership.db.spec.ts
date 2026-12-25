/**
 * Faction membership history on real Postgres, in a database this file creates and drops (verify's DB suite).
 * Proves: the migration's baseline backfill is exact and idempotent, history is append-only, every change is recorded
 * in the same transaction as the change (also under concurrency), and membership at a past time is answered exactly.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";

const BASE = process.env.DATABASE_URL;
const MIGRATION = path.join(__dirname, "../../migrations/0024_faction_membership_history.sql");
const DAY = 24 * 60 * 60 * 1000;

describe.skipIf(!BASE)("faction membership history (Postgres)", () => {
  const name = `fmh_${randomUUID().slice(0, 8)}`;
  const url = () => { const u = new URL(BASE!); u.pathname = `/${name}`; return u.toString(); };
  let fm: typeof import("./factionMembership");
  let pg: Client;

  beforeAll(async () => {
    const admin = new Client({ connectionString: BASE });
    await admin.connect();
    await admin.query(`CREATE DATABASE ${admin.escapeIdentifier(name)}`);
    await admin.end();
    const { migrate } = await import("../../script/local/database");
    await migrate(url());
    process.env.DATABASE_URL = url();
    pg = new Client({ connectionString: url() });
    await pg.connect();
    fm = await import("./factionMembership");
  }, 60_000);

  afterAll(async () => {
    await pg?.end();
    process.env.DATABASE_URL = BASE;
    const admin = new Client({ connectionString: BASE });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${admin.escapeIdentifier(name)} WITH (FORCE)`);
    await admin.end();
  });

  const player = async (o: { faction?: string | null; joinedAt?: number | null; isAi?: boolean } = {}) => {
    const id = randomUUID();
    await pg.query("INSERT INTO players (id, address, name, is_ai, player_faction_id, faction_joined_at) VALUES ($1, $1, $2, $3, $4, $5)",
      [id, `P-${id.slice(0, 4)}`, o.isAi ?? false, o.faction ?? null, o.joinedAt ?? null]);
    return id;
  };
  const rows = async (id: string) => (await pg.query("SELECT faction, previous_faction, kind, ts::bigint AS ts FROM faction_membership_history WHERE player_id = $1 ORDER BY ts, id", [id])).rows
    .map((r) => ({ faction: r.faction, previous: r.previous_faction, kind: r.kind, ts: Number(r.ts) }));

  it("backfills one baseline row per current human member at their join time, once, and never for AI or unaligned players", async () => {
    const member = await player({ faction: "NEXUS-7", joinedAt: 5_000 });
    const lone = await player();
    const ai = await player({ faction: "KRONOS", joinedAt: 1, isAi: true });
    const sql = readFileSync(MIGRATION, "utf8");
    await pg.query(sql);
    await pg.query(sql); // re-running the migration adds nothing
    expect(await rows(member)).toEqual([{ faction: "NEXUS-7", previous: null, kind: "baseline", ts: 5_000 }]);
    expect(await rows(lone)).toEqual([]);
    expect(await rows(ai)).toEqual([]);
    expect(await fm.membershipAtTime(member, 4_999)).toEqual({ known: false, faction: null });
    expect(await fm.membershipAtTime(member, 5_000)).toEqual({ known: true, faction: "NEXUS-7" });
  });

  it("records join, switch and leave in the same transaction as the change, and keeps the 24 h switch cooldown", async () => {
    const id = await player();
    const t0 = 1_000_000;
    expect(await fm.changeFaction(id, "NEXUS-7", t0)).toEqual({ ok: true, previousFaction: null, recorded: "join" });
    expect(await fm.changeFaction(id, "SPECTRE", t0 + DAY - 1)).toMatchObject({ ok: false, status: 400, error: "Faction switch cooldown active", cooldownEndsAt: t0 + DAY });
    expect(await fm.changeFaction(id, "SPECTRE", t0 + DAY)).toEqual({ ok: true, previousFaction: "NEXUS-7", recorded: "switch" });
    expect(await fm.changeFaction(id, "SPECTRE", t0 + DAY + 5)).toEqual({ ok: true, previousFaction: "SPECTRE", recorded: null }); // same faction: nothing to record
    expect(await fm.changeFaction(id, null, t0 + 2 * DAY)).toEqual({ ok: true, previousFaction: "SPECTRE", recorded: "leave" });
    expect(await fm.changeFaction(id, null, t0 + 3 * DAY)).toEqual({ ok: true, previousFaction: null, recorded: null });
    expect((await rows(id)).map((r) => [r.kind, r.previous, r.faction])).toEqual([["join", null, "NEXUS-7"], ["switch", "NEXUS-7", "SPECTRE"], ["leave", "SPECTRE", null]]);
    const cur = (await pg.query("SELECT player_faction_id, faction_joined_at FROM players WHERE id = $1", [id])).rows[0];
    expect(cur).toEqual({ player_faction_id: null, faction_joined_at: null });
    expect(await fm.membershipAtTime(id, t0 - 1)).toEqual({ known: false, faction: null });
    expect(await fm.membershipAtTime(id, t0 + DAY - 1)).toEqual({ known: true, faction: "NEXUS-7" });
    expect(await fm.membershipAtTime(id, t0 + DAY)).toEqual({ known: true, faction: "SPECTRE" });
    expect(await fm.membershipAtTime(id, t0 + 2 * DAY)).toEqual({ known: true, faction: null });
    expect((await fm.listMembershipHistory(id)).map((r) => r.kind)).toEqual(["join", "switch", "leave"]);
  });

  it("refuses AI players and unknown players without writing anything", async () => {
    const ai = await player({ isAi: true });
    expect(await fm.changeFaction(ai, "NEXUS-7", 1)).toEqual({ ok: false, status: 400, error: "AI players cannot join factions" });
    expect(await fm.changeFaction(randomUUID(), "NEXUS-7", 1)).toEqual({ ok: false, status: 404, error: "Player not found" });
    expect(await rows(ai)).toEqual([]);
  });

  it("is append-only: an UPDATE of a history row is refused by the database", async () => {
    const id = await player();
    await fm.changeFaction(id, "VANGUARD", 10);
    await expect(pg.query("UPDATE faction_membership_history SET faction = 'KRONOS' WHERE player_id = $1", [id])).rejects.toThrow(/append-only/);
    expect((await rows(id))[0].faction).toBe("VANGUARD");
  });

  it("keeps one unbroken chain under 20 concurrent changes: each row starts where the previous ended, and the last matches the player", async () => {
    const id = await player();
    const targets = ["NEXUS-7", "SPECTRE", null, "KRONOS", "VANGUARD"];
    await Promise.all(Array.from({ length: 20 }, (_, i) => fm.changeFaction(id, targets[i % targets.length], 10 * DAY + i * 2 * DAY)));
    const chain = await pg.query("SELECT faction, previous_faction FROM faction_membership_history WHERE player_id = $1 ORDER BY id", [id]);
    let prev: string | null = null;
    for (const r of chain.rows) { expect(r.previous_faction).toBe(prev); expect(r.faction).not.toBe(prev); prev = r.faction; }
    const cur = (await pg.query("SELECT player_faction_id FROM players WHERE id = $1", [id])).rows[0].player_faction_id;
    expect(prev).toBe(cur);
  });
});
