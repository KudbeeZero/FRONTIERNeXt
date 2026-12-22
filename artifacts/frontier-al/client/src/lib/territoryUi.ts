/**
 * Which territory windows are open. A tiny store because the plot card (portaled
 * to <body>) and the HUD buttons both open the same windows.
 */
import { useSyncExternalStore } from "react";

/** A part of the base window to bring into view when it opens. */
export type BaseSection = "defenses" | "resources";

export interface TerritoryUiState {
  /** The territory management window; parcelId null = the player's first base. */
  /** request numbers each open, so asking for the same section again acts again. */
  base: { parcelId: string | null; section: BaseSection | null; request: number } | null;
  terminal: boolean;
  dev: boolean;
}

let state: TerritoryUiState = { base: null, terminal: false, dev: false };
let requests = 0;
const listeners = new Set<() => void>();

function set(patch: Partial<TerritoryUiState>): void {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
}

export const territoryUi = {
  get: () => state,
  openBase: (parcelId: string | null = null, section: BaseSection | null = null) =>
    set({ base: { parcelId, section, request: ++requests }, terminal: false }),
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
