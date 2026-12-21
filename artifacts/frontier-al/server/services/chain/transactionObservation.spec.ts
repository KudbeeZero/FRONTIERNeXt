/**
 * Settling a transaction by id and signed validity window. The expired path (every round
 * in the window scanned, the id never seen) is what lets a replacement be sent safely.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

const algod = vi.hoisted(() => ({
  pending: vi.fn(),
  status: vi.fn(),
  blockTxids: vi.fn(),
}));
vi.mock("./client", () => ({
  getAlgodClient: () => ({
    pendingTransactionInformation: () => ({ do: algod.pending }),
    status: () => ({ do: algod.status }),
    getBlockTxids: (round: number) => ({ do: () => algod.blockTxids(round) }),
  }),
}));

import { inspectTransactionWindow } from "./transactionObservation";

beforeEach(() => {
  algod.pending.mockReset();
  algod.status.mockReset();
  algod.blockTxids.mockReset();
});

describe("inspectTransactionWindow", () => {
  it("is confirmed when algod reports a confirmed round", async () => {
    algod.pending.mockResolvedValue({ confirmedRound: 7n });
    await expect(inspectTransactionWindow("TX", 1, 10)).resolves.toBe("confirmed");
  });

  it("is pending while algod holds it in the pool without error", async () => {
    algod.pending.mockResolvedValue({ confirmedRound: 0n, poolError: "" });
    await expect(inspectTransactionWindow("TX", 1, 10)).resolves.toBe("pending");
  });

  it("is pending when algod forgot it but the validity window has not closed", async () => {
    algod.pending.mockRejectedValue(new Error("not found"));
    algod.status.mockResolvedValue({ lastRound: 8n });
    await expect(inspectTransactionWindow("TX", 1, 10)).resolves.toBe("pending");
    expect(algod.blockTxids).not.toHaveBeenCalled();
  });

  it("is confirmed when algod forgot it but a block in the window lists it", async () => {
    algod.pending.mockRejectedValue(new Error("not found"));
    algod.status.mockResolvedValue({ lastRound: 50n });
    algod.blockTxids.mockImplementation(async (round: number) => ({ blocktxids: round === 4 ? ["TX"] : [] }));
    await expect(inspectTransactionWindow("TX", 1, 10)).resolves.toBe("confirmed");
  });

  it("is expired only after every round in the window was scanned and the id was never seen", async () => {
    algod.pending.mockRejectedValue(new Error("not found"));
    algod.status.mockResolvedValue({ lastRound: 50n });
    algod.blockTxids.mockResolvedValue({ blocktxids: ["OTHER"] });
    await expect(inspectTransactionWindow("TX", 1, 10)).resolves.toBe("expired");
    expect(algod.blockTxids).toHaveBeenCalledTimes(10);
  });

  it("does not report expired when a block scan fails: the error propagates", async () => {
    algod.pending.mockRejectedValue(new Error("not found"));
    algod.status.mockResolvedValue({ lastRound: 50n });
    algod.blockTxids.mockRejectedValue(new Error("block not served"));
    await expect(inspectTransactionWindow("TX", 1, 10)).rejects.toThrow("block not served");
  });

  it.each([[-1, 5], [5, 4], [Number.NaN, 5]])("rejects an invalid window (%s, %s)", async (first, last) => {
    await expect(inspectTransactionWindow("TX", first, last)).rejects.toThrow(/validity window/);
  });
});
