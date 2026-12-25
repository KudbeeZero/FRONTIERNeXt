/**
 * The dev enemy tool's switch and the guarantees that can be read from the source. The behaviour itself (404, refusals,
 * no credit, a normal battle) is proven against the real route in enemy.db.spec.ts.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { enemyToolEnabled } from "./enemy";

const read = (f: string) => readFileSync(path.join(__dirname, f), "utf8");

describe("enemyToolEnabled", () => {
  it("is off by default", () => {
    expect(enemyToolEnabled({})).toBe(false);
  });
  it("only the exact values 1 and true switch it on", () => {
    expect(enemyToolEnabled({ DEV_ENEMY_TOOL: "1" })).toBe(true);
    expect(enemyToolEnabled({ DEV_ENEMY_TOOL: "true" })).toBe(true);
    for (const v of ["", "0", "false", "yes", "on", "TRUE", " 1", "1 "]) expect(enemyToolEnabled({ DEV_ENEMY_TOOL: v }), JSON.stringify(v)).toBe(false);
  });
  it("reads the live environment on every call, so it can be switched without a restart of the check", () => {
    const before = process.env.DEV_ENEMY_TOOL;
    try {
      delete process.env.DEV_ENEMY_TOOL;
      expect(enemyToolEnabled()).toBe(false);
      process.env.DEV_ENEMY_TOOL = "1";
      expect(enemyToolEnabled()).toBe(true);
    } finally {
      if (before === undefined) delete process.env.DEV_ENEMY_TOOL; else process.env.DEV_ENEMY_TOOL = before;
    }
  });
});

describe("the enemy route, read from source", () => {
  const routes = read("routes.ts");
  const start = routes.indexOf('app.post("/api/dev/tools/enemy"');
  const end = routes.indexOf('app.get("/api/dev/tools/nfts"');
  const route = routes.slice(start, end);

  it("found the route", () => {
    expect(start).toBeGreaterThan(0);
    expect(end).toBeGreaterThan(start);
  });
  it("is gated by the flag before the shared dev guard runs, answering 404", () => {
    expect(route).toMatch(/enemyToolEnabled\(\)\s*\?\s*next\(\)\s*:\s*res\.status\(404\)\.end\(\)/);
  });
  it("authorizes before it launches, and does not credit the faction", () => {
    expect(route.indexOf("authorizeEnemyStrike")).toBeGreaterThan(-1);
    expect(route.indexOf("authorizeEnemyStrike")).toBeLessThan(route.indexOf("deployAttack"));
    expect(route).not.toMatch(/playersTable\)\s*\.set\(\{[^}]*(iron|fuel)\s*:/);
    expect(route).not.toMatch(/\+\s*\$\{ATTACK_BASE_COST/);
  });
  it("adds no randomness", () => {
    expect(route).not.toMatch(/Math\.random/);
    expect(read("enemy.ts")).not.toMatch(/Math\.random/);
  });
});
