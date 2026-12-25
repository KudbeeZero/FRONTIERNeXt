/**
 * Durable mint state against a REAL PostgreSQL, using a throwaway database.
 *
 * Gated on FRONTIER_TEST_PG_ADMIN_URL: an admin connection to a LOCAL server. The spec
 * refuses any non-loopback host, creates its own database, applies the repo's migrator
 * (the baseline plus every migration, including 0019), and drops the database afterwards.
 *
 *   FRONTIER_TEST_PG_ADMIN_URL=postgresql://postgres:<pw>@127.0.0.1:5544/postgres
 */
import { randomUUID } from "node:crypto";
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { and, eq } from "drizzle-orm";
import * as schema from "../../db-schema";

// opsAlerts imports the app's db module, which refuses to load without DATABASE_URL.
vi.mock("../../db", () => ({ db: {} }));

import { createDbMintOperationStore } from "./plotMintOperations";
import { raiseOpsAlertWith } from "./opsAlerts";
import { claimQueueRow, releaseQueueRow } from "./queueLease";

const ADMIN_URL = process.env.FRONTIER_TEST_PG_ADMIN_URL;

function assertLoopback(raw: string): URL {
  const url = new URL(raw);
  if (!["127.0.0.1", "localhost"].includes(url.hostname) || url.search) {
    throw new Error("FRONTIER_TEST_PG_ADMIN_URL must be a plain loopback server URL");
  }
  return url;
}

describe.skipIf(!ADMIN_URL)("durable mint state (disposable local PostgreSQL)", () => {
  const dbName = `frontier_test_mintops_${randomUUID().replace(/-/g, "").slice(0, 10)}`;
  let admin: pg.Client;
  let pool: pg.Pool;
  let database: ReturnType<typeof drizzle<typeof schema>>;
  let store: ReturnType<typeof createDbMintOperationStore>;

  beforeAll(async () => {
    const adminUrl = assertLoopback(ADMIN_URL!);
    admin = new pg.Client({ connectionString: adminUrl.toString() });
    await admin.connect();
    await admin.query(`CREATE DATABASE ${dbName}`);

    const testUrl = new URL(adminUrl.toString());
    testUrl.pathname = `/${dbName}`;
    const { migrate } = await import("../../../script/local/database");
    await migrate(testUrl.toString());

    pool = new pg.Pool({ connectionString: testUrl.toString() });
    database = drizzle(pool, { schema });
    store = createDbMintOperationStore(database as never);
  }, 180_000);

  afterAll(async () => {
    await pool?.end();
    await admin?.query(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
    await admin?.end();
  });

  const queueRow = (over: Record<string, unknown> = {}) => ({
    id: randomUUID(), plotId: Math.floor(Math.random() * 1e9), playerId: "p", buyerAddress: "B",
    status: "pending", attempts: 0, createdAt: 1, updatedAt: 1, ...over,
  });

  it("applied migration 0019: tables, columns and partial unique indexes exist", async () => {
    const tables = await pool.query(
      "select table_name from information_schema.tables where table_schema='public' and table_name in ('plot_mint_operations','ops_alerts')",
    );
    expect(tables.rowCount).toBe(2);
    const columns = await pool.query(
      "select column_name from information_schema.columns where table_name='plot_mint_retry_queue' and column_name in ('incident_at','lease_until')",
    );
    expect(columns.rowCount).toBe(2);
    const idx = await pool.query(
      "select indexname, indexdef from pg_indexes where indexname in ('plot_mint_operations_live_uidx','ops_alerts_open_uidx')",
    );
    expect(idx.rowCount).toBe(2);
    expect(idx.rows.every((r) => /WHERE/i.test(r.indexdef))).toBe(true);
  });

  it("allows exactly one live operation per plot when two processes begin at once", async () => {
    const plotId = 910001;
    const results = await Promise.all([store.begin(plotId, 1), store.begin(plotId, 1), store.begin(plotId, 1)]);
    expect(results.filter((r) => r.kind === "started")).toHaveLength(1);
    expect(results.filter((r) => r.kind === "busy")).toHaveLength(2);
  });

  it("persists the transaction identity and window, and the confirmation", async () => {
    const plotId = 910002;
    const began = await store.begin(plotId, 1);
    if (began.kind !== "started") throw new Error("setup");
    await store.recordSubmitted(began.op.id, { txId: "TX910002", firstValid: 100, lastValid: 1100 }, 2);
    expect(await store.findLive(plotId)).toMatchObject({ phase: "submitted", createTxId: "TX910002", firstValid: 100, lastValid: 1100 });
    await store.recordConfirmed(began.op.id, { assetId: 777777, holder: "ADMIN" }, 3);
    expect(await store.findLive(plotId)).toMatchObject({ phase: "confirmed", assetId: 777777, holder: "ADMIN" });
  });

  it("a confirmed operation keeps its plot slot; an abandoned one frees it", async () => {
    const confirmedPlot = 910003;
    const a = await store.begin(confirmedPlot, 1);
    if (a.kind !== "started") throw new Error("setup");
    await store.recordConfirmed(a.op.id, { assetId: 1 }, 2);
    expect((await store.begin(confirmedPlot, 3)).kind).toBe("busy");

    const abandonedPlot = 910004;
    const b = await store.begin(abandonedPlot, 1);
    if (b.kind !== "started") throw new Error("setup");
    await store.abandon(b.op.id, "never sent", 2);
    expect((await store.begin(abandonedPlot, 3)).kind).toBe("started");
  });

  it("only one of two concurrent refund claims wins", async () => {
    const row = queueRow({ status: "refund_needed" });
    await database.insert(schema.plotMintRetryQueue).values(row as never);
    const claim = () =>
      database
        .update(schema.plotMintRetryQueue)
        .set({ status: "refunding" })
        .where(
          (refundClaimCondition(row.id))
        )
        .returning({ id: schema.plotMintRetryQueue.id });
    const [first, second] = await Promise.all([claim(), claim()]);
    expect(first.length + second.length).toBe(1);
  });

  it("a row lease is exclusive, expires, and can be released only by its holder", async () => {
    const row = queueRow();
    await database.insert(schema.plotMintRetryQueue).values(row as never);
    const dbx = database as never;
    const [a, b] = await Promise.all([claimQueueRow(dbx, row.id, 1_000, 5_000), claimQueueRow(dbx, row.id, 1_000, 5_000)]);
    expect([a, b].filter((x) => x !== null)).toHaveLength(1);
    expect(await claimQueueRow(dbx, row.id, 3_000, 5_000)).toBeNull();      // still leased
    const second = await claimQueueRow(dbx, row.id, 7_000, 5_000);           // the lease expired
    expect(second).toBe(12_000);
    await releaseQueueRow(dbx, row.id, 6_000);                               // a stale holder's release is ignored
    expect(await claimQueueRow(dbx, row.id, 7_001, 5_000)).toBeNull();
    await releaseQueueRow(dbx, row.id, 12_000);                              // the real holder releases
    expect(await claimQueueRow(dbx, row.id, 7_002, 5_000)).toBe(12_002);
  });

  it("the retry route's compare-and-set matches nothing once the worker has moved the row (F4)", async () => {
    const row = queueRow({ status: "refunding" });
    await database.insert(schema.plotMintRetryQueue).values(row as never);
    // The route read 'pending' earlier; the worker has since claimed the refund.
    const stale = await database
      .update(schema.plotMintRetryQueue)
      .set({ status: "pending", attempts: 0 })
      .where(and(eq(schema.plotMintRetryQueue.id, row.id), eq(schema.plotMintRetryQueue.status, "pending")))
      .returning({ id: schema.plotMintRetryQueue.id });
    expect(stale).toHaveLength(0);
    const current = await database
      .update(schema.plotMintRetryQueue)
      .set({ status: "pending", attempts: 0 })
      .where(and(eq(schema.plotMintRetryQueue.id, row.id), eq(schema.plotMintRetryQueue.status, "refunding")))
      .returning({ id: schema.plotMintRetryQueue.id });
    expect(current).toHaveLength(1);
  });

  it("a row that is no longer pending cannot be leased, so a stale snapshot cannot be worked", async () => {
    const row = queueRow({ status: "refunded" });
    await database.insert(schema.plotMintRetryQueue).values(row as never);
    expect(await claimQueueRow(database as never, row.id, 1_000, 5_000)).toBeNull();
  });

  it("one open alert per (kind, subject): repeats count up; an acknowledged alert starts a new one", async () => {
    const dbx = database as never;
    await raiseOpsAlertWith(dbx, { kind: "mint_stuck", subject: "plot-1", message: "first" }, 10);
    await raiseOpsAlertWith(dbx, { kind: "mint_stuck", subject: "plot-1", message: "second" }, 20);
    await raiseOpsAlertWith(dbx, { kind: "mint_stuck", subject: "plot-1", message: "third" }, 30);
    let rows = await database.select().from(schema.opsAlerts).where(eq(schema.opsAlerts.subject, "plot-1"));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ occurrences: 3, message: "third", acknowledgedAt: null });

    await database.update(schema.opsAlerts).set({ acknowledgedAt: 40 }).where(eq(schema.opsAlerts.subject, "plot-1"));
    await raiseOpsAlertWith(dbx, { kind: "mint_stuck", subject: "plot-1", message: "again" }, 50);
    rows = await database.select().from(schema.opsAlerts).where(eq(schema.opsAlerts.subject, "plot-1"));
    expect(rows).toHaveLength(2);
  });

  // The same conditional the worker's refund claim uses.
  function refundClaimCondition(id: string) {
    return and(eq(schema.plotMintRetryQueue.id, id), eq(schema.plotMintRetryQueue.status, "refund_needed"));
  }
});

