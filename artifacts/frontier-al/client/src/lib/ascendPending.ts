import { calculateAscendPerDay, type LandParcel } from "@shared/schema";

/**
 * ASCEND the player can claim right now. The server's game state already folds
 * accrual since the last claim (and the influence gate) into
 * `parcel.ascendAccumulated` — see computeLiveAscendAccrued — so this must not
 * add elapsed time again.
 */
export function pendingAscendTotal(parcels: readonly LandParcel[], playerId: string | null | undefined): number {
  if (!playerId) return 0;
  return parcels.reduce((sum, p) => (p.ownerId === playerId ? sum + (p.ascendAccumulated ?? 0) : sum), 0);
}

/** Amount actually paid by POST /api/actions/claim-frontier (`claimed: { amount }`). */
export function claimedAscendAmount(data: unknown, fallback: number): number {
  const amount = (data as { claimed?: { amount?: unknown } } | null)?.claimed?.amount;
  return typeof amount === "number" ? amount : fallback;
}

/** ASCEND per day this plot earns — the same formula the server pays with. */
export function ascendRatePerDay(parcel: Pick<LandParcel, "improvements">): number {
  return calculateAscendPerDay(parcel.improvements ?? []);
}
