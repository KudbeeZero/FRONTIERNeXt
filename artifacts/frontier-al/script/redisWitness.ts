/** How long the game waits for a Redis that refuses or never answers. A stand-in on this computer. node --import tsx script/redisWitness.ts */
import { FakeRedis } from "../server/testing/fakeRedis";
const fake = await new FakeRedis().start(); process.env.UPSTASH_REDIS_REST_URL = fake.url; process.env.UPSTASH_REDIS_REST_TOKEN = "t";
const redis = await import("../server/services/redis"), cap = 15_000;
for (const mood of ["well", "refuses", "hangs"] as const) for (const call of ["first", "second"]) { fake.mood = mood; if (call === "first") (redis as any).resetRedisPause?.(); const n = fake.seen.length, t = performance.now(); const r = await Promise.race([redis.setWithPx("n", "x", 60_000).then(String), new Promise((x) => setTimeout(x, cap, `gave up watching after ${cap / 1000} s`))]); console.log(mood.padEnd(8), call.padEnd(7), `${Math.round(performance.now() - t)} ms`, `${fake.seen.length - n} requests`, r); }
process.exit(0);
