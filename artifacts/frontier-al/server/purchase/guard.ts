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
