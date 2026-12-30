/** Walking round one settlement: which one, and which of its buildings is being looked at. */
import { useSyncExternalStore } from "react";
import type { BuildingType } from "@shared/territory";

export interface Inspecting { parcelId: string; building: BuildingType | null; /** The subplot being looked at, 0 to 8. */ lot: number | null; /** Only the picture: every word is put away. */ quiet: boolean; /** The camera drifts round by itself. */ drift: boolean; /** Standing on the ground, at the height of a person. */ foot: boolean }
let state: Inspecting | null = null;
const listeners = new Set<() => void>();
const set = (next: Inspecting | null) => { state = next; listeners.forEach((l) => l()); };

export const inspecting = (): Inspecting | null => state;
export const inspect = (parcelId: string, building: BuildingType | null = null): void => set({ parcelId, building, lot: null, quiet: state?.quiet ?? false, drift: state?.drift ?? true, foot: false });
/** Said when somebody asks to be taken to a place from another screen: whatever covers the planet steps aside. */
export const VISIT_EVENT = "frontier:visit";
export const visit = (parcelId: string, building: BuildingType | null = "headquarters"): void => { inspect(parcelId, building); window.dispatchEvent(new Event(VISIT_EVENT)); };
/** Asks for the sheet where subplots are bought, built on and traded. */
export const SUBPLOTS_EVENT = "frontier:subplots";
export const changeInspect = (change: Partial<Omit<Inspecting, "parcelId">>): void => { if (state) set({ ...state, ...(change.building !== undefined ? { lot: null } : change.lot != null ? { building: null } : {}), ...change }); };
export const leaveInspect = (): void => { if (state) set(null); };
export const useInspect = (): Inspecting | null => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l); }; }, inspecting, inspecting);
