import { beforeEach, describe, expect, it } from "vitest";
import { __resetForTests, ensureDevSession, ensureWithRetry, entryBlocked, MAX_ATTEMPTS, type RecoveryDeps } from "./devSessionRecovery";

type Route = (token: string | null) => { status: number; body?: unknown } | "network" | "hang";
function harness(opts: { devMode?: boolean; token?: string | null; me: Route; quick: Route }) {
  let token = opts.token ?? null; let devAddress: string | null = null; let attempts: number[] = []; let t = 1_000_000;
  const calls: string[] = [];
  const deps: RecoveryDeps = {
    devMode: opts.devMode ?? true,
    getToken: () => token, setToken: (v) => { token = v; }, clearToken: () => { token = null; },
    startDevSession: (a) => { devAddress = a; },
    attempts: { read: () => attempts, write: (v) => { attempts = v; } },
    now: () => t, timeoutMs: 30,
    fetch: async (url, init) => {
      const bearer = init.headers.Authorization?.replace("Bearer ", "") ?? null;
      calls.push(`${init.method} ${url}`);
      const r = (url === "/api/auth/me" ? opts.me : opts.quick)(bearer);
      if (r === "network") throw new TypeError("Failed to fetch");
      if (r === "hang") return new Promise((_, reject) => init.signal?.addEventListener("abort", () => reject(new Error("aborted"))));
      return { status: r.status, json: async () => r.body ?? {} };
    },
  };
  return { deps, calls, get token() { return token; }, get devAddress() { return devAddress; }, advance: (ms: number) => { t += ms; } };
}
const QUICK_OK: Route = () => ({ status: 200, body: { token: "fresh-token", address: "DEVADDR" } });
const ME_VALID_FOR = (good: string): Route => (tok) => (tok === good ? { status: 200, body: { player: { id: "p" } } } : { status: 401 });

beforeEach(() => __resetForTests());

describe("wallet-free entry recovery", () => {
  it("fresh browser (no token): signs in without a wallet", async () => {
    const h = harness({ me: ME_VALID_FOR("fresh-token"), quick: QUICK_OK });
    expect(await ensureDevSession(h.deps)).toBe("recovered");
    expect(h.token).toBe("fresh-token"); expect(h.devAddress).toBe("DEVADDR");
  });
  it("valid session: kept, no new sign-in", async () => {
    const h = harness({ token: "good", me: ME_VALID_FOR("good"), quick: QUICK_OK });
    expect(await ensureDevSession(h.deps)).toBe("valid");
    expect(h.token).toBe("good"); expect(h.calls).toEqual(["GET /api/auth/me"]);
  });
  it("stale or expired token (401): replaced automatically — the owner never clears storage", async () => {
    const h = harness({ token: "stale", me: ME_VALID_FOR("fresh-token"), quick: QUICK_OK });
    expect(await ensureDevSession(h.deps)).toBe("recovered");
    expect(h.token).toBe("fresh-token");
  });
  it("token for another session (403 SESSION_MISMATCH): replaced", async () => {
    const h = harness({ token: "other", me: () => ({ status: 403, body: { code: "SESSION_MISMATCH" } }), quick: QUICK_OK });
    expect(await ensureDevSession(h.deps)).toBe("recovered");
  });
  it.each([["network outage", "network" as const], ["server error 500", { status: 500 }], ["rate limited 429", { status: 429 }], ["502 from a proxy", { status: 502 }]])(
    "%s while checking: the stored token is NOT deleted and the result asks for retry",
    async (_name, failure) => {
      const h = harness({ token: "maybe-good", me: () => failure as never, quick: QUICK_OK });
      expect(await ensureDevSession(h.deps)).toBe("unreachable");
      expect(h.token).toBe("maybe-good");
      expect(h.calls).toEqual(["GET /api/auth/me"]);
    },
  );
  it("timeout while checking: token kept, retry offered", async () => {
    const h = harness({ token: "maybe-good", me: () => "hang", quick: QUICK_OK });
    expect(await ensureDevSession(h.deps)).toBe("unreachable");
    expect(h.token).toBe("maybe-good");
  });
  it("stale token but quick-auth unreachable: nothing is lost, retry offered", async () => {
    const h = harness({ token: "stale", me: () => ({ status: 401 }), quick: () => "network" });
    expect(await ensureDevSession(h.deps)).toBe("unreachable");
  });
  it("production / dev login disabled (403): wallet flow untouched", async () => {
    const h = harness({ me: () => ({ status: 401 }), quick: () => ({ status: 403, body: { error: "Dev login is disabled" } }) });
    expect(await ensureDevSession(h.deps)).toBe("disabled");
    expect(h.token).toBeNull();
  });
  it("non-dev build: does nothing at all", async () => {
    const h = harness({ devMode: false, token: "stale", me: () => ({ status: 401 }), quick: QUICK_OK });
    expect(await ensureDevSession(h.deps)).toBe("off");
    expect(h.calls).toEqual([]); expect(h.token).toBe("stale");
  });
  it("no loops: after MAX_ATTEMPTS sign-ins within a minute it stops and reports failure", async () => {
    const h = harness({ me: () => ({ status: 401 }), quick: () => ({ status: 200, body: {} }) }); // quick-auth answers without a token
    for (let i = 0; i < MAX_ATTEMPTS; i++) { __resetForTests(); expect(await ensureDevSession(h.deps)).toBe("failed"); }
    __resetForTests();
    const before = h.calls.length;
    expect(await ensureDevSession(h.deps)).toBe("failed");
    expect(h.calls.length).toBe(before); // did not call quick-auth again
    h.advance(61_000); __resetForTests();
    await ensureDevSession(h.deps);
    expect(h.calls.length).toBe(before + 1); // allowed again after the window
  });
  it("a briefly unreachable server is retried quietly and the player gets in (no banner)", async () => {
    let up = false; const waits: number[] = [];
    const h = harness({ token: "stale", me: () => (up ? { status: 401 } : "network"), quick: () => (up ? { status: 200, body: { token: "fresh-token", address: "DEVADDR" } } : "network") });
    const result = await ensureWithRetry(h.deps, async (ms) => { waits.push(ms); if (waits.length === 2) up = true; });
    expect(result).toBe("recovered"); expect(waits).toEqual([1500, 3000]); expect(h.token).toBe("fresh-token");
  });
  it("a server that stays down is retried a bounded number of times, then reported (token kept)", async () => {
    const h = harness({ token: "keep-me", me: () => "network", quick: QUICK_OK }); const waits: number[] = [];
    expect(await ensureWithRetry(h.deps, async (ms) => { waits.push(ms); })).toBe("unreachable");
    expect(waits).toHaveLength(3); expect(h.token).toBe("keep-me");
  });
  it("unreachable sign-in attempts do not use up the loop limit", async () => {
    const h = harness({ me: () => ({ status: 401 }), quick: () => "network" });
    for (let i = 0; i < MAX_ATTEMPTS + 3; i++) { __resetForTests(); expect(await ensureDevSession(h.deps)).toBe("unreachable"); }
  });
  it("concurrent callers share one recovery (one quick-auth)", async () => {
    const h = harness({ me: () => ({ status: 401 }), quick: QUICK_OK });
    const [a, b, c] = await Promise.all([ensureDevSession(h.deps), ensureDevSession(h.deps), ensureDevSession(h.deps)]);
    expect([a, b, c]).toEqual(["recovered", "recovered", "recovered"]);
    expect(h.calls.filter((c) => c.includes("quick-auth"))).toHaveLength(1);
  });
});

describe("the faction gate after sign-in", () => {
  it("stays open when the server could not be reached or the sign-in failed", () => {
    expect(entryBlocked("unreachable")).toBe(true); expect(entryBlocked("failed")).toBe(true);
  });
  it("continues when signed in, already valid, disabled (production wallet flow) or off", () => {
    for (const r of ["recovered", "valid", "disabled", "off"] as const) expect(entryBlocked(r)).toBe(false);
  });
  it("a slow first sign-in that times out is retried before the gate gives up", async () => {
    let n = 0;
    const h = harness({ me: ME_VALID_FOR("fresh-token"), quick: () => (++n === 1 ? "hang" : QUICK_OK({} as never)) });
    const result = await ensureWithRetry(h.deps, async () => {});
    expect(result).toBe("recovered"); expect(entryBlocked(result)).toBe(false);
  });
});
