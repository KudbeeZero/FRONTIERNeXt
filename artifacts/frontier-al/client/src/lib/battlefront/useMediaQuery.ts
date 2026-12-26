import { useSyncExternalStore } from "react";

export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (changed) => { const m = window.matchMedia(query); m.addEventListener("change", changed); return () => m.removeEventListener("change", changed); },
    () => window.matchMedia(query).matches,
    () => false,
  );
}
