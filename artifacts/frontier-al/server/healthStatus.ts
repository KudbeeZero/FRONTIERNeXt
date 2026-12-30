/**
 * One answer for an outside watcher: is the game well? Off unless HEALTH_CHECKS=true. It says only "ok", "warn" or "down" for each part,
 * never a number, a name, an address or an error text, and it asks the database at most once every 15 seconds however often it is called.
 */
import { monitorEventLoopDelay } from "node:perf_hooks";
import type { Express } from "express";

export type Word = "ok" | "warn" | "down" | "off";
export interface Facts {
  /** Milliseconds one simple question to the database took; null: no answer. */ databaseMs: number | null;
  /** null: not used here. */ redisMs: number | null | "failed";
  /** Battles that should have ended more than two minutes ago: the worker that ends them, and with it the world, stands still. */ lateBattles: number;
  /** ASCEND or land owed for more than 15 minutes, and transfers that were given up. */ lateSettlements: number; failedSettlements: number;
  /** Finished battles of the last day without a stored replay. */ missingReplays: number;
  requests: number; errors: number; /** Longest stall of the server in the last minute. */ stallMs: number; /** 0 to 1; null: no known limit. */ memory: number | null;
}
export function judge(f: Facts): { status: "ok" | "warn" | "down"; checks: Record<string, Word> } {
  const level = (warn: boolean, down = false): Word => (down ? "down" : warn ? "warn" : "ok"), db = f.databaseMs !== null;
  const checks: Record<string, Word> = {
    database: level(f.databaseMs === null || f.databaseMs > 1000, !db),
    // The game runs without Redis, so its loss is never "down".
    redis: f.redisMs === null ? "off" : level(f.redisMs === "failed" || f.redisMs > 1000),
    world: db ? level(f.lateBattles > 0, f.lateBattles > 5) : "down",
    settlements: db ? level(f.lateSettlements > 0 || f.failedSettlements > 0) : "down",
    replays: db ? level(f.missingReplays > 0) : "down",
    errors: level(f.requests >= 20 && f.errors / f.requests > 0.02, f.requests >= 20 && f.errors / f.requests > 0.25),
    speed: level(f.stallMs > 1000), memory: f.memory === null ? "off" : level(f.memory > 0.85),
  };
  const all = Object.values(checks); return { status: all.includes("down") ? "down" : all.includes("warn") ? "warn" : "ok", checks };
}

const WAIT = 4000, KEEP = 15_000;
const within = <T>(p: Promise<T>) => { let t: NodeJS.Timeout; return Promise.race([p, new Promise<never>((_, no) => { t = setTimeout(() => no(new Error("no answer")), WAIT); t.unref(); })]).finally(() => clearTimeout(t)); };
export interface Sources { sql: (now: number) => Promise<Pick<Facts, "lateBattles" | "lateSettlements" | "failedSettlements" | "missingReplays">>; ping: () => Promise<unknown>; redis: (() => Promise<unknown>) | null }
async function timed(run: () => Promise<unknown>): Promise<number | null> { const t = performance.now(); try { await within(run()); return performance.now() - t; } catch { return null; } }

export async function gather(s: Sources, rest: Pick<Facts, "requests" | "errors" | "stallMs" | "memory">, now = Date.now()): Promise<Facts> {
  const [databaseMs, r, counts] = await Promise.all([timed(s.ping), s.redis ? timed(s.redis) : Promise.resolve(undefined), within(s.sql(now)).catch(() => null)]), none = { lateBattles: 0, lateSettlements: 0, failedSettlements: 0, missingReplays: 0 };
  return { ...rest, ...(counts ?? none), databaseMs: counts ? databaseMs : null, redisMs: r === undefined ? null : r === null ? "failed" : r };
}

async function gameSources(): Promise<Sources> {
  const [{ db }, { sql }, redis] = await Promise.all([import("./db"), import("drizzle-orm"), import("./services/redis")]);
  return {
    ping: () => db.execute(sql`select 1`), redis: redis.isRedisEnabled() ? redis.pingRedis : null,
    sql: async (now) => {
      // A player whose wallet has not accepted the token yet is no fault of the server.
      const waits = sql`coalesce(last_error, '') not ilike '%opt%in%'`, old = now - 15 * 60_000, r = (await db.execute(sql`select
        (select count(*) from battles where status = 'pending' and resolve_ts < ${now - 120_000})::int a,
        (select count(*) from pending_frontier_transfers where status in ('pending','preparing','sending') and attempts < 20 and created_at < ${old} and ${waits})::int + (select count(*) from plot_mint_retry_queue where status in ('pending','refund_needed') and created_at < ${old})::int b,
        (select count(*) from pending_frontier_transfers where status = 'pending' and attempts >= 20 and ${waits})::int + (select count(*) from plot_mint_retry_queue where status = 'refund_failed')::int c,
        (select count(*) from battles b where b.status = 'resolved' and b.resolve_ts between ${now - 86_400_000} and ${now - 120_000} and not exists (select 1 from battle_replays r where r.battle_id = b.id))::int d`)).rows[0] as Record<"a" | "b" | "c" | "d", number>;
      return { lateBattles: r.a, lateSettlements: r.b, failedSettlements: r.c, missingReplays: r.d };
    },
  };
}

export function registerHealthStatus(app: Express, sources: () => Promise<Sources> = gameSources, env: Record<string, string | undefined> = process.env): void {
  if (env.HEALTH_CHECKS !== "true") return;
  let requests = 0, errors = 0, last = { requests: 0, errors: 0 }, stallMs = 0, held: { at: number; answer: Promise<ReturnType<typeof judge>> } | null = null;
  const loop = monitorEventLoopDelay({ resolution: 50 }); loop.enable();
  setInterval(() => { last = { requests, errors }; requests = errors = 0; stallMs = loop.max / 1e6; loop.reset(); }, 60_000).unref();
  app.use((req, res, next) => { if (!req.path.startsWith("/health")) res.on("finish", () => { requests++; if (res.statusCode >= 500) errors++; }); next(); });
  const look = async () => {
    const limit = process.constrainedMemory?.() ?? 0, memory = limit > 0 && limit < 2 ** 50 ? process.memoryUsage().rss / limit : null;
    const rest = { requests: requests + last.requests, errors: errors + last.errors, stallMs, memory };
    try { return judge(await gather(await sources(), rest)); } catch { return judge({ ...rest, databaseMs: null, redisMs: null, lateBattles: 0, lateSettlements: 0, failedSettlements: 0, missingReplays: 0 }); }
  };
  app.get("/health/status", async (_req, res) => {
    if (!held || Date.now() - held.at > KEEP) held = { at: Date.now(), answer: look() };
    const answer = await held.answer; res.set("cache-control", "no-store").status(answer.status === "down" ? 503 : 200).json(answer);
  });
}
