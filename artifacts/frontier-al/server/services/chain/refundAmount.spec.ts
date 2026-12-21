/**
 * The refund amount is whatever the buyer actually paid, read from the confirmed
 * on-chain payment. It is never taken from a price table, and never from a stored
 * value the chain does not confirm. Legacy payment records carry no amount.
 */
import { describe, it, expect, vi } from "vitest";
import { determineRefundAmount } from "./refundAmount";

const row = (over: Record<string, unknown> = {}) => ({
  algoPaymentTxId: "PAYTX",
  buyerAddress: "BUYER",
  amountMicroAlgos: null as number | null,
  ...over,
});
const chainPays = (microAlgos: number) => vi.fn().mockResolvedValue({ amountMicroAlgo: microAlgos });

describe("determineRefundAmount", () => {
  it("uses the confirmed on-chain amount for a legacy row with no stored amount", async () => {
    const verify = chainPays(4_200_000);
    await expect(determineRefundAmount(row(), verify)).resolves.toEqual({ kind: "amount", microAlgos: 4_200_000 });
    expect(verify).toHaveBeenCalledWith({ txId: "PAYTX", expectedSender: "BUYER", minMicroAlgo: 1 });
  });

  it("accepts a stored amount that matches the chain", async () => {
    await expect(determineRefundAmount(row({ amountMicroAlgos: 2_000_000 }), chainPays(2_000_000))).resolves.toEqual({
      kind: "amount",
      microAlgos: 2_000_000,
    });
  });

  it("sends a stored amount that disagrees with the chain to a person", async () => {
    const decision = await determineRefundAmount(row({ amountMicroAlgos: 5_000_000 }), chainPays(2_000_000));
    expect(decision.kind).toBe("review");
    expect((decision as { reason: string }).reason).toMatch(/5000000.*2000000/);
  });

  it("sends a row with no payment transaction to a person", async () => {
    const decision = await determineRefundAmount(row({ algoPaymentTxId: null }), chainPays(1));
    expect(decision.kind).toBe("review");
  });

  it("holds, rather than refunds, when the payment cannot be verified", async () => {
    const verify = vi.fn().mockRejectedValue(new Error("indexer unreachable"));
    const decision = await determineRefundAmount(row(), verify);
    expect(decision.kind).toBe("hold");
    expect((decision as { reason: string }).reason).toMatch(/indexer unreachable/);
  });

  it.each([0, -5, 1.5, Number.NaN])("sends an impossible on-chain amount (%s) to a person", async (amount) => {
    const decision = await determineRefundAmount(row(), chainPays(amount));
    expect(decision.kind).toBe("review");
  });
});
