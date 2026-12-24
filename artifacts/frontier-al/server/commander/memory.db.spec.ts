/**
 * Commander memory on real Postgres, in a database this file creates and drops. Run with `pnpm run test:db:local`.
 * Proves: memories survive a new connection (restart), ingestion is idempotent under concurrency, only the current
 * objective can change, and one player's memories are never visible to another.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import type { MemoryDraft } from "@shared/commanderMemory";

const BASE = process.env.DATABASE_URL;

describe.skipIf(!BASE)("Commander memory (Postgres)", () => {
  const name = `cmem_${randomUUID().slice(0, 8)}`;
  const url = () => { const u = new URL(BASE!); u.pathname = `/${name}`; return u.toString(); };
  let mem: typeof import("./memory");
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
    mem = await import("./memory");
  }, 60_000);

  afterAll(async () => {
    await pg?.end();
    process.env.DATABASE_URL = BASE;
    const admin = new Client({ connectionString: BASE });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${admin.escapeIdentifier(name)} WITH (FORCE)`);
    await admin.end();
  });

  const player = async () => {
    const id = randomUUID();
    await pg.query("INSERT INTO players (id, address, name) VALUES ($1, $1, $2)", [id, `P-${id.slice(0, 4)}`]);
    return id;
  };
  const draft = (key: string, title = key, kind: MemoryDraft["kind"] = "battle"): MemoryDraft =>
    ({ kind, key, occurredAt: 1_000, title, body: `${title}.`, refs: { plotIds: [1] }, importance: 2 });

  it("records memories once, even when the same ingestion runs ten times at once", async () => {
    const id = await player();
    const drafts = [draft("naming", "You named me Vesper", "naming"), draft("first_settlement", "Our first settlement", "first_settlement"), draft("battle:p1:5")];
    const added = await Promise.all(Array.from({ length: 10 }, () => mem.recordMemories(id, drafts)));
    expect(added.reduce((a, b) => a + b, 0)).toBe(3);
    expect(await mem.countMemories(id)).toBe(3);
  });

  it("survives a new connection, as after a server restart", async () => {
    const id = await player();
    await mem.recordMemories(id, [draft("battle:p9:1", "We held Plot #9")]);
    const fresh = new Client({ connectionString: url() });
    await fresh.connect();
    try {
      const { rows } = await fresh.query("SELECT title, kind FROM commander_memories WHERE player_id = $1", [id]);
      expect(rows).toEqual([{ title: "We held Plot #9", kind: "battle" }]);
    } finally { await fresh.end(); }
  });

  it("never rewrites history, but lets the current objective move on", async () => {
    const id = await player();
    await mem.recordMemories(id, [draft("battle:p2:1", "Original"), draft("objective", "Build a Mine", "objective")]);
    await mem.recordMemories(id, [draft("battle:p2:1", "Rewritten"), draft("objective", "Build a Headquarters", "objective")]);
    const titles = (await mem.listMemories(id)).map((m) => m.title).sort();
    expect(titles).toEqual(["Build a Headquarters", "Original"]);
  });

  it("keeps each player's memories private to that player", async () => {
    const a = await player();
    const b = await player();
    await mem.recordMemories(a, [draft("naming", "You named me Ada", "naming")]);
    await mem.recordMemories(b, [draft("naming", "You named me Bo", "naming")]);
    expect((await mem.listMemories(a)).map((m) => m.title)).toEqual(["You named me Ada"]);
    expect((await mem.listMemories(b)).map((m) => m.title)).toEqual(["You named me Bo"]);
  });

  it("rejects an unknown kind or importance at the database, and removes a player's memories with the player", async () => {
    const id = await player();
    await expect(pg.query(
      "INSERT INTO commander_memories (id, player_id, kind, memory_key, occurred_at, title, body, recorded_at) VALUES ($1,$2,'gossip','k',1,'t','b',1)",
      [randomUUID(), id],
    )).rejects.toThrow(/commander_memories_kind_check/);
    await expect(pg.query(
      "INSERT INTO commander_memories (id, player_id, kind, memory_key, occurred_at, title, body, importance, recorded_at) VALUES ($1,$2,'battle','k2',1,'t','b',9,1)",
      [randomUUID(), id],
    )).rejects.toThrow(/commander_memories_importance_check/);
    await mem.recordMemories(id, [draft("battle:x:1")]);
    await pg.query("DELETE FROM players WHERE id = $1", [id]);
    expect(await mem.countMemories(id)).toBe(0);
  });
});
