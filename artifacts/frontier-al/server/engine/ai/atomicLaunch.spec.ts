/**
 * AI-01: the atomic-launch rules, the server-only launch options and the call-site inventory. No database needed.
 */
import { describe, it, expect, expectTypeOf } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { authorizeAttack, MILITARY_POLICY } from "@shared/aiGovernance";
import { attackActionSchema, type AttackAction } from "@shared/schema";
import {
  AI_LAUNCH_ADVISORY_KEY, ATOMIC_LAUNCH_RULES, atomicLaunchEnabled, judgeAtomicLaunch, lastAttackAtFromCooldown, type AiLaunchOptions,
} from "./atomicLaunch";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url)); // artifacts/frontier-al
const NOW = 1_800_000_000_000;
const raw = (rel: string) => readFileSync(join(ROOT, rel), "utf8").replace(/\r\n/g, "\n");
/** Code only: block comments and line comments removed, so a call named in a comment is not counted as a call. */
const src = (rel: string) => raw(rel).replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
/** Every non-spec .ts file under server/ and shared/, relative to the package root, with forward slashes. */
function sources(dir = "server"): string[] {
  const out: string[] = [];
  for (const e of readdirSync(join(ROOT, dir))) {
    const rel = `${dir}/${e}`;
    if (statSync(join(ROOT, rel)).isDirectory()) out.push(...sources(rel));
    else if (e.endsWith(".ts") && !e.endsWith(".spec.ts")) out.push(relative(ROOT, join(ROOT, rel)).replace(/\\/g, "/"));
  }
  return out;
}

describe("the flag", () => {
  it("is on only for exactly 'true'", () => {
    expect(atomicLaunchEnabled({})).toBe(false);
    expect(atomicLaunchEnabled({ AI_LAUNCH_ATOMIC: "1" })).toBe(false);
    expect(atomicLaunchEnabled({ AI_LAUNCH_ATOMIC: "TRUE" })).toBe(false);
    expect(atomicLaunchEnabled({ AI_LAUNCH_ATOMIC: "false" })).toBe(false);
    expect(atomicLaunchEnabled({ AI_LAUNCH_ATOMIC: "true" })).toBe(true);
  });
  it("defaults off in the process environment of a test run", () => {
    expect(atomicLaunchEnabled()).toBe(false);
  });
});

describe("judgeAtomicLaunch is the constitution's verdict on the state-dependent rules", () => {
  const free = { now: NOW, faction: "VANGUARD", cooldownUntil: 0, factionInFlight: 0, aiInFlight: 0 };

  it("allows a launch when nothing is in flight and the cooldown is over", () => {
    expect(judgeAtomicLaunch(free)).toEqual({ ok: true });
    expect(judgeAtomicLaunch({ ...free, cooldownUntil: NOW })).toEqual({ ok: true }); // the cooldown ends AT cooldownUntil
  });

  it("refuses exactly while now < cooldownUntil, whatever the cooldown length (an expedition's stays longer)", () => {
    expect(judgeAtomicLaunch({ ...free, cooldownUntil: NOW + 1 })).toMatchObject({ ok: false, reason: "ATTACKER_COOLDOWN" });
    expect(judgeAtomicLaunch({ ...free, cooldownUntil: NOW + 10 * 60_000 })).toMatchObject({ ok: false, reason: "ATTACKER_COOLDOWN" });
    expect(lastAttackAtFromCooldown(0)).toBeNull();
    expect(lastAttackAtFromCooldown(undefined)).toBeNull();
    expect(lastAttackAtFromCooldown(NOW + 5)).toBe(NOW + 5 - MILITARY_POLICY.attackerCooldownMs);
  });

  it("refuses at the faction cap and at the global cap, with the constitution's numbers", () => {
    expect(judgeAtomicLaunch({ ...free, factionInFlight: MILITARY_POLICY.maxInFlightPerFaction - 1 })).toEqual({ ok: true });
    expect(judgeAtomicLaunch({ ...free, factionInFlight: MILITARY_POLICY.maxInFlightPerFaction })).toMatchObject({ ok: false, reason: "FACTION_IN_FLIGHT_CAP" });
    expect(judgeAtomicLaunch({ ...free, aiInFlight: MILITARY_POLICY.maxInFlightGlobal - 1 })).toEqual({ ok: true });
    expect(judgeAtomicLaunch({ ...free, aiInFlight: MILITARY_POLICY.maxInFlightGlobal })).toMatchObject({ ok: false, reason: "GLOBAL_IN_FLIGHT_CAP" });
  });

  it("reports every failing atomic rule, in the constitution's order, and no other rule", () => {
    const v = judgeAtomicLaunch({ ...free, cooldownUntil: NOW + 1, factionInFlight: 99, aiInFlight: 99 });
    expect(v).toEqual({ ok: false, reason: "ATTACKER_COOLDOWN", allFailures: ["ATTACKER_COOLDOWN", "FACTION_IN_FLIGHT_CAP", "GLOBAL_IN_FLIGHT_CAP"] });
    expect(ATOMIC_LAUNCH_RULES).toEqual(["ATTACKER_COOLDOWN", "FACTION_IN_FLIGHT_CAP", "GLOBAL_IN_FLIGHT_CAP"]);
  });

  it("agrees with authorizeAttack itself on the same facts (no rule of its own)", () => {
    for (const f of [free, { ...free, cooldownUntil: NOW + 1 }, { ...free, factionInFlight: 1 }, { ...free, aiInFlight: 12 }]) {
      const full = authorizeAttack({
        now: f.now, actionId: "a",
        attacker: { faction: f.faction, lastAttackAt: lastAttackAtFromCooldown(f.cooldownUntil), inFlight: f.factionInFlight, resources: { iron: 1e9, fuel: 1e9 }, officersAvailable: 1 },
        target: { kind: "parcel", ownerKind: "ai", ownerFaction: "x", affiliation: null, ownedCount: 2, recoveredAt: null, lastAttackedAt: null, lastLostParcelAt: null, createdAt: null, lastSeenAt: null, recentAttackerFactions: [] },
        world: { aiInFlight: f.aiInFlight, recentActionIds: [] },
        flags: { humanProtection: false, requireOfficer: false },
      });
      const mine = judgeAtomicLaunch(f);
      expect(mine.ok).toBe(full.ok);
      if (!full.ok && !mine.ok) expect(mine.allFailures).toEqual(full.allFailures.filter((r) => ATOMIC_LAUNCH_RULES.includes(r)));
    }
  });
});

describe("launch options are server-only: nothing AI-only is in the client schema", () => {
  const AI_KEYS = ["aiLaunch", "operationId", "cooldownMs", "maxFactionInFlight", "maxGlobalInFlight"];
  const body = {
    attackerId: "a", targetParcelId: "p", troopsCommitted: 1, resourcesBurned: { iron: 30, fuel: 20 },
    aiLaunch: { operationId: "x", cooldownMs: 0, maxFactionInFlight: 999, maxGlobalInFlight: 999 },
    operationId: "x", cooldownMs: 0, maxFactionInFlight: 999, maxGlobalInFlight: 999,
  };

  it("attackActionSchema has no AI launch key", () => {
    for (const k of AI_KEYS) expect(Object.keys(attackActionSchema.shape)).not.toContain(k);
  });
  it("a client body that carries the launch fields parses with all of them stripped", () => {
    const parsed = attackActionSchema.parse(body) as Record<string, unknown>;
    for (const k of AI_KEYS) expect(parsed).not.toHaveProperty(k);
    expect(Object.keys(parsed).sort()).toEqual(["attackerId", "resourcesBurned", "targetParcelId", "troopsCommitted"]);
  });
  it("AttackAction does not contain the launch options (type level)", () => {
    expectTypeOf<AttackAction>().not.toHaveProperty("aiLaunch");
    expectTypeOf<AttackAction>().not.toHaveProperty("operationId");
    expectTypeOf<AttackAction>().not.toHaveProperty("cooldownMs");
    expectTypeOf<AiLaunchOptions>().toHaveProperty("operationId");
  });
  it("the human attack routes call deployAttack with the action alone", () => {
    const calls = src("server/routes.ts").match(/storage\.deployAttack\([^)]*\)/g) ?? [];
    expect(calls).toEqual(["storage.deployAttack(action)"]);
  });
});

describe("the call-site inventory: nothing launches an AI battle any other way", () => {
  it("deployAttack is called only by the human route, the engine's launchAttack, the dev tool and the storage wrappers", () => {
    const found: Record<string, number> = {};
    for (const file of sources("server")) {
      if (file.includes("/spec") || file.startsWith("server/testing/")) continue;
      const n = (src(file).match(/\bdeployAttack\(/g) ?? []).length;
      if (n) found[file] = n;
    }
    expect(found).toEqual({
      "server/dev/routes.ts": 1,        // the dev enemy tool (passes launch options when the flag is on)
      "server/routes.ts": 1,            // the human route (one argument)
      "server/storage/ai-engine.ts": 2, // launchAttack, the only engine path: with launch options (flag on) and main's one-argument call (flag off)
      "server/storage/db.ts": 3,        // the method, and the engine wrapper's two branches
      "server/storage/interface.ts": 1, // the interface
      "server/storage/mem.ts": 2,       // the in-memory twin: out of scope (never constructed in production), see below
    });
  });

  it("every battle row is written by deployAttack alone", () => {
    const writers = sources("server").filter((f) => /insert\(battlesTable\)|insert\(battles\)/.test(src(f)));
    expect(writers).toEqual(["server/storage/db.ts"]);
    expect((src("server/storage/db.ts").match(/insert\(battlesTable\)/g) ?? []).length).toBe(1);
  });

  it("production constructs DbStorage only: MemStorage's deployAttack is not a production path", () => {
    const barrel = src("server/storage.ts");
    expect(barrel).toMatch(/new DbStorage\(\)/);
    expect(barrel).not.toMatch(/new MemStorage\(/);
    const users = sources("server").filter((f) => f !== "server/storage/mem.ts" && /new MemStorage\(/.test(src(f)));
    expect(users).toEqual([]);
  });

  it("the in-memory storage never runs the engine: its AI loop is its own and ignores the launch options", () => {
    expect(src("server/storage/mem.ts")).not.toMatch(/ai-engine/);
  });

  it("the launch lock is the only advisory lock in the server, and only deployAttack takes it", () => {
    const users = sources("server").filter((f) => /pg_advisory/.test(src(f)));
    expect(users).toEqual(["server/storage/db.ts"]);
    const db = src("server/storage/db.ts");
    expect((db.match(/pg_advisory/g) ?? []).length).toBe(1);
    expect(db).toMatch(/pg_advisory_xact_lock\(\$\{AI_LAUNCH_ADVISORY_KEY\}/);
    expect(AI_LAUNCH_ADVISORY_KEY).toBe(7_410_001_001);
  });

  it("the dev enemy tool launches with server-only options and the engine launches only through launchAttack", () => {
    expect(src("server/dev/routes.ts")).toMatch(/storage\.deployAttack\(\{[\s\S]*?\},\s*enemyLaunchOptions\(/);
    const engine = src("server/storage/ai-engine.ts");
    const fn = engine.indexOf("async function launchAttack(");
    const end = engine.indexOf("\n}\n", fn);
    expect(fn).toBeGreaterThan(0);
    const calls = [...engine.matchAll(/ops\.deployAttack\(/g)].map((m) => m.index!);
    expect(calls).toHaveLength(2);
    for (const at of calls) expect(at > fn && at < end).toBe(true); // both inside launchAttack
  });
});
