import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { CommanderAvatar } from "@shared/schema";
// Imported lazily: ./db throws at import time without DATABASE_URL, which would fail the suite instead of skipping it.
import type { DbStorage } from "./db";

const databaseUrl = process.env.DATABASE_URL;
const legacyCommander: CommanderAvatar = {
  id: "",
  tier: "reaper",
  name: "Reaper #1",
  attackBonus: 33,
  defenseBonus: 5,
  specialAbility: "Annihilate",
  mintedAt: 1_797_000_000_000,
  totalKills: 4,
};

describe.skipIf(!databaseUrl)("Commander Genesis with disposable PostgreSQL", () => {
  let client: Client;
  let storage: DbStorage;
  let ownerId: string;
  let rivalId: string;
  let commanderId: string;

  beforeAll(async () => {
    client = new Client({ connectionString: databaseUrl });
    await client.connect();
    await client.query("CREATE TABLE players (id varchar(36) PRIMARY KEY, commanders jsonb NOT NULL DEFAULT '[]'::jsonb)");
    await client.query(readFileSync(new URL("../../migrations/0020_commander_genesis_profiles.sql", import.meta.url), "utf8"));

    ownerId = randomUUID();
    rivalId = randomUUID();
    commanderId = randomUUID();
    const commander = { ...legacyCommander, id: commanderId };
    await client.query("INSERT INTO players (id, commanders) VALUES ($1, $2::jsonb), ($3, '[]'::jsonb)", [ownerId, JSON.stringify([commander]), rivalId]);

    const { DbStorage: Db } = await import("./db");
    storage = new Db();
    vi.spyOn(storage, "initialize").mockResolvedValue(undefined);
  }, 30_000);

  afterAll(async () => {
    await client?.end();
  });

  it("keeps a legacy Commander unseeded until an owner begins Genesis", async () => {
    await expect(storage.getCommanderGenesis(ownerId, commanderId)).resolves.toBeNull();
    await expect(storage.beginCommanderGenesis(rivalId, commanderId, "sentinel")).rejects.toThrow("Commander not found");
  });

  it("serializes 20 concurrent requests into one durable profile", async () => {
    const doctrines = ["sentinel", "phantom", "reaper", "architect", "diplomat"];
    const results = await Promise.all(Array.from({ length: 20 }, (_, index) =>
      storage.beginCommanderGenesis(ownerId, commanderId, doctrines[index % doctrines.length]),
    ));

    expect(results.filter(result => result.created)).toHaveLength(1);
    expect(new Set(results.map(result => result.profile.dna.join(","))).size).toBe(1);
    expect(results.every(result => result.profile.dna.reduce((sum, value) => sum + value, 0) === 500)).toBe(true);
    expect(typeof results[0].profile.createdAt).toBe("number");
  }, 20_000);

  it("returns the first doctrine on duplicate requests and preserves legacy Commander fields", async () => {
    const first = await storage.getCommanderGenesis(ownerId, commanderId);
    const duplicate = await storage.beginCommanderGenesis(ownerId, commanderId, "diplomat");
    expect(duplicate.created).toBe(false);
    expect(duplicate.profile).toEqual(first);
    const commanderRow = (await client.query("SELECT commanders FROM players WHERE id = $1", [ownerId])).rows[0];
    expect(commanderRow.commanders[0]).toEqual({ ...legacyCommander, id: commanderId });
  });

  it("keeps private seed bytes out of the owner-facing profile and survives a new connection", async () => {
    const profile = await storage.getCommanderGenesis(ownerId, commanderId);
    const stored = (await client.query("SELECT private_seed FROM commander_genesis_profiles WHERE commander_id = $1", [commanderId])).rows[0];
    expect(typeof profile?.createdAt).toBe("number");
    expect(Buffer.from(stored.private_seed, "base64")).toHaveLength(32);
    expect(JSON.stringify(profile)).not.toContain(stored.private_seed);
    expect(JSON.stringify(profile)).not.toMatch(/privateSeed|\"seed\"/i);

    const reconnect = new Client({ connectionString: databaseUrl });
    await reconnect.connect();
    try {
      const row = (await reconnect.query("SELECT archetype, generator_version, dna, dna_hash FROM commander_genesis_profiles WHERE commander_id = $1", [commanderId])).rows[0];
      expect(row.dna_hash).toBe(profile?.dnaHash);
      expect(row.dna).toEqual(profile?.dna);
    } finally {
      await reconnect.end();
    }
  });

  it("rolls back a failed Genesis insert without leaving a profile row", async () => {
    const rollbackCommanderId = randomUUID();
    await client.query("UPDATE players SET commanders = commanders || $2::jsonb WHERE id = $1", [ownerId, JSON.stringify([{ ...legacyCommander, id: rollbackCommanderId }])]);
    await client.query(`CREATE FUNCTION reject_genesis_insert() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'intentional disposable test failure'; END;
    $$`);
    await client.query("CREATE TRIGGER reject_genesis_insert BEFORE INSERT ON commander_genesis_profiles FOR EACH ROW EXECUTE FUNCTION reject_genesis_insert()");
    try {
      await expect(storage.beginCommanderGenesis(ownerId, rollbackCommanderId, "architect")).rejects.toThrow("intentional disposable test failure");
      const count = (await client.query("SELECT count(*)::int AS n FROM commander_genesis_profiles WHERE commander_id = $1", [rollbackCommanderId])).rows[0].n;
      expect(count).toBe(0);
    } finally {
      await client.query("DROP TRIGGER IF EXISTS reject_genesis_insert ON commander_genesis_profiles");
      await client.query("DROP FUNCTION IF EXISTS reject_genesis_insert()");
    }
  });
});
