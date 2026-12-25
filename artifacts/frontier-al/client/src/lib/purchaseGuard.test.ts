/**
 * N5, client side: never sign a payment for a plot that cannot be sold.
 *
 * The older purchase flow pays on chain first and only then asks the server to hand over the plot.
 * A plot with no price (plot 220 locally), an owned plot, or a plot under attack can only be
 * refused AFTER the buyer's ALGO has left the wallet. So the client checks first: the buy button is
 * off for such a plot, and just before signing the server's current parcel is read; the amount
 * signed is the server's price, and any doubt stops the purchase.
 */
import { describe, expect, it, vi } from "vitest";
import { purchaseBlockReason, priceToPay } from "./purchaseGuard";
import { purchaseButtonLabel } from "./purchaseMode";

describe("purchaseBlockReason", () => {
  it("blocks a plot with no price", () => {
    expect(purchaseBlockReason({ ownerId: null, purchasePriceAlgo: null })).toMatch(/not for sale/i);
    expect(purchaseBlockReason({ ownerId: null, purchasePriceAlgo: undefined })).toMatch(/not for sale/i);
  });
  it("blocks an owned plot and a plot under attack", () => {
    expect(purchaseBlockReason({ ownerId: "p", purchasePriceAlgo: 0.1 })).toMatch(/already owned/i);
    expect(purchaseBlockReason({ ownerId: null, purchasePriceAlgo: 0.1, activeBattleId: "b" })).toMatch(/under attack/i);
  });
  it("lets a priced, free, unattacked plot through, including a price of 0", () => {
    expect(purchaseBlockReason({ ownerId: null, purchasePriceAlgo: 0.1 })).toBeNull();
    expect(purchaseBlockReason({ ownerId: null, purchasePriceAlgo: 0 })).toBeNull();
  });
});

describe("priceToPay: the server's price, read just before signing", () => {
  const shown = 0.1;
  it("returns the server price when the plot is still for sale at the price shown", async () => {
    const read = vi.fn(async () => ({ ownerId: null, purchasePriceAlgo: 0.1 }));
    await expect(priceToPay(read, shown)).resolves.toEqual({ ok: true, priceAlgo: 0.1 });
  });
  it("stops when the server now has no price (held by another buyer, or not for sale)", async () => {
    const r = await priceToPay(async () => ({ ownerId: null, purchasePriceAlgo: null }), shown);
    expect(r).toMatchObject({ ok: false });
  });
  it("stops when the plot was bought meanwhile", async () => {
    const r = await priceToPay(async () => ({ ownerId: "someone", purchasePriceAlgo: 0.1 }), shown);
    expect(r).toMatchObject({ ok: false });
  });
  it("stops when the price changed, because the server would reject a smaller payment", async () => {
    const r = await priceToPay(async () => ({ ownerId: null, purchasePriceAlgo: 0.2 }), shown);
    expect(r).toMatchObject({ ok: false });
    expect((r as { reason: string }).reason).toMatch(/price changed/i);
  });
  it("stops, and signs nothing, when the server cannot be read", async () => {
    const r = await priceToPay(async () => { throw new Error("offline"); }, shown);
    expect(r).toMatchObject({ ok: false });
  });
});

describe("the buy button label for a plot that cannot be bought", () => {
  it("says so instead of 'Buy for — ALGO', in every mode", () => {
    expect(purchaseButtonLabel(null, { free: false, network: "localnet" })).toBe("Not for sale");
    expect(purchaseButtonLabel(null, { free: true, network: "testnet" })).toBe("Not for sale");
  });
});
