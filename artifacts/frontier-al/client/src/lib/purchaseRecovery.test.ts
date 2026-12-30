import { describe, it, expect, beforeEach, vi } from "vitest";
import {
  runPaidPurchase, loadPendingPayment, listPendingPayments, recoveryEntries, dismissRecovery, STALE_PAYMENT_MS, type PaidPurchase, type ReviewItem,
} from "./purchaseRecovery";

const store = new Map<string, string>();
beforeEach(() => {
  store.clear();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
    key: (i: number) => [...store.keys()][i] ?? null,
    get length() { return store.size; },
  });
});

const paid = () => vi.fn(async (submitting: (id: string) => void) => { submitting("TX1"); return "TX1"; });
const base = (over: Partial<PaidPurchase>): PaidPurchase => ({ playerId: "p", parcelId: "l", plotId: 7, amount: 0.5, pay: paid(), claim: vi.fn(async () => ({})), ...over });
const refuse = (status: number, body: object) => vi.fn(async () => { throw new Error(`${status}: ${JSON.stringify(body)}`); });
const kept = () => loadPendingPayment("p", "l")?.txId ?? null;

describe("runPaidPurchase", () => {
  it("pays once, claims and forgets the id", async () => {
    const phases: string[] = [];
    const out = await runPaidPurchase(base({ onPhase: (x) => phases.push(x) }));
    expect(out?.phase).toBe("owned");
    expect(phases).toEqual(["awaiting_payment", "payment_pending", "payment_confirmed", "claim_pending", "owned"]);
    expect(kept()).toBeNull();
  });

  it.each([
    ["a busy server", refuse(503, { error: "try again shortly" })],
    ["an unverified payment", refuse(402, { error: "Algo payment not verified", code: "payment_unverified" })],
    ["a dropped connection", vi.fn(async () => { throw new TypeError("Failed to fetch"); })],
  ])("keeps the id after %s and the next try sends it without paying", async (_name, claim) => {
    expect((await runPaidPurchase(base({ claim })))?.phase).toBe("claim_pending");
    const pay = paid();
    const again = vi.fn(async () => ({}));
    expect((await runPaidPurchase(base({ pay, claim: again })))?.phase).toBe("owned");
    expect(pay).not.toHaveBeenCalled();
    expect(again).toHaveBeenCalledWith("TX1");
  });

  it("does not pay again when sending may or may not have worked", async () => {
    const unknown = vi.fn(async (submitting: (id: string) => void) => { submitting("TX1"); return null; });
    expect((await runPaidPurchase(base({ pay: unknown })))?.phase).toBe("payment_pending");
    const pay = paid();
    await runPaidPurchase(base({ pay }));
    expect(pay).not.toHaveBeenCalled();
  });

  it("keeps nothing when the wallet cancels or nothing was sent", async () => {
    expect(await runPaidPurchase(base({ pay: vi.fn(async () => "cancelled" as const) }))).toBeNull();
    expect((await runPaidPurchase(base({ pay: vi.fn(async () => null) })))?.phase).toBe("failed");
    expect(kept()).toBeNull();
  });

  it("keeps the payment when it was sent, even if the last word was a cancellation", async () => {
    const out = await runPaidPurchase(base({ pay: vi.fn(async (sending: (id: string) => void) => { sending("TX9"); return "cancelled" as const; }) }));
    expect(out?.phase).toBe("payment_pending");
    expect(kept()).toBe("TX9");
  });

  it("asks for recovery when the plot can no longer be granted", async () => {
    const out = await runPaidPurchase(base({ claim: refuse(400, { error: "Territory is already owned" }) }));
    expect(out?.phase).toBe("recovery_required");
    expect(out?.description).toContain("TX1");
    expect(kept()).toBe("TX1");
  });

  it("is not shown to another player", async () => {
    await runPaidPurchase(base({ claim: refuse(503, { error: "busy" }) }));
    expect(loadPendingPayment("other", "l")).toBeNull();
  });

  it("drops a payment that never arrived only when it is old and the player agrees", async () => {
    const claim = refuse(402, { error: "Algo payment not verified", code: "payment_unverified" });
    await runPaidPurchase(base({ claim, now: () => 0 }));
    const later = () => STALE_PAYMENT_MS + 1;
    await runPaidPurchase(base({ claim, now: later, confirmDiscard: () => false }));
    expect(kept()).toBe("TX1");
    const pay = paid();
    expect((await runPaidPurchase(base({ claim, now: later, pay, confirmDiscard: () => true })))?.phase).toBe("failed");
    expect(kept()).toBeNull();
    expect(pay).not.toHaveBeenCalled();
  });

  it("does not send a payment whose id it cannot keep", async () => {
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => { throw new Error("quota"); }, removeItem: () => {} });
    const sent = vi.fn();
    const pay = vi.fn(async (submitting: (id: string) => void) => { try { submitting("TX1"); sent(); return "TX1"; } catch { return null; } });
    expect((await runPaidPurchase(base({ pay })))?.phase).toBe("failed");
    expect(sent).not.toHaveBeenCalled();
  });
});

describe("payments that still need attention", () => {
  const review = (over: Partial<ReviewItem> = {}): ReviewItem => ({ txId: "TX1", parcelId: "l", state: "recovery_required", amountMicroAlgo: 500_000, refundTxId: null, ...over });
  const stuck = () => runPaidPurchase(base({ claim: refuse(503, { error: "busy" }) }));

  it("tells the buyer not to pay again when the server opens a review", async () => {
    const out = await runPaidPurchase(base({ claim: refuse(409, { error: "Recorded for a manual refund review.", code: "recovery_required" }) }));
    expect(out?.phase).toBe("recovery_required");
    expect(out?.description).toContain("Do not pay again");
    expect(out?.description).toContain("TX1");
    expect(kept()).toBe("TX1");
  });

  it("lists an unfinished payment kept on this device, only for its own player", async () => {
    await stuck();
    expect(listPendingPayments("p").map((x) => x.txId)).toEqual(["TX1"]);
    expect(listPendingPayments("someone-else")).toEqual([]);
    expect(recoveryEntries("p", []).map((e) => [e.status, e.txId, e.amount])).toEqual([["unfinished", "TX1", 0.5]]);
  });

  it("shows the server's review instead of the device's copy, including after the device forgot it", async () => {
    await stuck();
    expect(recoveryEntries("p", [review()]).map((e) => e.status)).toEqual(["review"]);
    store.clear();
    expect(recoveryEntries("p", [review()]).map((e) => e.status)).toEqual(["review"]);
  });

  it("cannot dismiss an open review, and a settled one stays dismissed and frees the plot", async () => {
    await stuck();
    const [open] = recoveryEntries("p", [review()]);
    dismissRecovery("p", open);
    expect(kept()).toBe("TX1");
    const done = review({ state: "refunded", refundTxId: "BACK" });
    const [refunded] = recoveryEntries("p", [done]);
    expect([refunded.status, refunded.refundTxId]).toEqual(["refunded", "BACK"]);
    dismissRecovery("p", refunded);
    expect(recoveryEntries("p", [done])).toEqual([]);
    expect(kept()).toBeNull();
  });
});

describe("officer payments", () => {
  const officer = (over: Partial<PaidPurchase> = {}) => base({ parcelId: "officer:reaper", plotId: 0, ...over });

  it("says officer, not land, and keeps the id for another try", async () => {
    const failed = await runPaidPurchase(officer({ claim: refuse(503, { error: "busy" }) }));
    expect(failed?.title).toBe("Officer Not Minted Yet");
    expect(failed?.description).toContain("press Mint again");
    expect(loadPendingPayment("p", "officer:reaper")?.txId).toBe("TX1");
    const pay = paid();
    expect((await runPaidPurchase(officer({ pay })))?.title).toBe("Officer Minted");
    expect(pay).not.toHaveBeenCalled();
  });
});
