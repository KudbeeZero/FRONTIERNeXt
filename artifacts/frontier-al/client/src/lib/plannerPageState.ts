/**
 * Pure state helpers for the Battle Planner page.
 * Kept separate from React so the origin/target wiring is unit-testable.
 */
import type { LandParcel } from "@shared/schema";

type ParcelLike = Pick<LandParcel, "id" | "ownerId">;

/** Origin parcel: the drafted one if the player still owns it, else first owned. */
export function resolveInitialSource(
  owned: ParcelLike[],
  draftSourceId: string | null | undefined,
): string | null {
  if (draftSourceId && owned.some((p) => p.id === draftSourceId)) return draftSourceId;
  return owned[0]?.id ?? null;
}

/** Target parcel: must exist and must not be owned by the attacking player. */
export function resolveTarget<T extends ParcelLike>(
  all: T[],
  targetId: string | null | undefined,
  playerId: string,
): T | null {
  if (!targetId) return null;
  const p = all.find((x) => x.id === targetId);
  if (!p || p.ownerId === playerId) return null;
  return p;
}

export interface AttackPayloadInput {
  playerId: string;
  target: ParcelLike;
  troops: number;
  iron: number;
  fuel: number;
  crystal: number;
  commanderId?: string;
  sourceParcelId?: string;
  idempotencyKey: string;
}

export function buildAttackPayload(i: AttackPayloadInput) {
  return {
    attackerId: i.playerId,
    targetParcelId: i.target.id,
    troopsCommitted: i.troops,
    resourcesBurned: { iron: i.iron, fuel: i.fuel },
    crystalBurned: i.crystal,
    commanderId: i.commanderId,
    sourceParcelId: i.sourceParcelId,
    idempotencyKey: i.idempotencyKey,
  };
}
