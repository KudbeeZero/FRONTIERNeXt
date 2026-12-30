import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { Client, Pool } from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "../../db-schema";
import { pendingAscendTransfers } from "../../db-schema";

const databaseMock = vi.hoisted(() => ({ db: undefined as any }));
const chainMock = vi.hoisted(() => ({
  getAscendAsaId: vi.fn(() => 1234),
  isAddressOptedIn: vi.fn(async () => true),
  inspectAscendTransfer: vi.fn(async () => "pending" as "confirmed" | "pending" | "expired"),
  transferAsa: vi.fn(async (_address: string, _amount: number, options?: any) => {
    await options?.onSubmitted?.({ txId: "TX-DB-STUB", firstValidRound: 10, lastValidRound: 20 });
    return "TX-DB-STUB";
  }),
}));

vi.mock("../../db", () => ({ db: databaseMock.db }));
vi.mock("./asa", () => chainMock);

const BASE = process.env.DATABASE_URL;

// Runs with every other *.db.spec.ts, in a database made and dropped here. It used to ask for a port and a database name
// that the test guard refuses (testing/testEnvGuard.ts), so it was always skipped.
describe.skipIf(!BASE)("ASCEND transfer queue (Postgres)", () => {
  const name = `queue_${randomUUID().slice(0, 8)}`;
  const url = () => { const u = new URL(BASE!); u.pathname = `/${name}`; return u.toString(); };
  const asAdmin = async (sql: (n: string) => string) => { const c = new Client({ connectionString: BASE }); await c.connect(); await c.query(sql(c.escapeIdentifier(name))); await c.end(); };
  let pool: Pool;
  let enqueueAscendTransfer: typeof import("./transferQueue").enqueueAscendTransfer;
  let drainAscendTransfers: typeof import("./transferQueue").drainAscendTransfers;
  const seededIds: string[] = [];
  const seededAddresses: string[] = [];

  beforeAll(async () => {
    await asAdmin((n) => `CREATE DATABASE ${n}`);
    const { migrate } = await import("../../../script/local/database");
    await migrate(url());
    pool = new Pool({ connectionString: url() });
    databaseMock.db = drizzle(pool, { schema });
    ({ enqueueAscendTransfer, drainAscendTransfers } = await import("./transferQueue"));
  }, 60_000);

  afterAll(async () => {
    await pool?.end();
    await asAdmin((n) => `DROP DATABASE IF EXISTS ${n} WITH (FORCE)`);
  });

  afterEach(async () => {
    if (pool && (seededIds.length > 0 || seededAddresses.length > 0)) {
      await pool.query(
        "DELETE FROM pending_frontier_transfers WHERE id = ANY($1::text[]) OR recipient_address = ANY($2::text[])",
        [seededIds, seededAddresses],
      );
      seededIds.length = 0;
      seededAddresses.length = 0;
    }
    vi.restoreAllMocks();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    chainMock.getAscendAsaId.mockReturnValue(1234);
    chainMock.isAddressOptedIn.mockResolvedValue(true);
    chainMock.inspectAscendTransfer.mockResolvedValue("pending");
    chainMock.transferAsa.mockImplementation(async (_address, _amount, options) => {
      await options?.onSubmitted?.({ txId: "TX-DB-STUB", firstValidRound: 10, lastValidRound: 20 });
      return "TX-DB-STUB";
    });
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  async function insertQueueRow(overrides: Record<string, unknown> = {}) {
    const id = `queue-db-${randomUUID()}`;
    const address = `ADDR_DB_${randomUUID()}`;
    const now = Date.now();
    const row = {
      id,
      recipientAddress: address,
      recipientPlayerId: "player-db-test",
      amount: "0.250000",
      reason: "claim_ascend",
      status: "pending",
      attempts: 0,
      lastError: null,
      txId: null,
      firstValidRound: null,
      lastValidRound: null,
      createdAt: now,
      updatedAt: now,
      ...overrides,
    };
    seededIds.push(id);
    seededAddresses.push(address);
    await pool.query(
      `INSERT INTO pending_frontier_transfers
        (id, recipient_address, recipient_player_id, amount, reason, status, attempts,
         last_error, tx_id, first_valid_round, last_valid_round, created_at, updated_at)
       VALUES ($1, $2, $3, $4::numeric(20, 6), $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
      [
        row.id, row.recipientAddress, row.recipientPlayerId, row.amount, row.reason,
        row.status, row.attempts, row.lastError, row.txId, row.firstValidRound,
        row.lastValidRound, row.createdAt, row.updatedAt,
      ],
    );
    return row;
  }

  it("inserts and reads a fractional claim amount as numeric(20,6)", async () => {
    const address = `ADDR_DB_${randomUUID()}`;
    seededAddresses.push(address);

    await enqueueAscendTransfer({
      recipientAddress: address,
      amount: 0.25,
      reason: "claim_ascend",
    });

    const result = await pool.query(
      "SELECT amount::text AS amount FROM pending_frontier_transfers WHERE recipient_address = $1",
      [address],
    );
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0].amount).toBe("0.250000");
  });

  it("uses the database claim so two drains submit only once", async () => {
    const row = await insertQueueRow();
    let releaseTransfer!: () => void;
    const transferGate = new Promise<void>((resolve) => { releaseTransfer = resolve; });
    chainMock.transferAsa.mockImplementation(async (_address, _amount, options) => {
      await options?.onSubmitted?.({ txId: `TX-${row.id}`, firstValidRound: 10, lastValidRound: 20 });
      await transferGate;
      return `TX-${row.id}`;
    });

    const first = drainAscendTransfers();
    const second = drainAscendTransfers();
    await vi.waitFor(() => expect(chainMock.transferAsa).toHaveBeenCalledTimes(1));
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(chainMock.transferAsa).toHaveBeenCalledTimes(1);
    releaseTransfer();
    await Promise.all([first, second]);

    const result = await pool.query("SELECT status FROM pending_frontier_transfers WHERE id = $1", [row.id]);
    expect(result.rows[0].status).toBe("sent");
  });

  it("reconciles a confirmed sending row without another transfer", async () => {
    const row = await insertQueueRow({
      status: "sending",
      txId: "TX-CONFIRMED-DB",
      firstValidRound: 10,
      lastValidRound: 20,
    });
    chainMock.inspectAscendTransfer.mockResolvedValue("confirmed");

    await drainAscendTransfers();

    const result = await pool.query("SELECT status FROM pending_frontier_transfers WHERE id = $1", [row.id]);
    expect(result.rows[0].status).toBe("sent");
    expect(chainMock.transferAsa).not.toHaveBeenCalled();
  });

  it("retains the opt-in retry and sends once the recipient opts in", async () => {
    const row = await insertQueueRow();
    chainMock.isAddressOptedIn.mockResolvedValue(false);

    for (let attempt = 0; attempt < 20; attempt += 1) await drainAscendTransfers();

    const pending = await pool.query(
      "SELECT status, attempts, last_error FROM pending_frontier_transfers WHERE id = $1",
      [row.id],
    );
    expect(pending.rows[0]).toEqual({ status: "pending", attempts: 20, last_error: "not_opted_in" });

    chainMock.isAddressOptedIn.mockResolvedValue(true);
    await drainAscendTransfers();

    const sent = await pool.query("SELECT status FROM pending_frontier_transfers WHERE id = $1", [row.id]);
    expect(sent.rows[0].status).toBe("sent");
    expect(chainMock.transferAsa).toHaveBeenCalledTimes(1);
  });
});
