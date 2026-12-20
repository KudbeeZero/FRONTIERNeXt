import { MINE_COOLDOWN_MS, type GameState } from "@shared/schema";

export interface MineYield {
  iron: number;
  fuel: number;
  crystal: number;
}

export interface MineParcelCooldown {
  lastMineTs: number;
  improvements: readonly { type: string; level: number }[];
}

export function effectiveMineCooldownMs(
  improvements: readonly { type: string; level: number }[],
): number {
  const aiLabLevel = improvements.find((improvement) => improvement.type === "ai_lab")?.level ?? 0;
  return Math.max(60_000, MINE_COOLDOWN_MS - aiLabLevel * 30_000);
}

export function mineCooldownRemainingMs(parcel: MineParcelCooldown, now = Date.now()): number {
  return Math.max(0, effectiveMineCooldownMs(parcel.improvements) - (now - parcel.lastMineTs));
}

export function applyMineYieldToGameState(
  state: GameState | undefined,
  action: { playerId: string; parcelId: string },
  yields: MineYield,
): GameState | undefined {
  if (!state) return state;
  return {
    ...state,
    parcels: state.parcels.map((parcel) => parcel.id === action.parcelId
      ? {
          ...parcel,
          ironStored: parcel.ironStored + yields.iron,
          fuelStored: parcel.fuelStored + yields.fuel,
          crystalStored: parcel.crystalStored + yields.crystal,
        }
      : parcel),
  };
}

export type TrackedMiningResult<T> = { started: false } | { started: true; value: T };

export async function runTrackedMiningRequest<T>(
  parcelId: string,
  activeParcelIds: Set<string>,
  onChange: (activeParcelIds: Set<string>) => void,
  request: () => Promise<T>,
): Promise<TrackedMiningResult<T>> {
  if (activeParcelIds.has(parcelId)) return { started: false };

  activeParcelIds.add(parcelId);
  onChange(new Set(activeParcelIds));
  try {
    return { started: true, value: await request() };
  } finally {
    activeParcelIds.delete(parcelId);
    onChange(new Set(activeParcelIds));
  }
}
