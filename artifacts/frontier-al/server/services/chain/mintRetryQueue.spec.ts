/**
 * server/services/chain/mintRetryQueue.spec.ts
 *
 * Unit tests for the Plot NFT mint retry queue (M1-5).
 *
 * Tests the core logic without requiring a real database:
 *  - enqueuePlotMintRetry inserts correct row shape
 *  - drainPlotMintRetries handles mint success + delivery success
 *  - drainPlotMintRetries handles mint failure and retries
 *  - drainPlotMintRetries escalates to refund after MAX_ATTEMPTS
 *  - drainPlotMintRetries handles idempotency hits (already minted)
 *
 * All DB and chain interactions are mocked.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

// update().set().where() is awaitable, and a conditional claim reads back rows via .returning().
let claimWins = true;
const whereResult = () =>
  Object.assign(Promise.resolve(undefined), {
    returning: vi.fn().mockImplementation(async () => (claimWins ? [{ id: "claimed" }] : [])),
  });

// Mock the database
const mockSelect = vi.fn();
const mockInsert = vi.fn();
const mockUpdate = vi.fn();

vi.mock("../../db", () => ({
  db: {
    select: () => mockSelect(),
    insert: (table: any) => mockInsert(table),
    update: (table: any) => mockUpdate(table),
  },
}));

// Mock the chain services
vi.mock("./land", () => ({
  mintLandNft: vi.fn(),
  attemptDelivery: vi.fn(),
  // Default: the chain was checked and holds no ASA, so a refund is allowed.
  reconcilePlotAsset: vi.fn().mockResolvedValue({ kind: "clear" }),
}));

vi.mock("./refund", () => ({
  refundAlgoPayment: vi.fn(),
}));

vi.mock("./queueLease", () => ({
  claimQueueRow: vi.fn().mockResolvedValue(true),
  releaseQueueRow: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("./opsAlerts", () => ({
  raiseOpsAlert: vi.fn().mockResolvedValue(undefined),
}));

// What the chain says each payment transaction paid. The refund amount comes from here.
const chainPayments = vi.hoisted(() => ({
  amounts: new Map<string, number>([
    ["TX123", 1000000], ["PAY_TX_R", 2000000], ["PAY_S", 3000000], ["PAY_C", 1000000],
    ["PAY_H", 1000000], ["PAY_T", 1000000],
  ]),
}));
vi.mock("./commander", () => ({
  verifyAlgoPayment: vi.fn(async ({ txId }: { txId: string }) => {
    const amount = chainPayments.amounts.get(txId);
    if (amount === undefined) throw new Error(`payment ${txId} not found`);
    return { amountMicroAlgo: amount };
  }),
}));

import { db } from "../../db";
import { mintLandNft, attemptDelivery } from "./land";
import { refundAlgoPayment } from "./refund";
import { claimQueueRow, releaseQueueRow } from "./queueLease";
import { raiseOpsAlert } from "./opsAlerts";
import { enqueuePlotMintRetry, drainPlotMintRetries, sweepStuckRefunds, __resetDrainStateForTests } from "./mintRetryQueue";
import { verifyAlgoPayment } from "./commander";

// The existing refund tests exercise the automatic refund path, which is opt-in.
process.env.AUTO_PLOT_REFUND = "true";
import { plotMintRetryQueue } from "../../db-schema";

describe("mintRetryQueue", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    claimWins = true;
    __resetDrainStateForTests();
    
    // Set required env vars
    process.env.PUBLIC_BASE_URL = "https://test.frontieralgo.xyz";
    
    // Setup default mock chains
    mockInsert.mockReturnValue({
      values: vi.fn().mockReturnValue({
        onConflictDoUpdate: vi.fn().mockResolvedValue(undefined),
      }),
    });
    
    mockUpdate.mockReturnValue({
      set: vi.fn().mockReturnValue({
        where: vi.fn().mockImplementation(() => whereResult()),
      }),
    });
  });

  describe("enqueuePlotMintRetry", () => {
    it("inserts a pending row with correct shape", async () => {
      const params = {
        plotId: 42,
        playerId: "player-123",
        buyerAddress: "BUYER_ADDR",
        algoPaymentTxId: "TX123",
        amountMicroAlgos: 1000000,
      };

      // Mock query chain: check for existing row (returns empty)
      mockSelect
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([]),
            }),
          }),
        });

      await enqueuePlotMintRetry(params);

      expect(mockInsert).toHaveBeenCalledWith(plotMintRetryQueue);
      const valuesCall = mockInsert.mock.results[0].value.values;
      expect(valuesCall).toHaveBeenCalledWith(
        expect.objectContaining({
          plotId: 42,
          playerId: "player-123",
          buyerAddress: "BUYER_ADDR",
          status: "pending",
          attempts: 0,
        })
      );
    });
  });

  describe("drainPlotMintRetries", () => {
    it("handles mint success + delivery success", async () => {
      const mockRow = {
        id: "retry-1",
        plotId: 42,
        playerId: "player-123",
        buyerAddress: "BUYER_ADDR",
        algoPaymentTxId: "TX123",
        amountMicroAlgos: 1000000,
        status: "pending",
        attempts: 0,
        lastError: null,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };

      // Mock query chain: select pending rows (no .limit())
      mockSelect
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue([mockRow]),
          }),
        })
        // Mock query chain: check idempotency (has .limit())
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([]),
            }),
          }),
        })
        // Mock query chain: check plotNfts (has .limit())
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([]),
            }),
          }),
        });

      // Mock mint success
      (mintLandNft as any).mockResolvedValue({
        assetId: 777,
        createTxId: "MINT_TX",
        mintedToAddress: "ADMIN_ADDR",
      });

      // Mock delivery success
      (attemptDelivery as any).mockResolvedValue({ delivered: true });

      await drainPlotMintRetries();

      expect(mintLandNft).toHaveBeenCalledWith(
        expect.objectContaining({ plotId: 42, receiverAddress: "BUYER_ADDR" })
      );
      expect(attemptDelivery).toHaveBeenCalledWith(777, "BUYER_ADDR", 42);
      expect(mockUpdate).toHaveBeenCalled();
    });

    it("handles mint failure and increments attempts", async () => {
      const mockRow = {
        id: "retry-1",
        plotId: 42,
        playerId: "player-123",
        buyerAddress: "BUYER_ADDR",
        algoPaymentTxId: "TX123",
        amountMicroAlgos: 1000000,
        status: "pending",
        attempts: 0,
        lastError: null,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };

      // Mock query chain
      mockSelect
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue([mockRow]),
          }),
        })
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([]),
            }),
          }),
        })
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([]),
            }),
          }),
        });

      // Mock mint failure
      (mintLandNft as any).mockRejectedValue(new Error("Network error"));

      await drainPlotMintRetries();

      expect(mintLandNft).toHaveBeenCalled();
      expect(mockUpdate).toHaveBeenCalled();
      const setCall = mockUpdate.mock.results[0].value.set;
      expect(setCall).toHaveBeenCalledWith(
        expect.objectContaining({
          attempts: 1,
          lastError: expect.stringContaining("Network error"),
        })
      );
    });

    it("escalates to refund after MAX_ATTEMPTS", async () => {
      const mockRow = {
        id: "retry-1",
        plotId: 42,
        playerId: "player-123",
        buyerAddress: "BUYER_ADDR",
        algoPaymentTxId: "TX123",
        amountMicroAlgos: 1000000,
        status: "pending",
        attempts: 4, // one below MAX_ATTEMPTS (5)
        lastError: "Previous error",
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };

      // Mock query chain
      mockSelect
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue([mockRow]),
          }),
        })
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([]),
            }),
          }),
        })
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([]),
            }),
          }),
        });

      // Mock mint failure
      (mintLandNft as any).mockRejectedValue(new Error("Network error"));

      // Mock refund success
      (refundAlgoPayment as any).mockResolvedValue("REFUND_TX");

      await drainPlotMintRetries();

      expect(mintLandNft).toHaveBeenCalled();
      expect(refundAlgoPayment).toHaveBeenCalledWith(
        expect.objectContaining({
          toAddress: "BUYER_ADDR",
          amountMicroAlgos: 1000000,
        })
      );
    });

    it("handles idempotency hit (already minted)", async () => {
      const mockRow = {
        id: "retry-1",
        plotId: 42,
        playerId: "player-123",
        buyerAddress: "BUYER_ADDR",
        algoPaymentTxId: "TX123",
        amountMicroAlgos: 1000000,
        status: "pending",
        attempts: 0,
        lastError: null,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };

      const idempotencyRow = {
        status: "confirmed",
        assetId: 777,
      };

      // Mock query chain
      mockSelect
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockResolvedValue([mockRow]),
          }),
        })
        // Mock idempotency check returning confirmed
        .mockReturnValueOnce({
          from: vi.fn().mockReturnValue({
            where: vi.fn().mockReturnValue({
              limit: vi.fn().mockResolvedValue([idempotencyRow]),
            }),
          }),
        });

      // Mock delivery success
      (attemptDelivery as any).mockResolvedValue({ delivered: true });

      await drainPlotMintRetries();

      // Should not call mintLandNft since already minted
      expect(mintLandNft).not.toHaveBeenCalled();
      expect(attemptDelivery).toHaveBeenCalledWith(777, "BUYER_ADDR", 42);
    });

    it("does nothing when no pending rows", async () => {
      // Mock query chain: select pending rows returns empty
      mockSelect.mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockResolvedValue([]),
        }),
      });

      await drainPlotMintRetries();

      expect(mintLandNft).not.toHaveBeenCalled();
      expect(mockUpdate).not.toHaveBeenCalled();
    });
  });
});

// ── Refund policy regressions (independent review, finding 2 and the refund defect).
// A chain outage must not consume the five-attempt refund budget, an uncertain
// outcome must be reconciled before any refund, and a refund happens at most once.
import { ChainUnverifiedError } from "./chainErrors";
import { reconcilePlotAsset } from "./land";

describe("mintRetryQueue refund policy", () => {
  const row = (over: Record<string, unknown> = {}) => ({
    id: "retry-r",
    plotId: 77,
    playerId: "player-r",
    buyerAddress: "BUYER_R",
    algoPaymentTxId: "PAY_TX_R",
    amountMicroAlgos: 2000000,
    status: "pending",
    attempts: 4,
    lastError: "previous",
    refundTxId: null,
    createdAt: Date.now(),
    updatedAt: Date.now() - 10 * 60_000,
    ...over,
  });
  const queue = (rows: unknown[]) => {
    mockSelect
      .mockReturnValueOnce({ from: vi.fn().mockReturnValue({ where: vi.fn().mockResolvedValue(rows) }) })
      .mockReturnValue({ from: vi.fn().mockReturnValue({ where: vi.fn().mockReturnValue({ limit: vi.fn().mockResolvedValue([]) }) }) });
  };
  // Every update's set() payload, so tests can read what the worker wrote.
  const writes = (): Record<string, unknown>[] => {
    const sets: Record<string, unknown>[] = [];
    mockUpdate.mockImplementation(() => ({
      set: (payload: Record<string, unknown>) => {
        sets.push(payload);
        return { where: vi.fn().mockImplementation(() => whereResult()) };
      },
    }));
    return sets;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    claimWins = true;
    __resetDrainStateForTests();
    process.env.PUBLIC_BASE_URL = "https://test.frontieralgo.xyz";
    mockInsert.mockReturnValue({
      values: vi.fn().mockReturnValue({ onConflictDoUpdate: vi.fn().mockResolvedValue(undefined) }),
    });
    (reconcilePlotAsset as any).mockResolvedValue({ kind: "clear" });
  });

  it("a chain outage does not consume an attempt or trigger a refund", async () => {
    queue([row()]);
    (mintLandNft as any).mockRejectedValue(new ChainUnverifiedError("indexer unreachable"));
    const sets = writes();

    await drainPlotMintRetries();

    expect(refundAlgoPayment).not.toHaveBeenCalled();
    expect(sets.some((s) => s.attempts === 5)).toBe(false);
    expect(sets.some((s) => String(s.lastError ?? "").startsWith("infra:"))).toBe(true);
  });

  it("an infrastructure-failed row waits out its backoff window before the next attempt", async () => {
    queue([row({ lastError: "infra:chain_unverified", updatedAt: Date.now() - 60_000 })]);
    await drainPlotMintRetries();
    expect(mintLandNft).not.toHaveBeenCalled();
  });

  it("escalation reconciles the chain first: an ASA that exists is recovered, never refunded", async () => {
    queue([row()]);
    (mintLandNft as any).mockRejectedValue(new Error("confirmation timed out"));
    (reconcilePlotAsset as any).mockResolvedValue({ kind: "exists", assetId: 4242 });

    await drainPlotMintRetries();

    expect(reconcilePlotAsset).toHaveBeenCalledWith(77);
    expect(refundAlgoPayment).not.toHaveBeenCalled();
  });

  it("escalation with an unverifiable chain does not refund", async () => {
    queue([row()]);
    (mintLandNft as any).mockRejectedValue(new Error("confirmation timed out"));
    (reconcilePlotAsset as any).mockResolvedValue({ kind: "unverified", reason: "indexer down" });

    await drainPlotMintRetries();

    expect(refundAlgoPayment).not.toHaveBeenCalled();
  });

  it("a row with no payment record goes to manual review, not silently dropped", async () => {
    queue([row({ algoPaymentTxId: null })]);
    (mintLandNft as any).mockRejectedValue(new Error("confirmation timed out"));
    const sets = writes();
    const alerts = vi.spyOn(console, "error").mockImplementation(() => {});

    await drainPlotMintRetries();

    expect(refundAlgoPayment).not.toHaveBeenCalled();
    expect(sets.some((s) => s.status === "manual_review")).toBe(true);
    expect(alerts.mock.calls.flat().join(" ")).toMatch(/ALERT.*manual review/);
    alerts.mockRestore();
  });

  it("a row that already has a refund transaction is never refunded again", async () => {
    queue([row({ refundTxId: "REFUND_ALREADY" })]);
    (mintLandNft as any).mockRejectedValue(new Error("confirmation timed out"));

    await drainPlotMintRetries();

    expect(refundAlgoPayment).not.toHaveBeenCalled();
  });

  it("marks the refund as in progress before sending, so a crash cannot refund twice", async () => {
    queue([row()]);
    (mintLandNft as any).mockRejectedValue(new Error("confirmation timed out"));
    const sets = writes();
    (refundAlgoPayment as any).mockResolvedValue("REFUND_OK");

    await drainPlotMintRetries();

    const statuses = sets.map((s) => s.status).filter(Boolean);
    expect(statuses).toContain("refunding");
    expect(statuses.indexOf("refunding")).toBeLessThan(statuses.indexOf("refunded"));
  });
});

// ── Second review (fb51503): uncertain outcomes, overlapping drains, stuck infra rows.
describe("mintRetryQueue refund policy, second review", () => {
  const row = (over: Record<string, unknown> = {}) => ({
    id: "retry-s", plotId: 88, playerId: "player-s", buyerAddress: "BUYER_S",
    algoPaymentTxId: "PAY_S", amountMicroAlgos: 3000000, status: "pending", attempts: 4,
    lastError: "previous", refundTxId: null, createdAt: Date.now(), updatedAt: Date.now() - 10 * 60_000,
    ...over,
  });
  const queue = (rows: unknown[]) => {
    mockSelect
      .mockReturnValueOnce({ from: vi.fn().mockReturnValue({ where: vi.fn().mockResolvedValue(rows) }) })
      .mockReturnValue({ from: vi.fn().mockReturnValue({ where: vi.fn().mockReturnValue({ limit: vi.fn().mockResolvedValue([]) }) }) });
  };
  const writes = (): Record<string, unknown>[] => {
    const sets: Record<string, unknown>[] = [];
    mockUpdate.mockImplementation(() => ({
      set: (payload: Record<string, unknown>) => { sets.push(payload); return { where: vi.fn().mockImplementation(() => whereResult()) }; },
    }));
    return sets;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    claimWins = true;
    __resetDrainStateForTests();
    process.env.PUBLIC_BASE_URL = "https://test.frontieralgo.xyz";
    mockInsert.mockReturnValue({ values: vi.fn().mockReturnValue({ onConflictDoUpdate: vi.fn().mockResolvedValue(undefined) }) });
    (reconcilePlotAsset as any).mockResolvedValue({ kind: "clear" });
  });

  it("a failure after the mint was confirmed is held, not counted toward a refund", async () => {
    queue([row()]);
    (mintLandNft as any).mockResolvedValue({ assetId: 999, createTxId: "CT", mintedToAddress: "ADMIN", custodyHeld: true });
    mockInsert.mockImplementation(() => { throw new Error("db write failed after mint"); });
    const sets = writes();

    await drainPlotMintRetries();

    expect(refundAlgoPayment).not.toHaveBeenCalled();
    expect(sets.some((s) => s.attempts === 5)).toBe(false);
    expect(sets.some((s) => String(s.lastError ?? "").startsWith("infra:"))).toBe(true);
  });

  it("overlapping drains do not process the same row twice", async () => {
    queue([row({ attempts: 0 })]);
    (mintLandNft as any).mockImplementation(
      () => new Promise((_, reject) => setTimeout(() => reject(new Error("slow")), 20)),
    );
    const first = drainPlotMintRetries();
    const second = drainPlotMintRetries();
    await Promise.all([first, second]);
    expect(mintLandNft).toHaveBeenCalledTimes(1);
  });

  it("an infrastructure-failed row older than a day goes to manual review with an alert", async () => {
    const twoDays = Date.now() - 2 * 24 * 60 * 60_000;
    queue([row({ lastError: "infra:indexer down", createdAt: twoDays, updatedAt: Date.now() - 10 * 60_000 })]);
    (mintLandNft as any).mockRejectedValue(new ChainUnverifiedError("indexer down"));
    const sets = writes();
    const alerts = vi.spyOn(console, "error").mockImplementation(() => {});

    await drainPlotMintRetries();

    expect(sets.some((s) => s.status === "manual_review")).toBe(true);
    expect(alerts.mock.calls.flat().join(" ")).toMatch(/ALERT.*unresolved/);
    expect(refundAlgoPayment).not.toHaveBeenCalled();
    alerts.mockRestore();
  });

  it("a PUBLIC_BASE_URL outage never refunds, however many times it fails", async () => {
    delete process.env.PUBLIC_BASE_URL;
    delete process.env.REPLIT_DOMAINS;
    queue([row({ attempts: 4, lastError: null })]);
    const sets = writes();

    await drainPlotMintRetries();

    expect(refundAlgoPayment).not.toHaveBeenCalled();
    expect(sets.some((s) => s.status === "refund_needed")).toBe(false);
    process.env.PUBLIC_BASE_URL = "https://test.frontieralgo.xyz";
  });

  it("re-enqueueing does not reset a row that is refunding or refunded", async () => {
    mockSelect.mockReturnValueOnce({
      from: vi.fn().mockReturnValue({ where: vi.fn().mockReturnValue({ limit: vi.fn().mockResolvedValue([{ id: "x", status: "refunding" }]) }) }),
    });
    const sets = writes();

    await enqueuePlotMintRetry({ plotId: 88, playerId: "player-s", buyerAddress: "BUYER_S", algoPaymentTxId: "PAY_S", amountMicroAlgos: 3000000 } as any);

    expect(sets.some((s) => s.status === "pending")).toBe(false);
  });

  it("a recovered ASA is recorded with the admin as holder, not null", async () => {
    queue([row()]);
    (mintLandNft as any).mockRejectedValue(new Error("confirmation timed out"));
    (reconcilePlotAsset as any).mockResolvedValue({ kind: "exists", assetId: 4242, holder: "ADMIN_ADDR", custody: true });
    const valuesSpy = vi.fn().mockReturnValue({ onConflictDoUpdate: vi.fn().mockResolvedValue(undefined) });
    mockInsert.mockReturnValue({ values: valuesSpy });

    await drainPlotMintRetries();

    expect(valuesSpy).toHaveBeenCalledWith(expect.objectContaining({ assetId: 4242, mintedToAddress: "ADMIN_ADDR" }));
  });
});

// Third review (findings 2, 6 and 7).
describe("mintRetryQueue, third review", () => {
  const baseRow = (over: Record<string, unknown> = {}) => ({
    id: "retry-t", plotId: 99, playerId: "player-t", buyerAddress: "BUYER_T", algoPaymentTxId: "PAY_T",
    amountMicroAlgos: 1000000, status: "pending", attempts: 4, lastError: "previous", refundTxId: null,
    createdAt: Date.now(), updatedAt: Date.now() - 10 * 60_000, ...over,
  });

  beforeEach(() => {
    vi.clearAllMocks();
    claimWins = true;
    __resetDrainStateForTests();
    process.env.PUBLIC_BASE_URL = "https://test.frontieralgo.xyz";
    mockInsert.mockReturnValue({ values: vi.fn().mockReturnValue({ onConflictDoUpdate: vi.fn().mockResolvedValue(undefined) }) });
    (reconcilePlotAsset as any).mockResolvedValue({ kind: "clear" });
  });

  it("a database error on an already-minted row (idempotency hit) is held, never refunded", async () => {
    mockSelect
      .mockReturnValueOnce({ from: vi.fn().mockReturnValue({ where: vi.fn().mockResolvedValue([baseRow()]) }) })
      .mockReturnValueOnce({
        from: vi.fn().mockReturnValue({
          where: vi.fn().mockReturnValue({
            limit: vi.fn().mockResolvedValue([{ status: "confirmed", assetId: 555 }]),
          }),
        }),
      });
    (attemptDelivery as any).mockRejectedValue(new Error("db error after mint record"));
    const sets: Record<string, unknown>[] = [];
    mockUpdate.mockImplementation(() => ({
      set: (p: Record<string, unknown>) => { sets.push(p); return { where: vi.fn().mockImplementation(() => whereResult()) }; },
    }));

    await drainPlotMintRetries();

    expect(refundAlgoPayment).not.toHaveBeenCalled();
    expect(sets.some((s) => s.attempts === 5 || s.status === "refund_needed")).toBe(false);
  });

  it("re-enqueueing never resets the original incident age, so manual review cannot be postponed", async () => {
    mockSelect.mockReturnValueOnce({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({ limit: vi.fn().mockResolvedValue([{ id: "old", status: "pending", createdAt: 1, incidentAt: 1 }]) }),
      }),
    });
    const sets: Record<string, unknown>[] = [];
    mockUpdate.mockImplementation(() => ({
      set: (p: Record<string, unknown>) => { sets.push(p); return { where: vi.fn().mockImplementation(() => whereResult()) }; },
    }));

    await enqueuePlotMintRetry({ plotId: 99, playerId: "player-t", buyerAddress: "BUYER_T", algoPaymentTxId: "PAY_T", amountMicroAlgos: 1000000 } as any);

    expect(sets.length).toBeGreaterThan(0);
    expect(sets.every((x) => !("createdAt" in x) && !("incidentAt" in x))).toBe(true);
  });

  it("a row that already reached refund_needed is never reset by a re-enqueue", async () => {
    mockSelect.mockReturnValueOnce({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockReturnValue({ limit: vi.fn().mockResolvedValue([{ id: "x", status: "refund_needed" }]) }),
      }),
    });
    const sets: Record<string, unknown>[] = [];
    mockUpdate.mockImplementation(() => ({
      set: (p: Record<string, unknown>) => { sets.push(p); return { where: vi.fn().mockImplementation(() => whereResult()) }; },
    }));

    await enqueuePlotMintRetry({ plotId: 99, playerId: "player-t", buyerAddress: "BUYER_T", algoPaymentTxId: "PAY_T", amountMicroAlgos: 1000000 } as any);

    expect(sets.some((s) => s.status === "pending")).toBe(false);
  });
});

// ── Bounded chain requests and hung operations (owner directive, financial correctness).
describe("mintRetryQueue, hung chain operations", () => {
  const row = (over: Record<string, unknown> = {}) => ({
    id: "retry-h", plotId: 55, playerId: "player-h", buyerAddress: "BUYER_H", algoPaymentTxId: "PAY_H",
    amountMicroAlgos: 1000000, status: "pending", attempts: 0, lastError: null, refundTxId: null,
    createdAt: Date.now(), updatedAt: Date.now() - 10 * 60_000, ...over,
  });
  const emptyLimit = () => ({ from: vi.fn().mockReturnValue({ where: vi.fn().mockReturnValue({ limit: vi.fn().mockResolvedValue([]) }) }) });
  const rowsOf = (rows: unknown[]) => ({ from: vi.fn().mockReturnValue({ where: vi.fn().mockResolvedValue(rows) }) });

  beforeEach(() => {
    vi.clearAllMocks();
    claimWins = true;
    __resetDrainStateForTests();
    mockSelect.mockReset();
    process.env.PUBLIC_BASE_URL = "https://test.frontieralgo.xyz";
    mockInsert.mockReturnValue({ values: vi.fn().mockReturnValue({ onConflictDoUpdate: vi.fn().mockResolvedValue(undefined) }) });
    mockUpdate.mockReturnValue({ set: vi.fn().mockReturnValue({ where: vi.fn().mockImplementation(() => whereResult()) }) });
    (reconcilePlotAsset as any).mockResolvedValue({ kind: "clear" });
  });
  afterEach(() => vi.useRealTimers());

  it("a drain that has hung for over ten minutes no longer blocks the next drain", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    mockSelect
      .mockReturnValueOnce(rowsOf([row()])).mockReturnValueOnce(emptyLimit()).mockReturnValueOnce(emptyLimit())
      .mockReturnValueOnce(rowsOf([row({ id: "retry-h2", plotId: 56 })])).mockReturnValueOnce(emptyLimit()).mockReturnValueOnce(emptyLimit())
      .mockReturnValue(emptyLimit());
    (mintLandNft as any).mockImplementation(() => new Promise(() => {})); // hangs forever
    const alerts = vi.spyOn(console, "error").mockImplementation(() => {});

    void drainPlotMintRetries();
    await vi.advanceTimersByTimeAsync(0);
    vi.setSystemTime(Date.now() + 11 * 60_000);
    void drainPlotMintRetries();
    await vi.advanceTimersByTimeAsync(0);

    expect(mintLandNft).toHaveBeenCalledTimes(2);
    expect(alerts.mock.calls.flat().join(" ")).toMatch(/ALERT.*hung/);
    alerts.mockRestore();
  });

  it("a delivery call that never returns is held as an unknown outcome, not counted or refunded", async () => {
    vi.useFakeTimers();
    mockSelect.mockReturnValueOnce(rowsOf([row({ attempts: 4 })])).mockReturnValue(emptyLimit());
    (mintLandNft as any).mockResolvedValue({ assetId: 999, createTxId: "CT", mintedToAddress: "ADMIN", custodyHeld: true });
    (attemptDelivery as any).mockImplementation(() => new Promise(() => {}));
    const sets: Record<string, unknown>[] = [];
    mockUpdate.mockImplementation(() => ({ set: (p: Record<string, unknown>) => { sets.push(p); return { where: vi.fn().mockImplementation(() => whereResult()) }; } }));

    const drained = drainPlotMintRetries();
    await vi.advanceTimersByTimeAsync(130_000);
    await drained;

    expect(refundAlgoPayment).not.toHaveBeenCalled();
    expect(sets.some((x) => x.attempts === 5)).toBe(false);
    expect(sets.some((x) => String(x.lastError ?? "").startsWith("infra:"))).toBe(true);
  });

  it("a refund call that never returns is flagged as possibly sent, never retried automatically", async () => {
    vi.useFakeTimers();
    mockSelect.mockReturnValueOnce(rowsOf([row({ attempts: 4 })])).mockReturnValue(emptyLimit());
    (mintLandNft as any).mockRejectedValue(new Error("rejected by node"));
    (refundAlgoPayment as any).mockImplementation(() => new Promise(() => {}));
    const sets: Record<string, unknown>[] = [];
    mockUpdate.mockImplementation(() => ({ set: (p: Record<string, unknown>) => { sets.push(p); return { where: vi.fn().mockImplementation(() => whereResult()) }; } }));
    const alerts = vi.spyOn(console, "error").mockImplementation(() => {});

    const drained = drainPlotMintRetries();
    await vi.advanceTimersByTimeAsync(200_000);
    await drained;

    expect(refundAlgoPayment).toHaveBeenCalledTimes(1);
    expect(sets.some((x) => x.status === "refund_failed")).toBe(true);
    expect(alerts.mock.calls.flat().join(" ")).toMatch(/ALERT.*may have been sent/);
    alerts.mockRestore();
  });
});

// ── Conditional refund claim (database-backed). Only one process can win the claim.
describe("mintRetryQueue, conditional refund claim", () => {
  const rowC = () => ({
    id: "retry-c", plotId: 60, playerId: "player-c", buyerAddress: "BUYER_C", algoPaymentTxId: "PAY_C",
    amountMicroAlgos: 1000000, status: "pending", attempts: 4, lastError: "x", refundTxId: null,
    createdAt: Date.now(), updatedAt: Date.now() - 10 * 60_000,
  });

  beforeEach(() => {
    vi.clearAllMocks();
    claimWins = true;
    __resetDrainStateForTests();
    process.env.PUBLIC_BASE_URL = "https://test.frontieralgo.xyz";
    mockInsert.mockReturnValue({ values: vi.fn().mockReturnValue({ onConflictDoUpdate: vi.fn().mockResolvedValue(undefined) }) });
    mockUpdate.mockReturnValue({ set: vi.fn().mockReturnValue({ where: vi.fn().mockImplementation(() => whereResult()) }) });
    (reconcilePlotAsset as any).mockResolvedValue({ kind: "clear" });
  });

  it("does not send a refund when another process already won the claim", async () => {
    mockSelect
      .mockReturnValueOnce({ from: vi.fn().mockReturnValue({ where: vi.fn().mockResolvedValue([rowC()]) }) })
      .mockReturnValue({ from: vi.fn().mockReturnValue({ where: vi.fn().mockReturnValue({ limit: vi.fn().mockResolvedValue([]) }) }) });
    (mintLandNft as any).mockRejectedValue(new Error("rejected by node"));
    claimWins = false;

    await drainPlotMintRetries();

    expect(refundAlgoPayment).not.toHaveBeenCalled();
  });

  it("sends exactly one refund when the claim is won", async () => {
    mockSelect
      .mockReturnValueOnce({ from: vi.fn().mockReturnValue({ where: vi.fn().mockResolvedValue([rowC()]) }) })
      .mockReturnValue({ from: vi.fn().mockReturnValue({ where: vi.fn().mockReturnValue({ limit: vi.fn().mockResolvedValue([]) }) }) });
    (mintLandNft as any).mockRejectedValue(new Error("rejected by node"));
    (refundAlgoPayment as any).mockResolvedValue("REFUND_C");

    await drainPlotMintRetries();

    expect(refundAlgoPayment).toHaveBeenCalledTimes(1);
  });
});

// ── The refund amount is the confirmed on-chain payment, never a price (owner finding:
// legacy redeemed_payments carry no amount).
describe("mintRetryQueue, refund amount from the chain", () => {
  const rowA = (over: Record<string, unknown> = {}) => ({
    id: "retry-a", plotId: 70, playerId: "player-a", buyerAddress: "BUYER_A", algoPaymentTxId: "PAY_L",
    amountMicroAlgos: null, status: "pending", attempts: 4, lastError: "x", refundTxId: null,
    createdAt: Date.now(), updatedAt: Date.now() - 10 * 60_000, ...over,
  });
  const queueA = (r: unknown) =>
    mockSelect
      .mockReturnValueOnce({ from: vi.fn().mockReturnValue({ where: vi.fn().mockResolvedValue([r]) }) })
      .mockReturnValue({ from: vi.fn().mockReturnValue({ where: vi.fn().mockReturnValue({ limit: vi.fn().mockResolvedValue([]) }) }) });
  const captureSets = () => {
    const sets: Record<string, unknown>[] = [];
    mockUpdate.mockImplementation(() => ({
      set: (p: Record<string, unknown>) => { sets.push(p); return { where: vi.fn().mockImplementation(() => whereResult()) }; },
    }));
    return sets;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    claimWins = true;
    __resetDrainStateForTests();
    process.env.PUBLIC_BASE_URL = "https://test.frontieralgo.xyz";
    mockInsert.mockReturnValue({ values: vi.fn().mockReturnValue({ onConflictDoUpdate: vi.fn().mockResolvedValue(undefined) }) });
    (reconcilePlotAsset as any).mockResolvedValue({ kind: "clear" });
    (mintLandNft as any).mockRejectedValue(new Error("rejected by node"));
    (refundAlgoPayment as any).mockResolvedValue("REFUND_A");
    chainPayments.amounts.set("PAY_L", 4_200_000);
  });

  it("refunds a legacy row, which has no stored amount, the amount the chain confirms was paid", async () => {
    queueA(rowA());
    const sets = captureSets();

    await drainPlotMintRetries();

    expect(refundAlgoPayment).toHaveBeenCalledWith(expect.objectContaining({ toAddress: "BUYER_A", amountMicroAlgos: 4_200_000 }));
    expect(sets.some((x) => x.status === "refund_needed" && x.amountMicroAlgos === 4_200_000)).toBe(true);
  });

  it("sends a stored amount that disagrees with the chain to manual review, with an alert", async () => {
    queueA(rowA({ amountMicroAlgos: 9_999_999 }));
    const sets = captureSets();
    const alerts = vi.spyOn(console, "error").mockImplementation(() => {});

    await drainPlotMintRetries();

    expect(refundAlgoPayment).not.toHaveBeenCalled();
    expect(sets.some((x) => x.status === "manual_review")).toBe(true);
    expect(alerts.mock.calls.flat().join(" ")).toMatch(/ALERT.*disagrees/);
    alerts.mockRestore();
  });

  it("holds, and does not refund, when the payment cannot be verified", async () => {
    chainPayments.amounts.delete("PAY_L");
    queueA(rowA());
    const sets = captureSets();

    await drainPlotMintRetries();

    expect(refundAlgoPayment).not.toHaveBeenCalled();
    expect(sets.some((x) => String(x.lastError ?? "").startsWith("infra:"))).toBe(true);
    expect(sets.some((x) => x.status === "refund_needed")).toBe(false);
  });
});

// ── Database leases, persistent alerts, the original incident age, and observable failing deliveries.
describe("mintRetryQueue, leases, alerts and incident age", () => {
  const rowL = (over: Record<string, unknown> = {}) => ({
    id: "retry-l", plotId: 88, playerId: "player-l", buyerAddress: "BUYER_L", algoPaymentTxId: "PAY_C",
    amountMicroAlgos: 1000000, status: "pending", attempts: 4, lastError: "previous", refundTxId: null,
    createdAt: Date.now(), incidentAt: Date.now() - 10 * 60_000, updatedAt: Date.now() - 10 * 60_000, ...over,
  });
  const queueL = (r: unknown, extra: unknown[] = []) => {
    mockSelect.mockReset();
    mockSelect.mockReturnValueOnce({ from: vi.fn().mockReturnValue({ where: vi.fn().mockResolvedValue([r]) }) });
    for (const e of extra) mockSelect.mockReturnValueOnce({ from: vi.fn().mockReturnValue({ where: vi.fn().mockReturnValue({ limit: vi.fn().mockResolvedValue(e) }) }) });
    mockSelect.mockReturnValue({ from: vi.fn().mockReturnValue({ where: vi.fn().mockReturnValue({ limit: vi.fn().mockResolvedValue([]) }) }) });
  };
  const capture = () => {
    const sets: Record<string, unknown>[] = [];
    mockUpdate.mockImplementation(() => ({ set: (p: Record<string, unknown>) => { sets.push(p); return { where: vi.fn().mockImplementation(() => whereResult()) }; } }));
    return sets;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    claimWins = true;
    __resetDrainStateForTests();
    process.env.PUBLIC_BASE_URL = "https://test.frontieralgo.xyz";
    mockInsert.mockReturnValue({ values: vi.fn().mockReturnValue({ onConflictDoUpdate: vi.fn().mockResolvedValue(undefined) }) });
    (reconcilePlotAsset as any).mockResolvedValue({ kind: "clear" });
    (claimQueueRow as any).mockResolvedValue(true);
    chainPayments.amounts.set("PAY_C", 1000000);
  });

  it("skips a row another process holds the lease on", async () => {
    queueL(rowL());
    (claimQueueRow as any).mockResolvedValue(false);

    await drainPlotMintRetries();

    expect(mintLandNft).not.toHaveBeenCalled();
    expect(releaseQueueRow).not.toHaveBeenCalled();
  });

  it("releases the lease after processing, including when processing fails", async () => {
    queueL(rowL({ attempts: 0 }));
    (mintLandNft as any).mockRejectedValue(new Error("rejected by node"));

    await drainPlotMintRetries();

    expect(claimQueueRow).toHaveBeenCalledTimes(1);
    expect(releaseQueueRow).toHaveBeenCalledTimes(1);
  });

  it("persists an alert when a purchase goes to manual review", async () => {
    queueL(rowL({ algoPaymentTxId: null }));
    (mintLandNft as any).mockRejectedValue(new Error("rejected by node"));
    const alerts = vi.spyOn(console, "error").mockImplementation(() => {});

    await drainPlotMintRetries();

    expect(raiseOpsAlert).toHaveBeenCalledWith(expect.objectContaining({ kind: "manual_review", subject: "plot-88" }));
    alerts.mockRestore();
  });

  it("persists an alert when a refund may have been sent", async () => {
    queueL(rowL());
    (mintLandNft as any).mockRejectedValue(new Error("rejected by node"));
    (refundAlgoPayment as any).mockRejectedValue(new Error("confirmation timed out"));
    const alerts = vi.spyOn(console, "error").mockImplementation(() => {});

    await drainPlotMintRetries();

    expect(raiseOpsAlert).toHaveBeenCalledWith(expect.objectContaining({ kind: "refund_failed", subject: "plot-88" }));
    alerts.mockRestore();
  });

  it("measures the 24-hour review clock from the original incident, not from the latest re-enqueue", async () => {
    const twoDays = Date.now() - 2 * 24 * 60 * 60_000;
    queueL(rowL({ createdAt: Date.now(), incidentAt: twoDays, lastError: "infra:indexer down" }));
    (mintLandNft as any).mockRejectedValue(new ChainUnverifiedError("indexer down"));
    const sets = capture();
    const alerts = vi.spyOn(console, "error").mockImplementation(() => {});

    await drainPlotMintRetries();

    expect(sets.some((x) => x.status === "manual_review")).toBe(true);
    alerts.mockRestore();
  });

  it("makes a delivery that keeps failing observable: a persistent alert after repeated failures", async () => {
    queueL(rowL({ attempts: 25 }), [[], [{ plotId: 88, assetId: 555 }]]);
    (attemptDelivery as any).mockResolvedValue({ delivered: false, reason: "transfer_failed" });
    const sets = capture();
    const warns = vi.spyOn(console, "warn").mockImplementation(() => {});

    await drainPlotMintRetries();

    expect(raiseOpsAlert).toHaveBeenCalledWith(expect.objectContaining({ kind: "delivery_failing", subject: "plot-88" }));
    expect(sets.some((x) => x.lastError === "transfer_failed")).toBe(true);
    expect(warns.mock.calls.flat().join(" ")).toMatch(/delivery failed.*plotId=88/);
    warns.mockRestore();
  });
});

// ── The holder decides what a recovered ASA means (owner policy: never confiscate an asset someone else holds).
describe("mintRetryQueue, recovered ASA holder", () => {
  const rowH = () => ({
    id: "retry-holder", plotId: 90, playerId: "player-hh", buyerAddress: "BUYER_HH", algoPaymentTxId: "PAY_C",
    amountMicroAlgos: 1000000, status: "pending", attempts: 4, lastError: "x", refundTxId: null,
    createdAt: Date.now(), incidentAt: Date.now() - 10 * 60_000, updatedAt: Date.now() - 10 * 60_000,
  });
  const queueH = () => {
    mockSelect.mockReset();
    mockSelect.mockReturnValueOnce({ from: vi.fn().mockReturnValue({ where: vi.fn().mockResolvedValue([rowH()]) }) })
      .mockReturnValue({ from: vi.fn().mockReturnValue({ where: vi.fn().mockReturnValue({ limit: vi.fn().mockResolvedValue([]) }) }) });
  };
  const capture = () => {
    const sets: Record<string, unknown>[] = [];
    mockUpdate.mockImplementation(() => ({ set: (p: Record<string, unknown>) => { sets.push(p); return { where: vi.fn().mockImplementation(() => whereResult()) }; } }));
    return sets;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    claimWins = true;
    __resetDrainStateForTests();
    process.env.PUBLIC_BASE_URL = "https://test.frontieralgo.xyz";
    mockInsert.mockReturnValue({ values: vi.fn().mockReturnValue({ onConflictDoUpdate: vi.fn().mockResolvedValue(undefined) }) });
    (claimQueueRow as any).mockResolvedValue(true);
    (mintLandNft as any).mockRejectedValue(new Error("rejected by node"));
  });

  it("an ASA the buyer already holds means the purchase is delivered: no second delivery, no refund", async () => {
    queueH();
    (reconcilePlotAsset as any).mockResolvedValue({ kind: "exists", assetId: 9001, holder: "BUYER_HH" });
    const sets = capture();

    await drainPlotMintRetries();

    expect(sets.some((x) => x.status === "delivered")).toBe(true);
    expect(attemptDelivery).not.toHaveBeenCalled();
    expect(refundAlgoPayment).not.toHaveBeenCalled();
  });

  it("an ASA held by someone else is never touched: manual review, with an alert, no refund", async () => {
    queueH();
    (reconcilePlotAsset as any).mockResolvedValue({ kind: "exists", assetId: 9001, holder: "SOMEONE_ELSE" });
    const sets = capture();
    const alerts = vi.spyOn(console, "error").mockImplementation(() => {});

    await drainPlotMintRetries();

    expect(sets.some((x) => x.status === "manual_review")).toBe(true);
    expect(refundAlgoPayment).not.toHaveBeenCalled();
    expect(attemptDelivery).not.toHaveBeenCalled();
    alerts.mockRestore();
  });

  it("an ASA whose holder cannot be verified is held, not delivered and not refunded", async () => {
    queueH();
    (reconcilePlotAsset as any).mockResolvedValue({ kind: "exists", assetId: 9001 });
    const sets = capture();

    await drainPlotMintRetries();

    expect(refundAlgoPayment).not.toHaveBeenCalled();
    expect(sets.some((x) => String(x.lastError ?? "").startsWith("infra:"))).toBe(true);
  });

  it("an ASA held by the admin is recorded in custody and awaits delivery", async () => {
    queueH();
    (reconcilePlotAsset as any).mockResolvedValue({ kind: "exists", assetId: 9001, holder: "ADMIN_ADDR", custody: true });
    const valuesSpy = vi.fn().mockReturnValue({ onConflictDoUpdate: vi.fn().mockResolvedValue(undefined) });
    mockInsert.mockReturnValue({ values: valuesSpy });
    const sets = capture();

    await drainPlotMintRetries();

    expect(valuesSpy).toHaveBeenCalledWith(expect.objectContaining({ assetId: 9001, mintedToAddress: "ADMIN_ADDR" }));
    expect(sets.some((x) => x.status === "pending")).toBe(true);
  });
});

// ── Audit 4: automatic refunds are off until territory release exists; escalation holds, is bounded and is swept.
describe("mintRetryQueue, audit 4", () => {
  const rowQ = (over: Record<string, unknown> = {}) => ({
    id: "retry-q", plotId: 95, playerId: "player-q", buyerAddress: "BUYER_Q", algoPaymentTxId: "PAY_C",
    amountMicroAlgos: null, status: "pending", attempts: 4, lastError: "x", refundTxId: null,
    createdAt: Date.now(), incidentAt: Date.now() - 10 * 60_000, updatedAt: Date.now() - 10 * 60_000, ...over,
  });
  const queueQ = (r: unknown) => {
    mockSelect.mockReset();
    mockSelect.mockReturnValueOnce({ from: vi.fn().mockReturnValue({ where: vi.fn().mockResolvedValue([r]) }) })
      .mockReturnValue({ from: vi.fn().mockReturnValue({ where: vi.fn().mockReturnValue({ limit: vi.fn().mockResolvedValue([]) }) }) });
  };
  const captureQ = () => {
    const sets: Record<string, unknown>[] = [];
    mockUpdate.mockImplementation(() => ({ set: (p: Record<string, unknown>) => { sets.push(p); return { where: vi.fn().mockImplementation(() => whereResult()) }; } }));
    return sets;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    claimWins = true;
    __resetDrainStateForTests();
    process.env.PUBLIC_BASE_URL = "https://test.frontieralgo.xyz";
    process.env.AUTO_PLOT_REFUND = "true";
    mockInsert.mockReturnValue({ values: vi.fn().mockReturnValue({ onConflictDoUpdate: vi.fn().mockResolvedValue(undefined) }) });
    (reconcilePlotAsset as any).mockResolvedValue({ kind: "clear" });
    (claimQueueRow as any).mockResolvedValue(1);
    (mintLandNft as any).mockRejectedValue(new Error("rejected by node"));
    (refundAlgoPayment as any).mockResolvedValue("REFUND_Q");
    chainPayments.amounts.set("PAY_C", 1000000);
  });
  afterEach(() => { vi.useRealTimers(); process.env.AUTO_PLOT_REFUND = "true"; });

  it("automatic refunds are off by default: a verified, chain-clear failure goes to manual review with the amount recorded, and nothing is sent", async () => {
    delete process.env.AUTO_PLOT_REFUND;
    queueQ(rowQ());
    const sets = captureQ();
    const alerts = vi.spyOn(console, "error").mockImplementation(() => {});

    await drainPlotMintRetries();

    expect(refundAlgoPayment).not.toHaveBeenCalled();
    expect(sets.some((x) => x.status === "manual_review" && x.amountMicroAlgos === 1000000)).toBe(true);
    expect(alerts.mock.calls.flat().join(" ")).toMatch(/ALERT.*territory/);
    alerts.mockRestore();
  });

  it("an unverifiable chain at escalation is held, and reaches manual review after a day", async () => {
    queueQ(rowQ({ incidentAt: Date.now() - 2 * 24 * 60 * 60_000 }));
    (reconcilePlotAsset as any).mockResolvedValue({ kind: "unverified", reason: "indexer down" });
    const sets = captureQ();
    const alerts = vi.spyOn(console, "error").mockImplementation(() => {});

    await drainPlotMintRetries();

    expect(refundAlgoPayment).not.toHaveBeenCalled();
    expect(sets.some((x) => x.status === "manual_review")).toBe(true);
    expect(raiseOpsAlert).toHaveBeenCalledWith(expect.objectContaining({ kind: "manual_review" }));
    alerts.mockRestore();
  });

  it("a payment verification that never returns is bounded: the row is held, not stuck and not refunded", async () => {
    vi.useFakeTimers();
    queueQ(rowQ());
    (verifyAlgoPayment as any).mockImplementationOnce(() => new Promise(() => {}));
    const sets = captureQ();

    const drained = drainPlotMintRetries();
    await vi.advanceTimersByTimeAsync(40_000);
    await drained;

    expect(refundAlgoPayment).not.toHaveBeenCalled();
    expect(sets.some((x) => String(x.lastError ?? "").startsWith("infra:"))).toBe(true);
  });

  it("sweepStuckRefunds raises a persistent alert for a refund that has sat in a claimed state", async () => {
    const old = Date.now() - 30 * 60_000;
    mockSelect.mockReset();
    mockSelect.mockReturnValueOnce({
      from: vi.fn().mockReturnValue({
        where: vi.fn().mockResolvedValue([
          { id: "a", plotId: 5, status: "refunding", updatedAt: old },
          { id: "b", plotId: 6, status: "refund_needed", updatedAt: old },
          { id: "c", plotId: 7, status: "refunding", updatedAt: Date.now() - 60_000 },
        ]),
      }),
    });
    const alerts = vi.spyOn(console, "error").mockImplementation(() => {});

    await sweepStuckRefunds();

    expect(raiseOpsAlert).toHaveBeenCalledWith(expect.objectContaining({ kind: "refund_stuck", subject: "plot-5" }));
    expect(raiseOpsAlert).toHaveBeenCalledWith(expect.objectContaining({ kind: "refund_stuck", subject: "plot-6" }));
    expect(raiseOpsAlert).not.toHaveBeenCalledWith(expect.objectContaining({ subject: "plot-7" }));
    alerts.mockRestore();
  });
});
