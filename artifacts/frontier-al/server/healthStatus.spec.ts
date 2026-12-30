import express from "express";
import type { AddressInfo } from "node:net";
import { describe, expect, it } from "vitest";
import { gather, judge, registerHealthStatus, type Facts, type Sources } from "./healthStatus";

const well: Facts = { databaseMs: 3, redisMs: 5, lateBattles: 0, lateSettlements: 0, failedSettlements: 0, missingReplays: 0, requests: 100, errors: 0, stallMs: 20, memory: 0.4 };
const none = { lateBattles: 0, lateSettlements: 0, failedSettlements: 0, missingReplays: 0 }, rest = { requests: 0, errors: 0, stallMs: 0, memory: null };
const says = (f: Partial<Facts>) => judge({ ...well, ...f });
async function ask(sources: Sources, env: Record<string, string> = { HEALTH_CHECKS: "true" }, times = 1) {
  const app = express(); registerHealthStatus(app, async () => sources, env); const s = app.listen(0, "127.0.0.1"); await new Promise((r) => s.on("listening", r));
  try { let r!: Response, body = ""; for (let i = 0; i < times; i++) { r = await fetch(`http://127.0.0.1:${(s.address() as AddressInfo).port}/health/status`); body = await r.text(); } return { code: r.status, body }; } finally { s.close(); }
}

describe("the health answer", () => {
  it("judges each part", () => {
    expect(says({}).status).toBe("ok");
    expect(says({ databaseMs: null })).toMatchObject({ status: "down", checks: { database: "down", world: "down", settlements: "down" } });
    expect(says({ redisMs: "failed" })).toMatchObject({ status: "warn", checks: { redis: "warn" } }); expect(says({ redisMs: null }).checks.redis).toBe("off");
    expect(says({ lateBattles: 1 }).checks.world).toBe("warn"); expect(says({ lateBattles: 9 }).status).toBe("down");
    expect(says({ failedSettlements: 1 }).checks.settlements).toBe("warn"); expect(says({ lateSettlements: 1 }).checks.settlements).toBe("warn"); expect(says({ missingReplays: 1 }).checks.replays).toBe("warn");
    expect(says({ errors: 5 }).checks.errors).toBe("warn"); expect(says({ errors: 50 }).status).toBe("down"); expect(says({ requests: 3, errors: 3 }).checks.errors).toBe("ok");
    expect(says({ stallMs: 3000 }).checks.speed).toBe("warn"); expect(says({ memory: 0.95 }).checks.memory).toBe("warn"); expect(says({ memory: null }).checks.memory).toBe("off");
  });
  it("answers 503 without any detail when the database is gone", async () => {
    const bad = async () => { throw new Error("connect postgres as game with hunter2 at db"); }, r = await ask({ ping: bad, sql: bad, redis: bad });
    expect(r.code).toBe(503); expect(r.body).not.toMatch(/hunter2|postgres|Error/); expect(new Set(Object.values(JSON.parse(r.body).checks))).toEqual(new Set(["down", "warn", "ok", "off"]));
  });
  it("asks the database once for many calls", async () => {
    let n = 0; const r = await ask({ ping: async () => n++, sql: async () => none, redis: null }, undefined, 5); expect(r.code).toBe(200); expect(n).toBe(1);
  });
  it("is absent unless switched on", async () => { expect((await ask({ ping: async () => 1, sql: async () => none, redis: null }, {})).code).toBe(404); });
  it("counts a database that connects but cannot answer the game's questions as gone", async () => {
    expect((await gather({ ping: async () => 1, sql: async () => { throw new Error("no table"); }, redis: null }, rest)).databaseMs).toBeNull();
  });
});
