/**
 * Never sign a payment for a plot that cannot be sold (N5).
 *
 * The older purchase flow pays on chain first and asks the server for the plot afterwards, so a plot
 * that is not for sale can only be refused once the buyer's ALGO has left the wallet. These checks
 * run before anything is signed. The server refuses the same plots before it verifies a payment
 * (`server/purchase/guard.ts`); this keeps the client from sending the payment at all.
 */
export interface PurchasableParcel {
  ownerId?: string | null;
  purchasePriceAlgo?: number | null;
  activeBattleId?: string | null;
}

/** Why this plot cannot be bought right now, or null when it can. */
export function purchaseBlockReason(parcel: PurchasableParcel): string | null {
  if (parcel.ownerId) return "This territory is already owned.";
  if (parcel.purchasePriceAlgo === null || parcel.purchasePriceAlgo === undefined) return "This territory is not for sale.";
  if (parcel.activeBattleId) return "This territory is under attack and cannot be purchased.";
  return null;
}

export type PriceToPay = { ok: true; priceAlgo: number } | { ok: false; reason: string };

/**
 * Read the plot from the server just before signing and return the price to pay. The server prices
 * a purchase itself and rejects a smaller payment, so the amount signed is the server's, and a
 * changed price, a plot that is no longer for sale, or a read that fails all stop the purchase
 * before any ALGO moves.
 */
export async function priceToPay(
  readParcel: () => Promise<PurchasableParcel>,
  shownPriceAlgo: number,
): Promise<PriceToPay> {
  let fresh: PurchasableParcel;
  try {
    fresh = await readParcel();
  } catch {
    return { ok: false, reason: "Could not confirm this territory is for sale. Nothing was paid; try again." };
  }
  const blocked = purchaseBlockReason(fresh);
  if (blocked) return { ok: false, reason: `${blocked} Nothing was paid.` };
  const priceAlgo = fresh.purchasePriceAlgo as number;
  if (priceAlgo !== shownPriceAlgo) {
    return { ok: false, reason: `The price changed to ${priceAlgo} ALGO. Nothing was paid; review it and try again.` };
  }
  return { ok: true, priceAlgo };
}
