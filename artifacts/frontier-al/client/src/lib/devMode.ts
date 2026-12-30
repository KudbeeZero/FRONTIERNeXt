/** Developer controls (test accounts, practice missiles, chain read-out) are hidden until switched on in the display menu. */
import { useSyncExternalStore } from "react";

const KEY = "frontier:developer-tools";
const listeners = new Set<() => void>();
let on: boolean | null = null;

function read(): boolean {
  if (on === null) {
    try { on = window.localStorage.getItem(KEY) === "on"; } catch { on = false; }
  }
  return on;
}

export function setDevMode(next: boolean): void {
  on = next;
  try { window.localStorage.setItem(KEY, next ? "on" : "off"); } catch { /* this visit only */ }
  listeners.forEach((l) => l());
}

export function useDevMode(): boolean {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, read, () => false);
}
