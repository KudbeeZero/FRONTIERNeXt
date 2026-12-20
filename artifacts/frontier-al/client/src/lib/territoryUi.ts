/**
 * Which territory windows are open. A tiny store because the plot card (portaled
 * to <body>) and the HUD buttons both open the same windows.
 */
import { useSyncExternalStore } from "react";

export interface TerritoryUiState {
  /** The territory management window; parcelId null = the player's first base. */
  base: { parcelId: string | null } | null;
  terminal: boolean;
  dev: boolean;
}

let state: TerritoryUiState = { base: null, terminal: false, dev: false };
const listeners = new Set<() => void>();

function set(patch: Partial<TerritoryUiState>): void {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

export const territoryUi = {
  get: () => state,
  openBase: (parcelId: string | null = null) => set({ base: { parcelId }, terminal: false }),
  closeBase: () => set({ base: null }),
  openTerminal: () => set({ terminal: true, base: null }),
  closeTerminal: () => set({ terminal: false }),
  toggleDev: () => set({ dev: !state.dev }),
  closeDev: () => set({ dev: false }),
};

export function useTerritoryUi(): TerritoryUiState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    territoryUi.get,
    territoryUi.get,
  );
}
