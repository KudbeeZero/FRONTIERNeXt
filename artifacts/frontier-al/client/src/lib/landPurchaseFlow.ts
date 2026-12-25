/**
 * The land purchase sequence behind `GameLayout.handlePurchase`, after the wallet is connected and
 * the session is authenticated (N5).
 *
 * Order matters, because the older flow pays on chain before the server hands over the plot:
 *   1. refuse a plot the cached state already shows as unsellable (no price, owned, under attack);
 *   2. atomic purchase: hand over to the server-prepared group and stop here;
 *   3. free test purchases: submit without a payment;
 *   4. otherwise read the server's plot just before signing; any doubt (no price, owned, under
 *      attack, a different price, a failed or unreadable response) stops with nothing signed;
 *   5. sign the server's price, and submit only a real transaction id.
 *
 * This narrows the window between the price read and the signature; it does not close it. A plot can
 * still be bought or repriced while the wallet dialog is open, and the server can then only refuse
 * after the payment. Only the atomic path removes that race.
 */
import { apiRequest } from "./queryClient";
import { priceToPay, purchaseBlockReason, type PurchasableParcel } from "./purchaseGuard";

export type SignResult = string | null | "cancelled";

export interface LandPurchaseDeps {
  /** Reads the plot from the server. Must throw on any failed or unreadable response. */
  readServerParcel: () => Promise<PurchasableParcel>;
  /** Asks the wallet to sign and send the payment. */
  signPayment: (plotId: number, priceAlgo: number) => Promise<SignResult>;
  /** Sends the purchase to the server, with the payment's transaction id when one was made. */
  submitPurchase: (algoPaymentTxId: string | undefined) => void;
  /** The server-prepared atomic purchase. */
  buyAtomically: () => Promise<void>;
  /** Tells the player why the purchase stopped. */
  stop: (title: string, description: string) => void;
  refreshTerritory: () => void;
}

export type LandPurchaseOutcome =
  | { kind: "blocked"; reason: string }
  | { kind: "atomic" }
  | { kind: "stopped"; reason: string }
  | { kind: "cancelled" }
  | { kind: "unpaid" }
  | { kind: "submitted"; algoPaymentTxId?: string; priceAlgo?: number };

export async function runLandPurchase(
  input: { parcel: PurchasableParcel & { plotId: number }; atomic: boolean; freePurchases: boolean },
  deps: LandPurchaseDeps,
): Promise<LandPurchaseOutcome> {
  const { parcel } = input;

  const blocked = purchaseBlockReason(parcel);
  if (blocked) {
    deps.stop("Not for Sale", blocked);
    return { kind: "blocked", reason: blocked };
  }

  if (input.atomic) {
    await deps.buyAtomically();
    return { kind: "atomic" };
  }

  if (input.freePurchases) {
    deps.submitPurchase(undefined);
    return { kind: "submitted" };
  }

  const fresh = await priceToPay(deps.readServerParcel, parcel.purchasePriceAlgo as number);
  if (!fresh.ok) {
    deps.refreshTerritory();
    deps.stop("Purchase Stopped", fresh.reason);
    return { kind: "stopped", reason: fresh.reason };
  }

  const result = await deps.signPayment(parcel.plotId, fresh.priceAlgo);
  if (result === "cancelled") return { kind: "cancelled" };
  if (typeof result !== "string") {
    deps.stop("Payment Required", "ALGO payment must be confirmed to purchase territory.");
    return { kind: "unpaid" };
  }

  deps.submitPurchase(result);
  return { kind: "submitted", algoPaymentTxId: result, priceAlgo: fresh.priceAlgo };
}

/** Reads one plot from the server; `apiRequest` throws on any non-2xx answer, and so does bad JSON. */
export function serverParcelReader(parcelId: string): () => Promise<PurchasableParcel> {
  return async () => (await apiRequest("GET", `/api/game/parcel/${encodeURIComponent(parcelId)}`)).json();
}
