import type { RequestHandler } from "express";
import { getNetwork } from "../services/chain/client";
import { newIntentId, type TransitionInput } from "../services/chain/chainEventLog";

/** Atomic group purchases: on for LocalNet, opt-in on TestNet, never on MainNet. */
export function atomicPurchaseEnabled(env: Record<string, string | undefined> = process.env): boolean {
  if (getNetwork() === "mainnet") return false;
  return getNetwork() === "localnet" || env.ATOMIC_PURCHASE === "true";
}

/**
 * Where land is sold as one atomic group, the older purchase route would be a
 * second way to get a plot (without any payment when FREE_PURCHASES is on).
 */
export const refuseWhenAtomic: RequestHandler = (_req, res, next) => {
  if (!atomicPurchaseEnabled()) return next();
  res.status(409).json({ error: "Land on this server is bought as one atomic transaction." });
};

type SellableParcel = { ownerId?: string | null; purchasePriceAlgo?: number | null; activeBattleId?: string | null };

export type RefusalReason = "not-for-sale" | "owned" | "under-attack" | "parcel-unreadable";
export interface RefusedPayment { txId: string; playerId: string | null; parcelId: string; reason: RefusalReason; status: number }

/**
 * Review finding F1: a refused request that carries a payment txid is written to the purchase audit trail (the same
 * purchase_intents / chain_events rows the handler writes for every paid attempt) and logged with the FULL txid, so a
 * buyer who paid in the read-to-sign race leaves a trace an operator can find. The txid is never claimed: it stays
 * free, and nothing here moves funds or refunds. Fire-and-forget; it never throws.
 */
export function recordRefusedPayment(
  info: RefusedPayment,
  deps: { transition: (input: TransitionInput) => unknown; warn: (message: string) => void; newId: () => string } = {
    // Loaded lazily: the audit store opens the database module, which this guard must not require at import time.
    transition: (input) => void import("../services/chain/chainEventStore")
      .then((m) => m.recordPurchaseTransition(input))
      .catch((err) => console.warn(`[purchase] could not record the refused payment: ${(err as Error).message}`)),
    warn: (message) => console.warn(message),
    newId: newIntentId,
  },
): void {
  deps.warn(`[purchase] refused before payment verification (${info.reason}, ${info.status}) txId=${info.txId} parcelId=${info.parcelId} playerId=${info.playerId ?? "-"}; the payment may have been sent and is not refunded automatically`);
  deps.transition({
    intentId: deps.newId(),
    playerId: info.playerId ?? "unknown",
    kind: "plot",
    refId: info.parcelId,
    txId: info.txId,
    amount: null,
    state: "failed",
    event: "purchase_refused_unsellable",
    lastError: `refused before payment verification: ${info.reason}`,
  });
}

/**
 * The older purchase route must not take a payment for a plot that cannot be sold. It used to turn a
 * missing price into an expected amount of 0, so any confirmed payment passed verification and only
 * `purchaseLand` refused afterwards, leaving the buyer's ALGO with the admin and no refund. This
 * refuses first, before any payment is verified or any transaction id is claimed (N5). The atomic
 * route has the same rule in `service.ts`. An unknown parcel or a malformed body is left to the
 * route, which already answers 404 and 400; an unreadable parcel is refused (fail closed).
 */
export function refuseUnsellableParcel(
  getParcel: (parcelId: string) => Promise<SellableParcel | undefined | null>,
  onRefusedPayment: (info: RefusedPayment) => void = recordRefusedPayment,
): RequestHandler {
  return async (req, res, next) => {
    const parcelId = req.body?.parcelId;
    if (typeof parcelId !== "string" || parcelId.length === 0) return next();
    const refuse = (status: number, reason: RefusalReason, error: string) => {
      const txId = req.body?.algoPaymentTxId;
      if (typeof txId === "string" && txId.length > 0) {
        const playerId = typeof req.body?.playerId === "string" ? req.body.playerId : null;
        try { onRefusedPayment({ txId, playerId, parcelId, reason, status }); } catch { /* the audit trail never changes the answer */ }
        // The buyer may already have paid on chain: name the full transaction, never claim that nothing was taken.
        return void res.status(status).json({ error: `${error} Payment transaction ${txId} was not applied to this purchase and has been recorded for review.` });
      }
      res.status(status).json({ error: status === 503 ? `${error} No payment was taken.` : error });
    };
    let parcel: SellableParcel | undefined | null;
    try {
      parcel = await getParcel(parcelId);
    } catch {
      return refuse(503, "parcel-unreadable", "Could not check that this territory is for sale; try again shortly.");
    }
    if (!parcel) return next();
    if (parcel.ownerId) return refuse(409, "owned", "Territory is already owned");
    if (parcel.purchasePriceAlgo === null || parcel.purchasePriceAlgo === undefined) {
      return refuse(409, "not-for-sale", "Territory is not for sale");
    }
    if (parcel.activeBattleId) return refuse(409, "under-attack", "Territory is under attack and cannot be purchased");
    next();
  };
}
