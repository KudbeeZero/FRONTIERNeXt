/**
 * AI-01: one authorization path and an atomic launch for AI attacks (behind AI_LAUNCH_ATOMIC, default off).
 *
 * Real Postgres, in a database this file creates and drops. `deployAttack(action, aiLaunch)` is driven directly for the
 * transaction properties, and the real engine (`DbStorage.runAITurn`) for the authorization path. Every cap number is read
 * from MILITARY_POLICY, never typed here.
 *
 * Run with `corepack pnpm run test:db:local server/storage/ai-launch-atomicity.db.spec.ts`.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { Pool, Client } from "pg";
import { MILITARY_POLICY } from "@shared/aiGovernance";
import { AI_LAUNCH_ADVISORY_KEY } from "../engine/ai/atomicLaunch";

const BASE = process.env.DATABASE_URL;
const MIN = 60_000;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe.skipIf(!BASE)("AI-01 atomic AI launch (Postgres)", () => {
  const name = `ai01_${randomUUID().slice(0, 8)}`;
  let storage: any;
  let engine: typeof import("./ai-engine");
  let db: any;
  let s: any;
  let pool: Pool;
  let plot = 0;
  const url = (database: string) => { const u = new URL(BASE!); u.pathname = `/${database}`; return u.toString(); };

  beforeAll(async () => {
    const admin = new Client({ connectionString: BASE });
    await admin.connect();
    await admin.query(`CREATE DATABASE ${admin.escapeIdentifier(name)}`);
    await admin.end();
    const { migrate } = await import("../../script/local/database");
    await migrate(url(name));
    process.env.DATABASE_URL = url(name);
    pool = new Pool({ connectionString: url(name), max: 30 });
    await pool.query("INSERT INTO game_meta (id, initialized, current_turn, last_update_ts) VALUES (1, true, 1, 0)");
    const { DbStorage } = await import("./db");
    ({ db } = await import("../db"));
    s = await import("../db-schema");
    engine = await import("./ai-engine");
    storage = new DbStorage();
    await storage.initialize();
  }, 60_000);

  afterAll(async () => {
    process.env.DATABASE_URL = BASE;
    await pool?.end();
    const admin = new Client({ connectionString: BASE });
    await admin.connect();
    await admin.query(`DROP DATABASE ${admin.escapeIdentifier(name)} WITH (FORCE)`);
    await admin.end();
  });

  beforeEach(async () => {
    process.env.AI_ENABLED = "true";
    engine.resetAiMemory();
    for (const t of ["battles", "game_events", "parcels", "players"]) await pool.query(`DELETE FROM ${t}`);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    delete process.env.AI_ENABLED;
    delete process.env.AI_LAUNCH_ATOMIC;
    delete process.env.AI_HUMAN_PROTECTION;
  });

  // ── fixtures ────────────────────────────────────────────────────────────────

  async function aiPlayer(id: string, extra: Record<string, unknown> = {}) {
    await db.insert(s.players).values({ id, address: id, name: id.toUpperCase(), isAi: true, aiBehavior: "raider", iron: 100_000, fuel: 100_000, ...extra });
    return id;
  }
  async function parcel(ownerId: string | null, ownerType: string | null, lat: number, lng: number, extra: Record<string, unknown> = {}) {
    const id = randomUUID();
    plot += 1;
    await db.insert(s.parcels).values({ id, plotId: plot, lat, lng, biome: "plains", richness: 50, defenseLevel: 1, ownerId, ownerType, lastAscendClaimTs: Date.now(), ...extra });
    return id;
  }
  /** `n` targets owned by one human, spread out so the engine's range checks do not matter for direct calls. */
  async function targets(n: number, owner = "victim") {
    if (!(await pool.query("SELECT 1 FROM players WHERE id = $1", [owner])).rowCount) {
      await db.insert(s.players).values({ id: owner, address: owner, name: owner.toUpperCase() });
    }
    const ids: string[] = [];
    for (let i = 0; i < n; i++) ids.push(await parcel(owner, "player", 30 + i * 0.5, 30));
    return ids;
  }
  const action = (attackerId: string, targetParcelId: string) =>
    ({ attackerId, targetParcelId, troopsCommitted: 1, resourcesBurned: { iron: 30, fuel: 20 } });
  const launchOpts = (extra: Record<string, unknown> = {}) => ({ operationId: randomUUID(), cooldownMs: MIN, ...extra });
  const count = async (sql: string, args: unknown[] = []) => Number((await pool.query(sql, args)).rows[0].count);
  const battlesBy = (attackerId: string) => count("SELECT count(*) FROM battles WHERE attacker_id = $1", [attackerId]);
  const cooldownOf = async (id: string) => Number((await pool.query("SELECT attack_cooldown_until AS c FROM players WHERE id = $1", [id])).rows[0].c ?? 0);
  const ironOf = async (id: string) => Number((await pool.query("SELECT iron FROM players WHERE id = $1", [id])).rows[0].iron);

  /** A trigger that makes every battle insert hold its transaction open for `ms`, widening any race window. */
  async function slowBattleInserts(ms: number) {
    await pool.query(`CREATE OR REPLACE FUNCTION slow_battle() RETURNS trigger AS $$ BEGIN PERFORM pg_sleep(${ms / 1000}); RETURN NEW; END $$ LANGUAGE plpgsql`);
    await pool.query("DROP TRIGGER IF EXISTS slow_battle_t ON battles");
    await pool.query("CREATE TRIGGER slow_battle_t BEFORE INSERT ON battles FOR EACH ROW EXECUTE FUNCTION slow_battle()");
  }
  const stopSlowing = () => pool.query("DROP TRIGGER IF EXISTS slow_battle_t ON battles");

  // ── 1. the cooldown is checked and written inside the transaction ───────────

  describe("cooldown inside the transaction", () => {
    it("A: the cooldown is read from the locked row, not from a snapshot: a future cooldown refuses the launch", async () => {
      process.env.AI_LAUNCH_ATOMIC = "true";
      const ai = await aiPlayer("vanguard", { attackCooldownUntil: Date.now() + 5 * MIN });
      const [t] = await targets(1);
      const ironBefore = await ironOf(ai);
      await expect(storage.deployAttack(action(ai, t), launchOpts())).rejects.toThrow(/cooldown/i);
      expect(await battlesBy(ai)).toBe(0);
      expect(await ironOf(ai)).toBe(ironBefore); // nothing debited
    });

    it("B: a launch writes attack_cooldown_until = now + cooldownMs in the same commit", async () => {
      process.env.AI_LAUNCH_ATOMIC = "true";
      const ai = await aiPlayer("vanguard");
      const [t] = await targets(1);
      const t0 = Date.now();
      await storage.deployAttack(action(ai, t), launchOpts({ cooldownMs: 10 * MIN }));
      const c = await cooldownOf(ai);
      expect(c).toBeGreaterThanOrEqual(t0 + 10 * MIN);
      expect(c).toBeLessThanOrEqual(Date.now() + 10 * MIN);
    });

    it("B2: all or nothing: a failure after the debit leaves no battle, no cooldown, no debit and the parcel free", async () => {
      process.env.AI_LAUNCH_ATOMIC = "true";
      const ai = await aiPlayer("boom"); // its name makes the launch event fail, after the battle and the debit were written
      const [t] = await targets(1);
      await pool.query(`CREATE OR REPLACE FUNCTION boom_event() RETURNS trigger AS $$ BEGIN IF NEW.description LIKE 'BOOM%' THEN RAISE EXCEPTION 'injected failure'; END IF; RETURN NEW; END $$ LANGUAGE plpgsql`);
      await pool.query("CREATE TRIGGER boom_event_t BEFORE INSERT ON game_events FOR EACH ROW EXECUTE FUNCTION boom_event()");
      try {
        await expect(storage.deployAttack(action(ai, t), launchOpts())).rejects.toThrow(/injected failure/);
      } finally {
        await pool.query("DROP TRIGGER IF EXISTS boom_event_t ON game_events");
      }
      expect(await battlesBy(ai)).toBe(0);
      expect(await cooldownOf(ai)).toBe(0);
      expect(await ironOf(ai)).toBe(100_000);
      expect((await pool.query("SELECT active_battle_id FROM parcels WHERE id = $1", [t])).rows[0].active_battle_id).toBeNull();
    });

    it("C: a refusal does not consume the cooldown window", async () => {
      process.env.AI_LAUNCH_ATOMIC = "true";
      const ai = await aiPlayer("vanguard");
      const [t1, t2] = await targets(2);
      await storage.deployAttack(action(ai, t1), launchOpts());
      const after = await cooldownOf(ai);
      // Resolve the first battle so only the cooldown can refuse; the refusal must leave the stored value alone.
      await pool.query("UPDATE battles SET status = 'resolved' WHERE attacker_id = $1", [ai]);
      await expect(storage.deployAttack(action(ai, t2), launchOpts())).rejects.toThrow(/cooldown/i);
      expect(await cooldownOf(ai)).toBe(after);
    });

    it("restart: a new storage instance still sees the committed cooldown and replays the committed operation (no reset, no duplicate)", async () => {
      process.env.AI_LAUNCH_ATOMIC = "true";
      const ai = await aiPlayer("vanguard");
      const [t1, t2] = await targets(2);
      const opts = launchOpts();
      const first = await storage.deployAttack(action(ai, t1), opts);
      await pool.query("UPDATE battles SET status = 'resolved' WHERE attacker_id = $1", [ai]); // only the cooldown can refuse now
      const { DbStorage } = await import("./db");
      const afterRestart = new DbStorage(); // no in-memory state carried over
      await afterRestart.initialize();
      await expect(afterRestart.deployAttack(action(ai, t2), launchOpts())).rejects.toThrow(/cooldown/i);
      const replay = await afterRestart.deployAttack(action(ai, t1), opts);
      expect(replay.id).toBe(first.id);
      expect(await battlesBy(ai)).toBe(1);
      expect(await ironOf(ai)).toBe(100_000 - 30);
    });

    it("D: a stale read cannot slip through: a cooldown committed while the launch waits for the row lock refuses it", async () => {
      process.env.AI_LAUNCH_ATOMIC = "true";
      const ai = await aiPlayer("vanguard");
      const [t] = await targets(1);
      const holder = await pool.connect();
      try {
        await holder.query("BEGIN");
        await holder.query("SELECT id FROM players WHERE id = $1 FOR UPDATE", [ai]);
        const launch = storage.deployAttack(action(ai, t), launchOpts()).then(() => "launched", (e: Error) => e.message);
        await wait(300); // the launch is now blocked on the row lock, having seen a free cooldown if it had read early
        await holder.query("UPDATE players SET attack_cooldown_until = $1 WHERE id = $2", [Date.now() + 5 * MIN, ai]);
        await holder.query("COMMIT");
        expect(await launch).toMatch(/cooldown/i);
      } finally {
        await holder.query("ROLLBACK").catch(() => {}); // never hand an open transaction back to the pool
        holder.release();
      }
      expect(await battlesBy(ai)).toBe(0);
    });
  });

  // ── 2. caps under one advisory lock ─────────────────────────────────────────

  describe("in-flight caps", () => {
    it("20-WAY: 20 parallel launches for one faction produce exactly the faction cap, never more", async () => {
      process.env.AI_LAUNCH_ATOMIC = "true";
      await slowBattleInserts(40);
      try {
        const ai = await aiPlayer("vanguard");
        const ts = await targets(20);
        const results = await Promise.allSettled(ts.map((t) => storage.deployAttack(action(ai, t), launchOpts())));
        const launched = results.filter((r) => r.status === "fulfilled").length;
        expect(launched).toBe(MILITARY_POLICY.maxInFlightPerFaction);
        expect(await count("SELECT count(*) FROM battles WHERE attacker_id = $1 AND status = 'pending'", [ai])).toBe(MILITARY_POLICY.maxInFlightPerFaction);
        // One debit per launch, and the cooldown was set once.
        expect(await ironOf(ai)).toBe(100_000 - 30 * MILITARY_POLICY.maxInFlightPerFaction);
        expect(await cooldownOf(ai)).toBeGreaterThan(Date.now());
      } finally {
        await stopSlowing();
      }
    }, 60_000);

    it("a faction with an attack already in flight cannot launch another, even with its cooldown free", async () => {
      process.env.AI_LAUNCH_ATOMIC = "true";
      const ai = await aiPlayer("vanguard"); // attack_cooldown_until is 0: only the in-flight cap can refuse
      const [t] = await targets(1);
      const [filler] = await targets(1, "filler-target");
      await pool.query(
        "INSERT INTO battles (id, attacker_id, defender_id, target_parcel_id, attacker_power, defender_power, troops_committed, resources_burned, start_ts, resolve_ts, status) VALUES ($1,$2,'x',$3,1,1,1,'{\"iron\":30,\"fuel\":20}',$4,$5,'pending')",
        [randomUUID(), ai, filler, Date.now(), Date.now() + 10 * MIN],
      );
      await expect(storage.deployAttack(action(ai, t), launchOpts())).rejects.toThrow(/FACTION_IN_FLIGHT_CAP/);
      expect(await battlesBy(ai)).toBe(MILITARY_POLICY.maxInFlightPerFaction); // only the seeded one
      expect(await cooldownOf(ai)).toBe(0); // a refusal does not consume the cooldown
    });

    it("a battle left pending past its resolve time does not hold a slot (the engine's own view of in flight)", async () => {
      process.env.AI_LAUNCH_ATOMIC = "true";
      const ai = await aiPlayer("vanguard");
      const [t] = await targets(1);
      const [filler] = await targets(1, "filler-target");
      await pool.query(
        "INSERT INTO battles (id, attacker_id, defender_id, target_parcel_id, attacker_power, defender_power, troops_committed, resources_burned, start_ts, resolve_ts, status) VALUES ($1,$2,'x',$3,1,1,1,'{\"iron\":30,\"fuel\":20}',$4,$5,'pending')",
        [randomUUID(), ai, filler, Date.now() - 20 * MIN, Date.now() - 10 * MIN], // overdue by 10 min: a lagging resolver
      );
      const b = await storage.deployAttack(action(ai, t), launchOpts());
      expect(b.attackerId).toBe(ai);
    });

    it("global cap: concurrent launches from different factions never push the total past maxInFlightGlobal", async () => {
      process.env.AI_LAUNCH_ATOMIC = "true";
      const slots = 4;
      const filled = MILITARY_POLICY.maxInFlightGlobal - slots;
      // `filled` factions already have one battle in flight each.
      const [filler] = await targets(1, "filler-target");
      for (let i = 0; i < filled; i++) {
        const f = await aiPlayer(`filler${i}`);
        await pool.query(
          "INSERT INTO battles (id, attacker_id, defender_id, target_parcel_id, attacker_power, defender_power, troops_committed, resources_burned, start_ts, resolve_ts, status) VALUES ($1,$2,'x',$3,1,1,1,'{\"iron\":30,\"fuel\":20}',$4,$5,'pending')",
          [randomUUID(), f, filler, Date.now(), Date.now() + 10 * MIN],
        );
      }
      await slowBattleInserts(40);
      try {
        const racers: string[] = [];
        for (let i = 0; i < 10; i++) racers.push(await aiPlayer(`racer${i}`));
        const ts = await targets(10);
        const results = await Promise.allSettled(racers.map((r, i) => storage.deployAttack(action(r, ts[i]), launchOpts())));
        expect(results.filter((r) => r.status === "fulfilled").length).toBe(slots);
        expect(await count("SELECT count(*) FROM battles b JOIN players p ON p.id = b.attacker_id WHERE p.is_ai AND b.status = 'pending'")).toBe(MILITARY_POLICY.maxInFlightGlobal);
      } finally {
        await stopSlowing();
      }
    }, 60_000);

    it("an AI launch waits for the launch lock, and a human attack does not", async () => {
      process.env.AI_LAUNCH_ATOMIC = "true";
      const ai = await aiPlayer("vanguard");
      const [t1, t2] = await targets(2);
      const human = "hq";
      await db.insert(s.players).values({
        id: human, address: human, name: "HQ", iron: 1000, fuel: 1000,
        commanders: [{ id: "c1", tier: "sentinel", attackBonus: 0, lockedUntil: 0, name: "C", totalKills: 0 }],
      });
      const holder = await pool.connect();
      try {
        await holder.query("BEGIN");
        await holder.query("SELECT pg_advisory_xact_lock($1)", [AI_LAUNCH_ADVISORY_KEY]);
        let aiDone = false;
        const aiLaunch = storage.deployAttack(action(ai, t1), launchOpts()).then(() => { aiDone = true; });
        const humanBattle = await storage.deployAttack(action(human, t2)); // not blocked by the AI lock
        expect(humanBattle.attackerId).toBe(human);
        await wait(300);
        expect(aiDone).toBe(false); // still waiting for the lock
        await holder.query("COMMIT");
        await aiLaunch;
        expect(aiDone).toBe(true);
      } finally {
        await holder.query("ROLLBACK").catch(() => {}); // never hand an open transaction back to the pool
        holder.release();
      }
    }, 30_000);
  });

  // ── lock order ─────────────────────────────────────────────────────────────

  describe("lock order", () => {
    it("an AI launch holds the launch lock while it is still waiting for the attacker's row (lock first, then rows)", async () => {
      process.env.AI_LAUNCH_ATOMIC = "true";
      const ai = await aiPlayer("vanguard");
      const [t] = await targets(1);
      const holder = await pool.connect();
      try {
        await holder.query("BEGIN");
        await holder.query("SELECT id FROM players WHERE id = $1 FOR UPDATE", [ai]);
        const launch = storage.deployAttack(action(ai, t), launchOpts()).then(() => "launched", (e: Error) => e.message);
        // Poll (no fixed sleep): one backend that HOLDS the launch advisory lock and is WAITING on a row lock.
        // Lock first, then rows: that is the only order in which both are true at once. If the launch took the
        // row first (the mutant), it would sit on the row and never reach the advisory lock, so this times out.
        const probe =
          "SELECT count(*)::int AS n FROM pg_locks a JOIN pg_locks w ON w.pid = a.pid " +
          "WHERE a.locktype = 'advisory' AND a.granted AND ((a.classid::bigint << 32) | a.objid::bigint) = $1::bigint " +
          "AND NOT w.granted AND w.locktype IN ('transactionid', 'tuple')";
        const deadline = Date.now() + 10_000;
        let seen = 0;
        while (Date.now() < deadline) {
          seen = (await pool.query(probe, [AI_LAUNCH_ADVISORY_KEY])).rows[0].n;
          if (seen > 0) break;
          await wait(25);
        }
        expect(seen).toBeGreaterThan(0);
        await holder.query("COMMIT");
        expect(await launch).toBe("launched");
      } finally {
        await holder.query("ROLLBACK").catch(() => {});
        holder.release();
      }
    });

    it("cross-faction launches (each faction attacks another's plots, in a ring) never deadlock and every refusal is clean", async () => {
      process.env.AI_LAUNCH_ATOMIC = "true";
      await slowBattleInserts(30);
      try {
        const n = 6;
        const ids: string[] = [];
        const plots: string[][] = [];
        for (let i = 0; i < n; i++) {
          ids.push(await aiPlayer(`ring${i}`));
          plots.push([await parcel(ids[i], "ai", 40 + i, 40), await parcel(ids[i], "ai", 40 + i, 41), await parcel(ids[i], "ai", 40 + i, 42)]);
        }
        const calls: Promise<unknown>[] = [];
        for (let i = 0; i < n; i++) for (const t of plots[(i + 1) % n]) calls.push(storage.deployAttack(action(ids[i], t), launchOpts()));
        const results = await Promise.allSettled(calls);
        const errors = results.filter((r): r is PromiseRejectedResult => r.status === "rejected").map((r) => String(r.reason?.message ?? r.reason));
        const code = (r: PromiseRejectedResult) => (r.reason as { code?: string; cause?: { code?: string } })?.code ?? (r.reason as { cause?: { code?: string } })?.cause?.code;
        const rejected = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
        expect(rejected.filter((r) => code(r) === "40P01")).toHaveLength(0);
        expect(errors.filter((m) => /deadlock/i.test(m))).toHaveLength(0);
        // Every non-launch is a clean refusal, not a thrown surprise.
        expect(errors.filter((m) => !/^AI launch refused: |already under attack/.test(m))).toEqual([]);
        // One launch per faction (the per-faction cap), and the world total is within its cap.
        expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(n);
        expect(await count("SELECT count(*) FROM battles WHERE status = 'pending'")).toBe(n);
      } finally {
        await stopSlowing();
      }
    }, 60_000);
  });

  // ── 3. one battle per operation id ──────────────────────────────────────────

  describe("operation id", () => {
    it("the same operation id twice in parallel gives one battle, one debit and the same battle back", async () => {
      process.env.AI_LAUNCH_ATOMIC = "true";
      await slowBattleInserts(40);
      try {
        const ai = await aiPlayer("vanguard");
        const [t] = await targets(1);
        const opts = launchOpts();
        const [a, b] = await Promise.all([storage.deployAttack(action(ai, t), opts), storage.deployAttack(action(ai, t), opts)]);
        expect(a.id).toBe(opts.operationId);
        expect(b.id).toBe(a.id);
        expect(await battlesBy(ai)).toBe(1);
        expect(await ironOf(ai)).toBe(100_000 - 30);
        expect(await count("SELECT count(*) FROM game_events WHERE battle_id = $1", [a.id])).toBe(1);
      } finally {
        await stopSlowing();
      }
    });

    it("a retry after the first launch committed replays it: no second battle, debit, event or cooldown write", async () => {
      process.env.AI_LAUNCH_ATOMIC = "true";
      const ai = await aiPlayer("vanguard");
      const [t] = await targets(1);
      const opts = launchOpts();
      const first = await storage.deployAttack(action(ai, t), opts);
      const cooldown = await cooldownOf(ai);
      const again = await storage.deployAttack(action(ai, t), opts);
      expect(again.id).toBe(first.id);
      expect(await battlesBy(ai)).toBe(1);
      expect(await ironOf(ai)).toBe(100_000 - 30);
      expect(await cooldownOf(ai)).toBe(cooldown);
    });

    it("an operation id that already names another faction's battle is refused", async () => {
      process.env.AI_LAUNCH_ATOMIC = "true";
      const a = await aiPlayer("vanguard");
      const b = await aiPlayer("kronos");
      const [t1, t2] = await targets(2);
      const opts = launchOpts();
      await storage.deployAttack(action(a, t1), opts);
      await expect(storage.deployAttack(action(b, t2), opts)).rejects.toThrow(/operation/i);
      expect(await battlesBy(b)).toBe(0);
    });

    it("an operation id reused for a different target is refused, not replayed as a success", async () => {
      process.env.AI_LAUNCH_ATOMIC = "true";
      const ai = await aiPlayer("vanguard");
      const [t1, t2] = await targets(2);
      const opts = launchOpts();
      await storage.deployAttack(action(ai, t1), opts);
      await expect(storage.deployAttack(action(ai, t2), opts)).rejects.toThrow(/another target/i);
      expect(await battlesBy(ai)).toBe(1);
    });
  });

  // ── 4. the bypass is closed, only when the flag is on ───────────────────────

  describe("the AI bypass in deployAttack", () => {
    it("flag on: an AI attacker without launch options is refused", async () => {
      process.env.AI_LAUNCH_ATOMIC = "true";
      const ai = await aiPlayer("vanguard");
      const [t] = await targets(1);
      await expect(storage.deployAttack(action(ai, t))).rejects.toThrow(/launch options/i);
      expect(await battlesBy(ai)).toBe(0);
    });

    it("flag on: launch options on a human attacker are refused (they are server-only)", async () => {
      process.env.AI_LAUNCH_ATOMIC = "true";
      const human = "hq";
      await db.insert(s.players).values({ id: human, address: human, name: "HQ", iron: 1000, fuel: 1000, commanders: [{ id: "c1", tier: "sentinel", attackBonus: 0, lockedUntil: 0, name: "C", totalKills: 0 }] });
      const [t] = await targets(1);
      await expect(storage.deployAttack(action(human, t), launchOpts())).rejects.toThrow(/launch options/i);
      expect(await battlesBy(human)).toBe(0);
    });

    it("flag off: main's behaviour. The AI skips the cooldown, writes none, and launches without a cap (so the flag is what closes it)", async () => {
      const ai = await aiPlayer("vanguard", { attackCooldownUntil: Date.now() + 5 * MIN });
      await slowBattleInserts(20);
      try {
        const ts = await targets(20);
        const opts = ts.map(() => launchOpts());
        const results = await Promise.allSettled(ts.map((t, i) => storage.deployAttack(action(ai, t), opts[i])));
        expect(results.filter((r) => r.status === "fulfilled").length).toBe(20);
        expect(await battlesBy(ai)).toBe(20);
        expect(await cooldownOf(ai)).toBeLessThan(Date.now() + 6 * MIN); // untouched by deployAttack (still the seeded value)
        // Off means off: the operation id is not used as the battle id.
        expect(await count("SELECT count(*) FROM battles WHERE id = ANY($1)", [opts.map((o) => o.operationId)])).toBe(0);
      } finally {
        await stopSlowing();
      }
    }, 60_000);

    it("a human's attack rules are unchanged with the flag on: the post-loss cooldown and the commander cap still apply", async () => {
      process.env.AI_LAUNCH_ATOMIC = "true";
      const human = "hq";
      await db.insert(s.players).values({
        id: human, address: human, name: "HQ", iron: 1000, fuel: 1000, attackCooldownUntil: Date.now() + 5 * MIN,
        commanders: [{ id: "c1", tier: "sentinel", attackBonus: 0, lockedUntil: 0, name: "C", totalKills: 0 }],
      });
      const [t1, t2] = await targets(2);
      await expect(storage.deployAttack(action(human, t1))).rejects.toThrow(/cooldown/i);
      await pool.query("UPDATE players SET attack_cooldown_until = 0 WHERE id = $1", [human]);
      const first = await storage.deployAttack(action(human, t1));
      expect(first.attackerId).toBe(human);
      await expect(storage.deployAttack(action(human, t2))).rejects.toThrow(/Attack limit reached/);
    });
  });

  // ── 5. the engine: every AI attack is authorized, then launched atomically ──

  describe("the engine (runAITurn)", () => {
    /** VANGUARD (raider) beside KRONOS's three plots. KRONOS is poor, so it does not act. */
    async function scene() {
      await aiPlayer("vanguard", { iron: 500, fuel: 500 });
      await aiPlayer("kronos", { aiBehavior: "defensive", iron: 0, fuel: 0 });
      await parcel("vanguard", "ai", 10, 10);
      await parcel("vanguard", "ai", 10.01, 10);
      const k1 = await parcel("kronos", "ai", 10.05, 10);
      await parcel("kronos", "ai", 10.06, 10);
      await parcel("kronos", "ai", 10.07, 10);
      return { k1 };
    }
    const randomActs = () => vi.spyOn(Math, "random").mockReturnValue(0);

    it("flag on: the launch carries server-only options and the engine writes no cooldown of its own", async () => {
      process.env.AI_LAUNCH_ATOMIC = "true";
      randomActs();
      await scene();
      const spy = vi.spyOn(storage, "deployAttack");
      const t0 = Date.now();
      await storage.runAITurn();
      expect(spy).toHaveBeenCalledTimes(1);
      const [, opts] = spy.mock.calls[0] as [unknown, { operationId: string; cooldownMs: number }];
      expect(opts.operationId).toMatch(/^[0-9a-f-]{36}$/);
      expect(opts.cooldownMs).toBe(engine.AI_ATTACK_COOLDOWN_MS);
      expect(await battlesBy("vanguard")).toBe(1);
      expect(await count("SELECT count(*) FROM battles WHERE id = $1", [opts.operationId])).toBe(1); // the operation id is the battle id
      expect(await cooldownOf("vanguard")).toBeGreaterThanOrEqual(t0 + engine.AI_ATTACK_COOLDOWN_MS);
    });

    it("flag off: identical to main: no launch options, and the engine writes the cooldown after the deploy", async () => {
      randomActs();
      await scene();
      const spy = vi.spyOn(storage, "deployAttack");
      await storage.runAITurn();
      expect(spy).toHaveBeenCalledTimes(1);
      expect(spy.mock.calls[0]).toHaveLength(1);
      expect(await battlesBy("vanguard")).toBe(1);
      expect(await cooldownOf("vanguard")).toBeGreaterThan(Date.now());
    });

    it("flag on: a refusing verdict means no deploy (the faction already has an attack in flight)", async () => {
      process.env.AI_LAUNCH_ATOMIC = "true";
      randomActs();
      const { k1 } = await scene();
      // An unresolved VANGUARD attack on a different KRONOS plot: the faction is at its in-flight cap.
      const other = (await pool.query("SELECT id FROM parcels WHERE owner_id = 'kronos' AND id <> $1 LIMIT 1", [k1])).rows[0].id;
      const bid = randomUUID();
      await pool.query(
        "INSERT INTO battles (id, attacker_id, defender_id, target_parcel_id, attacker_power, defender_power, troops_committed, resources_burned, start_ts, resolve_ts, status) VALUES ($1,'vanguard','kronos',$2,1,1,1,'{\"iron\":30,\"fuel\":20}',$3,$4,'pending')",
        [bid, other, Date.now(), Date.now() + 10 * MIN],
      );
      await pool.query("UPDATE parcels SET active_battle_id = $1 WHERE id = $2", [bid, other]);
      const spy = vi.spyOn(storage, "deployAttack");
      await storage.runAITurn();
      expect(spy).not.toHaveBeenCalled();
      expect(await battlesBy("vanguard")).toBe(1); // only the seeded one
    });

    it("flag off: the same position still launches (main has no per-faction cap)", async () => {
      randomActs();
      const { k1 } = await scene();
      const other = (await pool.query("SELECT id FROM parcels WHERE owner_id = 'kronos' AND id <> $1 LIMIT 1", [k1])).rows[0].id;
      const bid = randomUUID();
      await pool.query(
        "INSERT INTO battles (id, attacker_id, defender_id, target_parcel_id, attacker_power, defender_power, troops_committed, resources_burned, start_ts, resolve_ts, status) VALUES ($1,'vanguard','kronos',$2,1,1,1,'{\"iron\":30,\"fuel\":20}',$3,$4,'pending')",
        [bid, other, Date.now(), Date.now() + 10 * MIN],
      );
      await pool.query("UPDATE parcels SET active_battle_id = $1 WHERE id = $2", [bid, other]);
      const spy = vi.spyOn(storage, "deployAttack");
      await storage.runAITurn();
      expect(spy).toHaveBeenCalledTimes(1);
    });

    it("flag on with AI_HUMAN_PROTECTION: a refused human target makes no launch and does not consume the cooldown", async () => {
      process.env.AI_LAUNCH_ATOMIC = "true";
      process.env.AI_HUMAN_PROTECTION = "true";
      randomActs();
      await aiPlayer("vanguard", { iron: 500, fuel: 500 });
      await parcel("vanguard", "ai", 10, 10);
      await parcel("vanguard", "ai", 10.01, 10);
      const human = randomUUID();
      await db.insert(s.players).values({ id: human, address: human, name: "H" });
      await db.insert(s.gameEvents).values({ id: randomUUID(), type: "mine", playerId: human, description: "x", ts: Date.now() - 3 * 60 * MIN }); // offline
      for (let i = 0; i < 3; i++) await parcel(human, "player", 10.05 + i * 0.01, 10);
      const spy = vi.spyOn(storage, "deployAttack");
      await storage.runAITurn();
      expect(spy).not.toHaveBeenCalled();
      expect(await cooldownOf("vanguard")).toBe(0);
    });
  });
});
