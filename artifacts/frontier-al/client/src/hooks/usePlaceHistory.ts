/**
 * The browser's Back button steps out of a place, as Escape and Return do. Opening a place adds one history entry;
 * moving between places replaces it, so Back always leads to the planet. A place left through a link (War Room to the
 * battle planner) is open again when the player comes back.
 */
import { useEffect, useRef } from "react";
import { isRailTab, type NavTab, type RailTab } from "@/lib/panelNav";

const KEY = "frontierPlace";
const read = (state: unknown): RailTab | null => {
  const tab = (state as Record<string, unknown> | null)?.[KEY];
  return typeof tab === "string" && isRailTab(tab as NavTab) ? (tab as RailTab) : null;
};

export const placeInHistory = (): RailTab | null => (typeof window === "undefined" ? null : read(window.history?.state));

/** What to do with the browser's history when `tab` is showing and the current entry holds `entry`. */
export function historyStep(tab: RailTab | null, entry: RailTab | null): "none" | "push" | "replace" | "back" {
  if (tab === entry) return "none";
  if (!tab) return "back";
  return entry ? "replace" : "push";
}

export function usePlaceHistory(tab: RailTab | null, onChange: (tab: RailTab | null) => void): void {
  const latest = useRef(onChange);
  latest.current = onChange;
  useEffect(() => {
    const step = historyStep(tab, placeInHistory());
    if (step === "back") window.history.back();
    else if (step === "push") window.history.pushState({ [KEY]: tab }, "");
    else if (step === "replace") window.history.replaceState({ ...window.history.state, [KEY]: tab }, "");
  }, [tab]);
  useEffect(() => {
    const onPop = (event: PopStateEvent) => latest.current(read(event.state));
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
}
