import { randomUUID } from "node:crypto";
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

  // Its own throwaway database: the shared test database already holds the full schema (and a real players table).
  const ownDatabase = `cgen_${randomUUID().slice(0, 8)}`;
  const ownUrl = () => { const u = new URL(databaseUrl!); u.pathname = `/${ownDatabase}`; return u.toString(); };

  beforeAll(async () => {
    const admin = new Client({ connectionString: databaseUrl });
    await admin.connect();
    await admin.query(`CREATE DATABASE ${admin.escapeIdentifier(ownDatabase)}`);
    await admin.end();
    process.env.DATABASE_URL = ownUrl();
    client = new Client({ connectionString: ownUrl() });
    await client.connect();
    // The real schema, built the way every local database is (baseline + migrations, including 0020).
    const { migrate } = await import("../../script/local/database");
    await migrate(ownUrl());

    ownerId = randomUUID();
    rivalId = randomUUID();
    commanderId = randomUUID();
    const commander = { ...legacyCommander, id: commanderId };
    await client.query("INSERT INTO players (id, name, commanders) VALUES ($1, 'Owner', $2::jsonb), ($3, 'Rival', '[]'::jsonb)", [ownerId, JSON.stringify([commander]), rivalId]);

    const { DbStorage: Db } = await import("./db");
    storage = new Db();
    vi.spyOn(storage, "initialize").mockResolvedValue(undefined);
  }, 30_000);

  afterAll(async () => {
    await client?.end();
    process.env.DATABASE_URL = databaseUrl;
    const admin = new Client({ connectionString: databaseUrl });
    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${admin.escapeIdentifier(ownDatabase)} WITH (FORCE)`);
    await admin.end();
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

    const reconnect = new Client({ connectionString: ownUrl() });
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

  describe("the free personal Commander", () => {
    it("serializes 20 concurrent namings into exactly one row and keeps the first name", async () => {
      const id = randomUUID();
      await client.query("INSERT INTO players (id, name, commanders) VALUES ($1, 'Player', '[]'::jsonb)", [id]);
      const results = await Promise.all(Array.from({ length: 20 }, (_, i) => storage.createPersonalCommander(id, `Name ${i + 10}`)));
      expect(results.filter(r => r.created)).toHaveLength(1);
      expect(new Set(results.map(r => r.commander.id)).size).toBe(1);
      expect(new Set(results.map(r => r.commander.name)).size).toBe(1);
      expect((await client.query("SELECT count(*)::int AS n FROM personal_commanders WHERE player_id = $1", [id])).rows[0].n).toBe(1);
    }, 20_000);

    it("persists across a new connection, renames in place, and is private to its account", async () => {
      const id = randomUUID(); const rival = randomUUID();
      await client.query("INSERT INTO players (id, name, commanders) VALUES ($1, 'Player', '[]'::jsonb), ($2, 'Rival', '[]'::jsonb)", [id, rival]);
      const made = (await storage.createPersonalCommander(id, "Ada Voss")).commander;
      const renamed = await storage.renamePersonalCommander(id, "Ada V.");
      expect(renamed.id).toBe(made.id);
      expect(renamed.renamedAt).not.toBeNull();
      expect(await storage.getPersonalCommander(rival)).toBeNull();
      await expect(storage.renamePersonalCommander(rival, "Nope")).rejects.toThrow(/not found/i);
      const reconnect = new Client({ connectionString: ownUrl() });
      await reconnect.connect();
      try {
        const row = (await reconnect.query("SELECT name FROM personal_commanders WHERE player_id = $1", [id])).rows[0];
        expect(row.name).toBe("Ada V.");
      } finally { await reconnect.end(); }
    });

    it("enforces name length in the database as well as the API", async () => {
      const id = randomUUID();
      await client.query("INSERT INTO players (id, name, commanders) VALUES ($1, 'Player', '[]'::jsonb)", [id]);
      await expect(client.query("INSERT INTO personal_commanders (id, player_id, name, created_at) VALUES ($1, $2, 'A', 1)", [randomUUID(), id])).rejects.toThrow();
    });

    it("keeps personal DNA and Officer DNA separate, and Officer DNA follows the asset on transfer", async () => {
      const prev = randomUUID(); const next = randomUUID(); const officerId = randomUUID();
      await client.query("INSERT INTO players (id, name, commanders) VALUES ($1, 'Prev', $2::jsonb), ($3, 'Next', '[]'::jsonb)", [prev, JSON.stringify([{ ...legacyCommander, id: officerId }]), next]);
      const prevPersonal = (await storage.createPersonalCommander(prev, "Mara Quinn")).commander;
      const nextPersonal = (await storage.createPersonalCommander(next, "Noor Hale")).commander;
      const personalDna = await storage.beginCommanderGenesis(prev, prevPersonal.id, "diplomat");
      const officerDna = await storage.beginCommanderGenesis(prev, officerId, "reaper");
      const kinds = (await client.query("SELECT commander_id, subject_kind FROM commander_genesis_profiles WHERE commander_id = ANY($1)", [[prevPersonal.id, officerId]])).rows;
      expect(Object.fromEntries(kinds.map(r => [r.commander_id, r.subject_kind]))).toEqual({ [prevPersonal.id]: "personal", [officerId]: "officer" });
      expect(personalDna.profile.dnaHash).not.toBe(officerDna.profile.dnaHash);
      // Another account can never read the personal Commander's DNA.
      await expect(storage.getCommanderGenesis(next, prevPersonal.id)).rejects.toThrow("Commander not found");

      // Transfer the Officer: it leaves one account's list and joins the other's.
      await client.query("UPDATE players SET commanders = '[]'::jsonb WHERE id = $1", [prev]);
      await client.query("UPDATE players SET commanders = $2::jsonb WHERE id = $1", [next, JSON.stringify([{ ...legacyCommander, id: officerId }])]);
      await expect(storage.getCommanderGenesis(prev, officerId)).rejects.toThrow("Commander not found");
      expect(await storage.getCommanderGenesis(next, officerId)).toEqual(officerDna.profile);
      // The personal Commanders never moved.
      expect((await storage.getPersonalCommander(prev))?.id).toBe(prevPersonal.id);
      expect((await storage.getPersonalCommander(next))?.id).toBe(nextPersonal.id);
      expect((await storage.getPersonalCommander(prev))?.archetype).toBe("diplomat");
      expect((await storage.getPersonalCommander(next))?.archetype).toBeNull();
      await expect(storage.getCommanderGenesis(next, prevPersonal.id)).rejects.toThrow("Commander not found");
    });
  });
});
