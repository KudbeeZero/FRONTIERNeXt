/**
 * AI-02 step 1: one source of truth for human protection (decision 10, 2026-12-25).
 *
 * Runs the real AI engine (DbStorage.runAITurn) on real Postgres, in a database this file creates and drops, against one
 * human per fixture. With AI_HUMAN_PROTECTION=true the engine's decision on a human target must be the constitution's
 * (shared/aiGovernance.authorizeAttack, human-protection rules only). Each expected verdict is also recomputed from the
 * constitution here (shadow facts + buildAttackInput), so the table cannot drift from the rules it claims to follow.
 *
 * Run with `pnpm run test:db:local server/storage/ai-human-protection.db.spec.ts`.
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, afterEach, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { Pool, Client } from "pg";
import { authorizeAttack, type AttackRule } from "@shared/aiGovernance";
import { ShadowState, buildAttackInput, loadHumanFacts } from "./ai-governance-shadow";

const BASE = process.env.DATABASE_URL;
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const HUMAN_RULES: readonly AttackRule[] = [
  "AFFILIATED_TARGET", "LAST_PLOT", "HUMAN_COOLDOWN", "LOSS_RECOVERY", "NEW_PLAYER_SHIELD", "OFFLINE_TARGET", "PILE_ON",
];

interface Fixture {
  name: string;
  /** What the engine's own rules (humanProtection.ts before this unit) decided. */
  engineBefore: "attack" | "refuse";
  /** The constitution's human-protection failures, in rule order; empty = allowed. */
  constitution: AttackRule[];
  /** True where the raw constitution is weaker for the human and the stricter engine behaviour is kept. */
  keptStricter?: boolean;
  human: {
    ageMs?: number; seenMsAgo?: number | null; plots?: number; faction?: string | null;
    /** The human attacked VANGUARD this long ago (retaliation window is 2 h in the old engine). */
    provokedMsAgo?: number;
    /** The human lost a defence to another human this long ago. */
    lostToHumanMsAgo?: number;
    /** KRONOS attacked the human this long ago; pending or resolved. */
    kronos?: { msAgo: number; pending: boolean };
    /** VANGUARD's own attack on the human, still pending after this long (a stalled battle). */
    stalledOwnPendingMsAgo?: number;
  };
}

/** The parity table. Copied into the PR body and the session note. */
export const PARITY: Fixture[] = [
  { name: "control: established, active, 3 plots", engineBefore: "attack", constitution: [], human: {} },
  { name: "newcomer definition: first seen 30 h ago, 4 plots, never attacked", engineBefore: "attack", constitution: ["NEW_PLAYER_SHIELD"], human: { ageMs: 30 * HOUR, plots: 4 } },
  { name: "offline target: last activity 3 h ago", engineBefore: "attack", constitution: ["OFFLINE_TARGET"], human: { seenMsAgo: 3 * HOUR } },
  { name: "same faction: the human joined VANGUARD", engineBefore: "attack", constitution: ["AFFILIATED_TARGET"], human: { faction: "VANGUARD" } },
  { name: "retaliation exception: 2 h-old newcomer who attacked VANGUARD 30 min ago", engineBefore: "attack", constitution: ["NEW_PLAYER_SHIELD"], human: { ageMs: 2 * HOUR, provokedMsAgo: 30 * MIN } },
  { name: "last plot under retaliation", engineBefore: "attack", constitution: ["LAST_PLOT"], human: { plots: 1, provokedMsAgo: 30 * MIN } },
  { name: "loss recovery under retaliation: lost a defence 40 min ago", engineBefore: "attack", constitution: ["LOSS_RECOVERY"], human: { lostToHumanMsAgo: 40 * MIN, provokedMsAgo: 30 * MIN } },
  { name: "pile-on window: KRONOS attacked 45 min ago (resolved)", engineBefore: "attack", constitution: ["PILE_ON"], human: { kronos: { msAgo: 45 * MIN, pending: false } } },
  { name: "pile-on: KRONOS battle still pending", engineBefore: "refuse", constitution: ["HUMAN_COOLDOWN", "PILE_ON"], human: { kronos: { msAgo: 5 * MIN, pending: true } } },
  { name: "last plot", engineBefore: "refuse", constitution: ["LAST_PLOT"], human: { plots: 1 } },
  { name: "repeat cooldown: KRONOS attacked 20 min ago (resolved)", engineBefore: "refuse", constitution: ["HUMAN_COOLDOWN", "PILE_ON"], human: { kronos: { msAgo: 20 * MIN, pending: false } } },
  {
    name: "stalled battle: VANGUARD's own attack still pending after 45 min", engineBefore: "refuse", constitution: [], keptStricter: true,
    human: { stalledOwnPendingMsAgo: 45 * MIN },
  },
];

describe.skipIf(!BASE)("AI human protection from the constitution (real engine, Postgres)", () => {
  const name = `aihp_${randomUUID().slice(0, 8)}`;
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
    pool = new Pool({ connectionString: url(name) });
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
    vi.spyOn(Math, "random").mockReturnValue(0); // every faction acts this tick
    engine.resetAiMemory();
    for (const t of ["battles", "game_events", "parcels", "players"]) await pool.query(`DELETE FROM ${t}`);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    delete process.env.AI_ENABLED;
    delete process.env.AI_HUMAN_PROTECTION;
  });

  async function parcel(ownerId: string, ownerType: string, lat: number, lng: number, extra: Record<string, unknown> = {}) {
    const id = randomUUID();
    plot += 1;
    await db.insert(s.parcels).values({ id, plotId: plot, lat, lng, biome: "plains", richness: 50, defenseLevel: 1, ownerId, ownerType, lastAscendClaimTs: Date.now(), ...extra });
    return id;
  }
  async function battle(o: { attackerId: string; defenderId: string; targetParcelId: string; startTs: number; status: string; outcome?: string | null; resolveTs?: number }) {
    const id = randomUUID();
    await db.insert(s.battles).values({
      id, attackerPower: 10, defenderPower: 5, troopsCommitted: 1, resourcesBurned: { iron: 30, fuel: 20 },
      resolveTs: o.status === "pending" ? o.startTs + 10 * MIN : o.startTs + 10 * MIN, outcome: o.outcome ?? null, ...o,
    });
    return id;
  }

  /** VANGUARD (raider) next to one human described by the fixture; KRONOS exists far away. Returns the human's id. */
  async function scene(h: Fixture["human"]) {
    const now = Date.now();
    const { ageMs = 5 * DAY, seenMsAgo = 1 * MIN, plots = 3, faction = null } = h;
    await db.insert(s.players).values({ id: "vanguard", address: "vanguard", name: "VANGUARD", isAi: true, aiBehavior: "raider", iron: 500, fuel: 500 });
    await db.insert(s.players).values({ id: "kronos", address: "kronos", name: "KRONOS", isAi: true, aiBehavior: "defensive", iron: 0, fuel: 0 });
    await parcel("vanguard", "ai", 10, 10);
    await parcel("vanguard", "ai", 10.01, 10);
    await parcel("kronos", "ai", -40, -40);
    await parcel("kronos", "ai", -40.01, -40);
    const human = randomUUID();
    await db.insert(s.players).values({ id: human, address: human, name: `H-${human.slice(0, 4)}`, playerFactionId: faction });
    await db.insert(s.gameEvents).values({ id: randomUUID(), type: "mine", playerId: human, description: "first", ts: now - ageMs });
    if (seenMsAgo !== null) await db.insert(s.gameEvents).values({ id: randomUUID(), type: "mine", playerId: human, description: "recent", ts: now - seenMsAgo });
    const humanPlots: string[] = [];
    for (let i = 0; i < plots; i++) humanPlots.push(await parcel(human, "player", 10.05 + i * 0.01, 10));
    if (h.provokedMsAgo !== undefined) {
      await battle({ attackerId: human, defenderId: "vanguard", targetParcelId: "x-provoke", startTs: now - h.provokedMsAgo, status: "resolved", outcome: "defender_wins" });
      await pool.query("UPDATE players SET attacks_lost = 1 WHERE id = $1", [human]);
    }
    if (h.lostToHumanMsAgo !== undefined) {
      const rival = randomUUID();
      await db.insert(s.players).values({ id: rival, address: rival, name: `R-${rival.slice(0, 4)}` });
      await battle({ attackerId: rival, defenderId: human, targetParcelId: "x-lost", startTs: now - h.lostToHumanMsAgo - 10 * MIN, status: "resolved", outcome: "attacker_wins" });
    }
    if (h.kronos) {
      const target = h.kronos.pending ? humanPlots[humanPlots.length - 1] : "x-kronos";
      const id = await battle({ attackerId: "kronos", defenderId: human, targetParcelId: target, startTs: now - h.kronos.msAgo, status: h.kronos.pending ? "pending" : "resolved", outcome: h.kronos.pending ? null : "defender_wins" });
      if (h.kronos.pending) await pool.query("UPDATE parcels SET active_battle_id = $1 WHERE id = $2", [id, target]);
    }
    if (h.stalledOwnPendingMsAgo !== undefined) {
      const target = humanPlots[humanPlots.length - 1];
      const id = await battle({ attackerId: "vanguard", defenderId: human, targetParcelId: target, startTs: now - h.stalledOwnPendingMsAgo, status: "pending" });
      await pool.query("UPDATE parcels SET active_battle_id = $1 WHERE id = $2", [id, target]);
    }
    return human;
  }

  /** Did VANGUARD launch a NEW battle against the human this tick? */
  async function vanguardStruck(human: string, before: number) {
    const r = await pool.query("SELECT count(*) FROM battles WHERE attacker_id = 'vanguard' AND defender_id = $1 AND start_ts >= $2", [human, before]);
    return Number(r.rows[0].count) > 0;
  }

  /** The constitution's verdict for the first human plot, recomputed from the shadow's facts (the reference). */
  async function constitutionFailures(human: string): Promise<AttackRule[]> {
    const now = Date.now();
    const aiNameById = new Map([["vanguard", "VANGUARD"], ["kronos", "KRONOS"]]);
    const facts = await loadHumanFacts(db, human, now, aiNameById, new ShadowState());
    const owned = await pool.query("SELECT id, owner_type FROM parcels WHERE owner_id = $1 AND active_battle_id IS NULL ORDER BY plot_id", [human]);
    const input = buildAttackInput({
      now, aiNameById, inFlight: 0, state: new ShadowState(), human: facts,
      facts: { ai: { id: "vanguard", name: "VANGUARD", iron: 500, fuel: 500 }, target: { parcelId: owned.rows[0].id, ownerId: human, ownerType: owned.rows[0].owner_type }, ownedCount: owned.rows.length, recoveredAt: null, aiInFlightTotal: 0 },
    });
    const v = authorizeAttack(input);
    return v.ok ? [] : v.allFailures.filter((r) => HUMAN_RULES.includes(r));
  }

  for (const f of PARITY) {
    it(`flag on, ${f.name}: the engine follows the constitution${f.keptStricter ? " (stricter engine rule kept)" : ""}`, async () => {
      process.env.AI_HUMAN_PROTECTION = "true";
      const human = await scene(f.human);
      // The table's constitution column is the constitution's own answer, not a transcription.
      expect(await constitutionFailures(human)).toEqual(f.constitution);
      const before = Date.now();
      await storage.runAITurn();
      const expected = f.keptStricter ? f.engineBefore === "attack" : f.constitution.length === 0;
      expect(await vanguardStruck(human, before)).toBe(expected);
    });
  }

  // With the flag unset the human rules are never consulted: the AI strikes in every fixture, as on main (protection was
  // off by default there too). This includes the rows the flag-on engine refuses.
  for (const f of PARITY) {
    it(`flag off, ${f.name}: unchanged, the AI strikes as it does today`, async () => {
      const human = await scene(f.human);
      const before = Date.now();
      await storage.runAITurn();
      expect(await vanguardStruck(human, before)).toBe(true);
    });
  }

  it("flag off: a plot locked by an overdue battle does not cost the faction its turn, whatever order rows come in", async () => {
    const human = await scene({ stalledOwnPendingMsAgo: 45 * MIN });
    // Rewriting the free plots moves them behind the locked one in the table scan: it is then the first choice on offer.
    await pool.query("UPDATE parcels SET richness = richness WHERE owner_id = $1 AND active_battle_id IS NULL", [human]);
    const before = Date.now();
    await storage.runAITurn();
    expect(await vanguardStruck(human, before)).toBe(true);
  });

  it("flag off: no protection counter moves", async () => {
    await scene({ plots: 1 });
    await storage.runAITurn();
    expect(engine.humanShieldSummary()).toEqual({});
  });

  it("flag on: events the server writes ABOUT an absent human do not make them look online", async () => {
    process.env.AI_HUMAN_PROTECTION = "true";
    const human = await scene({ seenMsAgo: 3 * HOUR }); // last real action 3 h ago: offline
    const now = Date.now();
    // db.ts writes these with the human's id although the human did nothing: a weapon strike on their plot, a held defence.
    await db.insert(s.gameEvents).values({ id: randomUUID(), type: "weapon_hit", playerId: human, description: "hit by another player", ts: now - 1 * MIN });
    await db.insert(s.gameEvents).values({ id: randomUUID(), type: "battle_resolved", playerId: human, description: "Defense held", ts: now - 2 * MIN });
    const before = Date.now();
    await storage.runAITurn();
    expect(await vanguardStruck(human, before)).toBe(false);
    expect(engine.humanShieldSummary().OFFLINE_TARGET).toBeGreaterThan(0);
  });

  it("flag on: a human's own action still counts as being online", async () => {
    process.env.AI_HUMAN_PROTECTION = "true";
    const human = await scene({ seenMsAgo: 3 * HOUR });
    await db.insert(s.gameEvents).values({ id: randomUUID(), type: "build", playerId: human, description: "built", ts: Date.now() - 1 * MIN });
    const before = Date.now();
    await storage.runAITurn();
    expect(await vanguardStruck(human, before)).toBe(true);
  });

  // Event types db.ts writes with the ACTING human's id as playerId. The engine's allow-list must be exactly this set.
  const ACTOR_EVENTS = [
    "mine", "claim_ascend", "upgrade", "build", "purchase", "mint_avatar",
    "deploy_drone", "deploy_satellite", "attack", "special_attack", "terraform",
    "ai_action", // db.ts: switching commander is logged with the player's own id
  ];

  // The list is pinned to the types the server really writes by ai-presence-events.spec.ts (it parses every writer file);
  // this copy only makes a change to the list show up here, next to the behaviour it drives.
  it("the presence allow-list is exactly the actor events", () => {
    expect([...engine.HUMAN_PRESENCE_EVENTS].sort()).toEqual([...ACTOR_EVENTS].sort());
  });

  for (const t of ACTOR_EVENTS) {
    it(`flag on: a human whose only recent event is "${t}" counts as online`, async () => {
      process.env.AI_HUMAN_PROTECTION = "true";
      const human = await scene({ seenMsAgo: 3 * HOUR }); // otherwise offline
      await db.insert(s.gameEvents).values({ id: randomUUID(), type: t, playerId: human, description: t, ts: Date.now() - 1 * MIN });
      const before = Date.now();
      await storage.runAITurn();
      expect(await vanguardStruck(human, before)).toBe(true);
    });
  }

  it("flag on: a defence lost after a battle that began more than 2 h ago still starts LOSS_RECOVERY", async () => {
    process.env.AI_HUMAN_PROTECTION = "true";
    const human = await scene({});
    const rival = randomUUID();
    await db.insert(s.players).values({ id: rival, address: rival, name: `R-${rival.slice(0, 4)}` });
    const now = Date.now();
    // started 3 h ago, resolved 20 min ago: outside a start-time window, inside the 60 min recovery window.
    await battle({ attackerId: rival, defenderId: human, targetParcelId: "x-long", startTs: now - 3 * HOUR, resolveTs: now - 20 * MIN, status: "resolved", outcome: "attacker_wins" });
    const before = Date.now();
    await storage.runAITurn();
    expect(await vanguardStruck(human, before)).toBe(false);
    expect(engine.humanShieldSummary().LOSS_RECOVERY).toBeGreaterThan(0);
  });

  it("a refused human target does not stop the AI fighting another AI faction", async () => {
    process.env.AI_HUMAN_PROTECTION = "true";
    const human = await scene({ seenMsAgo: null }); // offline: protected
    await parcel("kronos", "ai", 10.02, 10.02); // a KRONOS outpost inside VANGUARD's reach
    const before = Date.now();
    await storage.runAITurn();
    expect(await vanguardStruck(human, before)).toBe(false);
    const r = await pool.query("SELECT count(*) FROM battles WHERE attacker_id = 'vanguard' AND defender_id = 'kronos' AND start_ts >= $1", [before]);
    expect(Number(r.rows[0].count)).toBe(1);
  });
});
