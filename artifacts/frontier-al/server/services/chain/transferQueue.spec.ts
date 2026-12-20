import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";

const queueMock = vi.hoisted(() => {
  const state: { rows: Array<Record<string, any>>; failSentUpdateOnce: boolean } = {
    rows: [],
    failSentUpdateOnce: false,
  };
  const insertValues = vi.fn(async (values: Record<string, unknown>) => {
    state.rows.push({ ...values });
  });
  const db = {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(async () => state.rows
          .filter((row) => ["pending", "preparing", "sending"].includes(row.status))
          .map((row) => ({ ...row }))),
      })),
    })),
    insert: vi.fn(() => ({ values: insertValues })),
    update: vi.fn(() => ({
      set: vi.fn((values: Record<string, unknown>) => ({
        where: vi.fn(async () => {
          if (values.status === "sent" && state.failSentUpdateOnce) {
            state.failSentUpdateOnce = false;
            throw new Error("simulated status write failure after transfer");
          }
          const row = state.rows[0];
          if (!row) return { rowCount: 0 };
          if (values.status === "preparing" && row.status !== "pending") return { rowCount: 0 };
          if (values.status === "sending" && row.status !== "preparing") return { rowCount: 0 };
          if (values.status === "pending" && row.status !== "preparing" && row.status !== "sending") {
            return { rowCount: 0 };
          }
          if (values.status === "sent" && row.status !== "sending") {
            return { rowCount: 0 };
          }
          Object.assign(row, values);
          return { rowCount: 1 };
        }),
      })),
    })),
  };
  return { state, insertValues, db };
});

vi.mock("../../db", () => ({ db: queueMock.db }));
vi.mock("../../dbHaltMiddleware", () => ({ isDbHalted: () => false }));
vi.mock("./asa", () => ({
  getAscendAsaId: vi.fn(() => 1234),
  isAddressOptedIn: vi.fn(async () => true),
  inspectAscendTransfer: vi.fn(async () => "pending"),
  transferAsa: vi.fn(async (_address: string, _amount: number, options?: any) => {
    await options?.onSubmitted?.({ txId: "TX-LOCAL-STUB", firstValidRound: 10, lastValidRound: 20 });
    return "TX-LOCAL-STUB";
  }),
}));

import { fromMicroASCEND, toMicroASCEND } from "../../storage/game-rules";
import { pendingAscendTransfers } from "../../db-schema";
import { enqueueAscendTransfer, drainAscendTransfers } from "./transferQueue";
import { getAscendAsaId, inspectAscendTransfer, isAddressOptedIn, transferAsa } from "./asa";

function addPendingTransfer(overrides: Record<string, unknown> = {}) {
  const now = Date.now();
  queueMock.state.rows.push({
    id: "queue-local-1",
    recipientAddress: "ADDR_LOCAL_TEST",
    recipientPlayerId: "player-local-test",
    amount: 0.25,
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
  });
}

describe("ASCEND transfer queue local logic", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    queueMock.state.rows.length = 0;
    queueMock.state.failSentUpdateOnce = false;
    vi.mocked(getAscendAsaId).mockReturnValue(1234);
    vi.mocked(isAddressOptedIn).mockResolvedValue(true);
    vi.mocked(inspectAscendTransfer).mockResolvedValue("pending");
    vi.mocked(transferAsa).mockImplementation(async (_address, _amount, options) => {
      await options?.onSubmitted?.({ txId: "TX-LOCAL-STUB", firstValidRound: 10, lastValidRound: 20 });
      return "TX-LOCAL-STUB";
    });
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => vi.restoreAllMocks());

  it("preserves a fractional claim amount in a fractional-capable queue column", async () => {
    const amount = fromMicroASCEND(toMicroASCEND(0.25));
    await enqueueAscendTransfer({
      recipientAddress: "ADDR_LOCAL_TEST",
      recipientPlayerId: "player-local-test",
      amount,
      reason: "claim_ascend",
    });

    expect(queueMock.insertValues).toHaveBeenCalledWith(expect.objectContaining({ amount: "0.250000" }));
    expect(pendingAscendTransfers.amount.getSQLType()).toBe("numeric(20, 6)");
  });

  it("converts the database numeric amount back to a number before transfer", async () => {
    addPendingTransfer({ amount: "0.250000" });

    await drainAscendTransfers();

    expect(transferAsa).toHaveBeenCalledWith("ADDR_LOCAL_TEST", 0.25, expect.any(Object));
  });

  it("sends a row only once when two drains overlap", async () => {
    addPendingTransfer();
    let releaseTransfer!: () => void;
    const transferGate = new Promise<void>((resolve) => { releaseTransfer = resolve; });
    vi.mocked(transferAsa).mockImplementation(async (_address, _amount, options) => {
      await options?.onSubmitted?.({ txId: "TX-LOCAL-STUB", firstValidRound: 10, lastValidRound: 20 });
      await transferGate;
      return "TX-LOCAL-STUB";
    });

    const firstDrain = drainAscendTransfers();
    const secondDrain = drainAscendTransfers();
    await vi.waitFor(() => expect(transferAsa).toHaveBeenCalled());
    await new Promise((resolve) => setTimeout(resolve, 0));
    const sendsWhileTransferIsSlow = vi.mocked(transferAsa).mock.calls.length;
    releaseTransfer();
    await Promise.all([firstDrain, secondDrain]);

    expect(sendsWhileTransferIsSlow).toBe(1);
  });

  it("does not resend after the chain call succeeds but the sent-status write fails", async () => {
    addPendingTransfer();
    queueMock.state.failSentUpdateOnce = true;
    vi.mocked(inspectAscendTransfer).mockResolvedValue("confirmed");

    await drainAscendTransfers();
    await drainAscendTransfers();

    expect(inspectAscendTransfer).toHaveBeenCalledWith("TX-LOCAL-STUB", 10, 20);
    expect(queueMock.state.rows[0].status).toBe("sent");
    expect(transferAsa).toHaveBeenCalledTimes(1);
  });

  it("records the transaction id and validity window before chain submission", async () => {
    addPendingTransfer();
    let rowAtSubmission: Record<string, any> | undefined;
    vi.mocked(transferAsa).mockImplementation(async (_address, _amount, options) => {
      await options?.onSubmitted?.({ txId: "TX-PRE-SUBMIT", firstValidRound: 30, lastValidRound: 50 });
      rowAtSubmission = { ...queueMock.state.rows[0] };
      return "TX-PRE-SUBMIT";
    });

    await drainAscendTransfers();

    expect(rowAtSubmission).toMatchObject({
      status: "sending",
      txId: "TX-PRE-SUBMIT",
      firstValidRound: 30,
      lastValidRound: 50,
    });
  });

  it("marks a confirmed sending row sent without sending it again", async () => {
    addPendingTransfer({
      status: "sending",
      txId: "TX-CONFIRMED",
      firstValidRound: 30,
      lastValidRound: 50,
    });
    vi.mocked(inspectAscendTransfer).mockResolvedValue("confirmed");

    await drainAscendTransfers();

    expect(inspectAscendTransfer).toHaveBeenCalledWith("TX-CONFIRMED", 30, 50);
    expect(queueMock.state.rows[0].status).toBe("sent");
    expect(transferAsa).not.toHaveBeenCalled();
  });

  it("waits while a previously submitted transfer may still confirm", async () => {
    addPendingTransfer({
      status: "sending",
      txId: "TX-STILL-VALID",
      firstValidRound: 30,
      lastValidRound: 50,
    });

    await drainAscendTransfers();

    expect(inspectAscendTransfer).toHaveBeenCalledWith("TX-STILL-VALID", 30, 50);
    expect(queueMock.state.rows[0].status).toBe("sending");
    expect(transferAsa).not.toHaveBeenCalled();
  });

  it("only retries an expired transfer after the chain check proves its window passed", async () => {
    addPendingTransfer({
      status: "sending",
      txId: "TX-EXPIRED",
      firstValidRound: 30,
      lastValidRound: 50,
    });
    vi.mocked(inspectAscendTransfer).mockResolvedValueOnce("expired");

    await drainAscendTransfers();

    expect(inspectAscendTransfer).toHaveBeenCalledWith("TX-EXPIRED", 30, 50);
    expect(queueMock.state.rows[0].status).toBe("pending");
    expect(transferAsa).not.toHaveBeenCalled();

    await drainAscendTransfers();

    expect(queueMock.state.rows[0].status).toBe("sent");
    expect(transferAsa).toHaveBeenCalledTimes(1);
  });

  it("keeps legacy sending rows without a transaction id for manual reconciliation", async () => {
    addPendingTransfer({ status: "sending", txId: null, firstValidRound: null, lastValidRound: null });

    await drainAscendTransfers();

    expect(queueMock.state.rows[0].status).toBe("sending");
    expect(inspectAscendTransfer).not.toHaveBeenCalled();
    expect(transferAsa).not.toHaveBeenCalled();
  });

  it("returns an interrupted preparation claim to pending because no chain submit began", async () => {
    addPendingTransfer({ status: "preparing", updatedAt: Date.now() - 61_000 });

    await drainAscendTransfers();

    expect(queueMock.state.rows[0].status).toBe("pending");
    expect(inspectAscendTransfer).not.toHaveBeenCalled();
    expect(transferAsa).not.toHaveBeenCalled();
  });

  it("keeps an unopted transfer retryable after attempt 20 and sends after opt-in", async () => {
    addPendingTransfer();
    vi.mocked(isAddressOptedIn).mockResolvedValue(false);

    for (let attempt = 0; attempt < 25; attempt += 1) {
      await drainAscendTransfers();
    }

    expect(queueMock.state.rows[0].status).toBe("pending");
    expect(queueMock.state.rows[0].attempts).toBe(20);
    expect(transferAsa).not.toHaveBeenCalled();

    vi.mocked(isAddressOptedIn).mockResolvedValue(true);
    await drainAscendTransfers();

    expect(queueMock.state.rows[0].status).toBe("sent");
    expect(transferAsa).toHaveBeenCalledTimes(1);
  });

  it("adds durable transaction validity columns in the transfer queue migration", () => {
    const migration = readFileSync(
      new URL("../../../migrations/0018_pending_frontier_transfer_fractional_amount.sql", import.meta.url),
      "utf8",
    );

    expect(pendingAscendTransfers.firstValidRound).toBeDefined();
    expect(pendingAscendTransfers.lastValidRound).toBeDefined();
    expect(migration).toContain('USING "amount"::numeric(20, 6)');
    expect(migration).not.toMatch(/amount\s*\*\s*1000000/i);
    expect(migration).toContain('ADD COLUMN IF NOT EXISTS "first_valid_round" bigint');
    expect(migration).toContain('ADD COLUMN IF NOT EXISTS "last_valid_round" bigint');
  });
});
