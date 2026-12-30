/**
 * The paid purchase request end to end: the real server in its own process, a database this file creates and
 * drops, and a mock chain. TestNet configuration with both chain addresses on this machine; no real payment.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import { spawn, type ChildProcess } from "node:child_process";
import { createServer } from "node:net";
import { Pool, Client } from "pg";
import algosdk from "algosdk";
import { startMockChain } from "../../script/local/mock-chain";

const BASE = process.env.DATABASE_URL;
const PRICE = 0.5;
const ADMIN_KEY = "harness-admin-key-not-a-secret";
const SECRET = "harness-session-secret-not-a-secret";

const freePort = () => new Promise<number>((resolve) => {
  const s = createServer().listen(0, "127.0.0.1", () => { const { port } = s.address() as any; s.close(() => resolve(port)); });
});

describe.skipIf(!BASE)("paid land purchase, end to end (mock chain)", () => {
  const name = `paye2e_${randomUUID().slice(0, 8)}`;
  const admin = algosdk.generateAccount();
  let chain: Awaited<ReturnType<typeof startMockChain>>;
  let pool: Pool;
  let child: ChildProcess | null = null;
  let base = "";
  let log = "";
  let plot = 100;

  const dbUrl = (database: string) => { const u = new URL(BASE!); u.pathname = `/${database}`; return u.toString(); };

  async function start() {
    const port = await freePort();
    base = `http://127.0.0.1:${port}`;
    const env: Record<string, string | undefined> = {
      ...process.env,
      DATABASE_URL: dbUrl(name), NEON_DATABASE_URL: undefined, PORT: String(port), NODE_ENV: "development", SERVE_BUILT_CLIENT: "true",
      ALGORAND_NETWORK: "testnet", ALGOD_URL: chain.url, INDEXER_URL: chain.url, APP_ENV: undefined,
      ALGORAND_ADMIN_MNEMONIC: algosdk.secretKeyToMnemonic(admin.sk), ALGORAND_ADMIN_ADDRESS: admin.addr.toString(),
      SESSION_SECRET: SECRET, ADMIN_KEY, PUBLIC_BASE_URL: base, FREE_PURCHASES: "false", ATOMIC_PURCHASE: "false",
      AI_ENABLED: "false", UPSTASH_REDIS_REST_URL: undefined, UPSTASH_REDIS_REST_TOKEN: undefined,
    };
    child = spawn(process.execPath, ["node_modules/tsx/dist/cli.mjs", "server/index.ts"], { env: env as NodeJS.ProcessEnv });
    log = "";
    child.stdout!.on("data", (d) => (log += d));
    child.stderr!.on("data", (d) => (log += d));
    for (let i = 0; i < 300; i++) {
      if (child.exitCode !== null) break;
      try { if ((await fetch(`${base}/health`)).ok) return; } catch { /* not listening yet */ }
      await new Promise((r) => setTimeout(r, 200));
    }
    throw new Error(`server did not start:\n${log.slice(-3000)}`);
  }
  async function stop() {
    if (!child || child.exitCode !== null) return;
    const gone = new Promise((r) => child!.once("exit", r));
    child.kill("SIGKILL");
    await gone;
  }

  beforeAll(async () => {
    const server = new Client({ connectionString: BASE });
    await server.connect();
    await server.query(`CREATE DATABASE ${name}`);
    await server.end();
    const { migrate } = await import("../../script/local/database");
    await migrate(dbUrl(name));
    pool = new Pool({ connectionString: dbUrl(name) });
    await pool.query("INSERT INTO game_meta (id, initialized, current_turn, last_update_ts) VALUES (1, true, 1, 0)");
    chain = await startMockChain();
    await start();
  }, 120_000);

  afterAll(async () => {
    await stop();
    await chain?.close();
    await pool?.end();
    const server = new Client({ connectionString: BASE });
    await server.connect();
    await server.query(`DROP DATABASE ${name} WITH (FORCE)`);
    await server.end();
  }, 60_000);

  async function player() {
    const id = randomUUID();
    const address = algosdk.generateAccount().addr.toString();
    await pool.query("INSERT INTO players (id, address, name) VALUES ($1,$2,'P')", [id, address]);
    process.env.SESSION_SECRET = SECRET;
    const { signSession } = await import("../auth");
    return { id, address, token: signSession({ playerId: id, address } as any) };
  }
  async function forSale() {
    const id = randomUUID();
    plot += 1;
    await pool.query("INSERT INTO parcels (id, plot_id, lat, lng, biome, richness, purchase_price_algo, last_frontier_claim_ts) VALUES ($1,$2,0,0,'plains',50,$3,0)", [id, plot, PRICE]);
    return { id, plotId: plot };
  }
  type P = Awaited<ReturnType<typeof player>>;
  type L = Awaited<ReturnType<typeof forSale>>;
  /** A payment the mock chain knows about, made by this player for this plot. */
  function payment(p: P, l: L, txId = randomUUID()) {
    chain.pay({ txId, sender: p.address, receiver: admin.addr.toString(), amountMicroAlgo: PRICE * 1e6, plotId: l.plotId });
    return txId;
  }
  /** The operator's wallet paying a buyer back, as the mock chain records it. */
  const refundOnChain = (p: P, txId: string, amountMicroAlgo = PRICE * 1e6) =>
    chain.pay({ txId, sender: admin.addr.toString(), receiver: p.address, amountMicroAlgo, plotId: 0 });
  async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const r = await fetch(base + path, { method, headers: { "content-type": "application/json", ...headers }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json().catch(() => ({})) as any };
  }
  const bearer = (p: P) => ({ authorization: `Bearer ${p.token}` });
  const buy = (p: P, l: L, algoPaymentTxId: string) => call("POST", "/api/actions/purchase", { playerId: p.id, parcelId: l.id, algoPaymentTxId }, bearer(p));
  const owner = async (l: L) => (await pool.query("SELECT owner_id FROM parcels WHERE id=$1", [l.id])).rows[0].owner_id;
  const captured = async (p: P) => (await pool.query("SELECT territories_captured n FROM players WHERE id=$1", [p.id])).rows[0].n;
  const reviews = async (p: P) => (await call("GET", `/api/purchase-recovery?playerId=${p.id}`, undefined, bearer(p))).body.items ?? [];
  const resolve = (body: unknown, key = ADMIN_KEY) => call("POST", "/api/admin/purchase-recovery/resolve", body, { "x-admin-key": key });

  it("grants a paid plot, and a repeat of the request changes nothing", async () => {
    const [p, l] = [await player(), await forSale()];
    const tx = payment(p, l);
    expect((await buy(p, l, tx)).status).toBe(200);
    const again = await buy(p, l, tx);
    expect([again.status, again.body.alreadyGranted]).toEqual([200, true]);
    expect([await owner(l), await captured(p)]).toEqual([p.id, 1]);
  });

  it("finishes later when the chain did not yet show the payment", async () => {
    const [p, l] = [await player(), await forSale()];
    const tx = randomUUID();
    const early = await buy(p, l, tx);
    expect([early.status, early.body.code]).toEqual([402, "payment_unverified"]);
    payment(p, l, tx);
    expect((await buy(p, l, tx)).status).toBe(200);
    expect(await owner(l)).toBe(p.id);
  });

  it("leaves the payment usable when the claim breaks part way, and across a restart", async () => {
    const [p, l] = [await player(), await forSale()];
    const tx = payment(p, l);
    await pool.query(`CREATE FUNCTION refuse_count() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'write refused'; END $$;
      CREATE TRIGGER refuse_count BEFORE UPDATE ON players FOR EACH ROW WHEN (NEW.territories_captured > OLD.territories_captured) EXECUTE FUNCTION refuse_count()`);
    try {
      expect((await buy(p, l, tx)).status).toBeGreaterThanOrEqual(400);
    } finally {
      await pool.query("DROP TRIGGER refuse_count ON players; DROP FUNCTION refuse_count()");
    }
    expect(await owner(l)).toBeNull();
    await stop();
    await start();
    expect((await buy(p, l, tx)).status).toBe(200);
    await stop();
    await start();
    expect((await buy(p, l, tx)).body.alreadyGranted).toBe(true);
    expect([await owner(l), await captured(p)]).toEqual([p.id, 1]);
  }, 120_000);

  it("refuses a payment made for a different plot", async () => {
    const [p, meant, other] = [await player(), await forSale(), await forSale()];
    const tx = payment(p, meant);
    expect((await buy(p, other, tx)).status).toBe(402);
    expect(await owner(other)).toBeNull();
  });

  it("opens one durable refund review when the plot cannot be granted, and settles it once", async () => {
    const [first, late, l, spare] = [await player(), await player(), await forSale(), await forSale()];
    const tx = payment(late, l);
    expect((await buy(first, l, payment(first, l))).status).toBe(200);
    for (let i = 0; i < 2; i++) {
      const refused = await buy(late, l, tx);
      expect([refused.status, refused.body.code]).toEqual([409, "recovery_required"]);
    }
    await stop();
    await start();
    const [item, ...more] = await reviews(late);
    expect(more).toEqual([]);
    expect(item).toMatchObject({ txId: tx, parcelId: l.id, state: "recovery_required", amountMicroAlgo: PRICE * 1e6, network: "testnet" });
    // The payment cannot buy anything else while it is under review.
    expect((await buy(late, spare, tx)).status).toBeGreaterThanOrEqual(400);
    expect(await owner(spare)).toBeNull();
    // Only the purchaser sees it, and only an operator settles it.
    expect((await call("GET", `/api/purchase-recovery?playerId=${late.id}`, undefined, bearer(first))).status).toBe(403);
    const refund = { txId: tx, resolution: "refunded", refundTxId: randomUUID(), note: "sent by hand" };
    expect((await resolve(refund, "wrong")).status).toBeGreaterThanOrEqual(401);
    expect((await resolve({ ...refund, refundTxId: "" })).status).toBe(400);
    // Recorded as refunded only once the chain shows the money going back, in full, to the buyer.
    expect((await resolve(refund)).status).toBe(402);
    refundOnChain(late, refund.refundTxId, PRICE * 1e6 - 1);
    expect((await resolve(refund)).status).toBe(402);
    expect((await reviews(late))[0].state).toBe("recovery_required");
    refundOnChain(late, refund.refundTxId);
    expect((await resolve(refund)).status).toBe(200);
    expect((await resolve({ ...refund, refundTxId: randomUUID() })).status).toBe(409);
    expect((await reviews(late))[0]).toMatchObject({ state: "refunded", refundTxId: refund.refundTxId });
    const audit = await pool.query("SELECT event FROM chain_events WHERE tx_id=$1 AND event LIKE 'recovery_%' ORDER BY created_at", [tx]);
    expect(audit.rows.map((r) => r.event)).toEqual(["recovery_opened", "recovery_resolved"]);
  }, 120_000);

  it("does not record one refund against two payments", async () => {
    const [first, late, l] = [await player(), await player(), await forSale()];
    expect((await buy(first, l, payment(first, l))).status).toBe(200);
    const [a, b] = [payment(late, l), payment(late, l)];
    await buy(late, l, a);
    await buy(late, l, b);
    const refundTxId = randomUUID();
    refundOnChain(late, refundTxId);
    expect((await resolve({ txId: a, resolution: "refunded", refundTxId })).status).toBe(200);
    expect((await resolve({ txId: b, resolution: "refunded", refundTxId })).status).toBe(409);
  });

  /** A player who can afford an officer, and an officer payment the mock chain knows about. */
  async function officerBuyer() {
    const p = await player();
    await pool.query("UPDATE players SET frntr_balance_micro = 1000000000000 WHERE id=$1", [p.id]);
    return p;
  }
  const officerPayment = (p: P, tier = "sentinel", txId = randomUUID()) => {
    chain.pay({ txId, sender: p.address, receiver: admin.addr.toString(), amountMicroAlgo: 500_000, plotId: 0, note: { game: "FRONTIER", action: "mint_commander", tier } });
    return txId;
  };
  const mint = (p: P, algoPaymentTxId: string, tier = "sentinel") => call("POST", "/api/actions/mint-avatar", { playerId: p.id, tier, algoPaymentTxId }, bearer(p));
  const officers = async (p: P) => ((await pool.query("SELECT commanders FROM players WHERE id=$1", [p.id])).rows[0].commanders ?? []).length;

  it("mints one officer per payment, and a repeat of the request mints nothing more", async () => {
    const p = await officerBuyer();
    const tx = officerPayment(p);
    expect((await mint(p, tx)).status).toBe(200);
    const again = await mint(p, tx);
    expect([again.status, again.body.alreadyGranted]).toEqual([200, true]);
    expect(await officers(p)).toBe(1);
  });

  it("leaves an officer payment usable when the mint breaks part way", async () => {
    const p = await officerBuyer();
    const tx = officerPayment(p);
    await pool.query(`CREATE FUNCTION refuse_mint() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'write refused'; END $$;
      CREATE TRIGGER refuse_mint BEFORE UPDATE ON players FOR EACH ROW WHEN (NEW.commanders::text IS DISTINCT FROM OLD.commanders::text) EXECUTE FUNCTION refuse_mint()`);
    try {
      expect((await mint(p, tx)).status).toBeGreaterThanOrEqual(400);
    } finally {
      await pool.query("DROP TRIGGER refuse_mint ON players; DROP FUNCTION refuse_mint()");
    }
    expect((await pool.query("SELECT 1 FROM redeemed_payments WHERE tx_id=$1", [tx])).rowCount).toBe(0);
    expect((await mint(p, tx)).status).toBe(200);
    expect(await officers(p)).toBe(1);
  });

  it("refuses a land payment, or another tier's payment, for an officer", async () => {
    const [p, l] = [await officerBuyer(), await forSale()];
    for (const tx of [payment(p, l), officerPayment(p, "reaper")]) {
      const refused = await mint(p, tx);
      expect([refused.status, refused.body.code]).toEqual([402, "payment_unverified"]);
    }
    expect(await officers(p)).toBe(0);
  });
});
