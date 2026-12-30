/** What happens to players when Redis is slow, broken, wiped or back again. A stand-in on this computer; no real Redis is reached. */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeRedis, type Mood } from "../testing/fakeRedis";
import { RedisStore } from "../rateLimitStore";
import * as redis from "./redis";

const fake = new FakeRedis();
beforeAll(async () => { await fake.start(); process.env.UPSTASH_REDIS_REST_URL = fake.url; process.env.UPSTASH_REDIS_REST_TOKEN = "test"; });
afterAll(async () => { delete process.env.UPSTASH_REDIS_REST_URL; delete process.env.UPSTASH_REDIS_REST_TOKEN; await fake.stop(); });
beforeEach(() => { fake.mood = "well"; fake.forget(); fake.seen = []; redis.resetRedisPause(); });
const timed = async <T>(f: () => Promise<T>) => { const t = performance.now(), v = await f(); return { v, ms: performance.now() - t }; };
const record = { battleId: "b1", attackerName: "A", defenderName: "D", attackerPower: 1, defenderPower: 1, randFactor: 0, outcome: "attacker_wins" as const, plotId: 1, biome: "plains", pillagedIron: 0, pillagedFuel: 0, pillagedCrystal: 0, resolvedAt: 1, log: [] };

describe("Redis in trouble", () => {
  it("gives a sign-in number once, and never twice", async () => {
    expect(await redis.setWithPx("n", "abc", 60_000)).toBe(true);
    expect(await redis.getDel("n")).toBe("abc");
    expect(await redis.getDel("n")).toBeNull();
  });
  it.each<Mood>(["refuses", "hangs"])("when it %s, one call waits a short while and the next do not wait at all", async (mood) => {
    fake.mood = mood;
    const first = await timed(() => redis.setWithPx("n", "abc", 60_000));
    expect(first.v).toBe(false); expect(first.ms).toBeLessThan(2_500);
    const rest = await timed(async () => [await redis.getDel("n"), await redis.rlIncr("k", 1000), await redis.getBattleReplay("b1"), await redis.redisGetWorldEvents(0), await redis.saveBattleReplay(record)]);
    expect(rest.v).toEqual([null, null, null, [], undefined]); expect(rest.ms).toBeLessThan(100);
  }, 20_000);
  it("is asked again after the pause, and works again", async () => {
    fake.mood = "refuses"; await redis.setWithPx("n", "abc", 60_000); fake.mood = "well";
    expect(await redis.setWithPx("n", "abc", 60_000)).toBe(false);
    const later = Date.now() + redis.REDIS_PAUSE_MS + 1, clock = vi.spyOn(Date, "now").mockReturnValue(later);
    try { expect(await redis.setWithPx("n", "abc", 60_000)).toBe(true); expect(await redis.getDel("n")).toBe("abc"); } finally { clock.mockRestore(); }
  });
  it("wiped by a restart: a sign-in must start again, nothing wrong is accepted", async () => {
    await redis.setWithPx("n", "abc", 60_000); await redis.saveBattleReplay(record); fake.forget();
    expect(await redis.getDel("n")).toBeNull(); expect(await redis.getBattleReplay("b1")).toBeNull();
  });
  it("nonsense from Redis is dropped, not shown", async () => {
    fake.mood = "nonsense"; expect(await redis.getBattleReplay("b1")).toBeNull();
  });
  it("attempts are still counted on this server while Redis is away", async () => {
    const s = new RedisStore("rl:test:"); s.init({ windowMs: 60_000 } as never); vi.spyOn(console, "warn").mockImplementation(() => {});
    expect((await s.increment("ip")).totalHits).toBe(1); expect((await s.increment("ip")).totalHits).toBe(2);
    fake.mood = "refuses"; expect((await s.increment("ip")).totalHits).toBe(1); expect((await s.increment("ip")).totalHits).toBe(2); expect((await s.increment("ip")).totalHits).toBe(3);
  }, 20_000);
  it("holds nothing that decides land, balances, battles or purchases", () => {
    const root = path.resolve(import.meta.dirname, ".."), users: Record<string, string[]> = {};
    for (const f of readdirSync(root, { recursive: true, encoding: "utf8" })) {
      if (!f.endsWith(".ts") || f.endsWith(".spec.ts")) continue;
      for (const m of readFileSync(path.join(root, f), "utf8").matchAll(/import \{([^}]*)\} from "[^"]*services\/redis(?:\.js)?"/g)) users[f.replaceAll("\\", "/")] = m[1].split(",").map((x) => x.replace("type ", "").trim()).sort();
    }
    // A new reader of Redis must be looked at: it may only be something a player can lose without harm.
    expect(users).toEqual({
      "auth.ts": ["getDel", "isRedisEnabled", "setWithPx"], "index.ts": ["isRedisEnabled"], "rateLimitStore.ts": ["isRedisEnabled", "rlDecr", "rlDelete", "rlIncr"],
      "routes.ts": ["getBattleReplay", "recordArchetypeWorldEvent", "recordSubParcelWorldEvent"], "storage/db.ts": ["BattleReplayRecord", "saveBattleReplay"],
      "waitlistStore.ts": ["isRedisEnabled", "redisRecordWaitlist"], "worldEventStore.ts": ["redisAppendWorldEvent", "redisGetWorldEvents"],
    });
  });
});
