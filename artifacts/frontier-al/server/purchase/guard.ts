import type { RequestHandler } from "express";
import { getNetwork } from "../services/chain/client";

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
): RequestHandler {
  return async (req, res, next) => {
    const parcelId = req.body?.parcelId;
    if (typeof parcelId !== "string" || parcelId.length === 0) return next();
    let parcel: SellableParcel | undefined | null;
    try {
      parcel = await getParcel(parcelId);
    } catch {
      return void res.status(503).json({ error: "Could not check that this territory is for sale. No payment was taken; try again shortly." });
    }
    if (!parcel) return next();
    if (parcel.ownerId) return void res.status(409).json({ error: "Territory is already owned" });
    if (parcel.purchasePriceAlgo === null || parcel.purchasePriceAlgo === undefined) {
      return void res.status(409).json({ error: "Territory is not for sale" });
    }
    if (parcel.activeBattleId) return void res.status(409).json({ error: "Territory is under attack and cannot be purchased" });
    next();
  };
}
