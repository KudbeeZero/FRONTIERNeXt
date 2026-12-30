/**
 * Interface size: 100, 110, 125 or 150%. It scales panels and text (everything in rem) and leaves the planet alone.
 * On a window too small for the chosen size, the largest size that still leaves a usable layout is applied instead.
 */
import { useSyncExternalStore } from "react";

export const UI_SCALES = [1, 1.1, 1.25, 1.5] as const;
export type UiScaleChoice = "auto" | (typeof UI_SCALES)[number];
const KEY = "frontier:ui-scale";
/** Room the panels need, in unscaled pixels. */
const MIN_WIDTH = 960;
const MIN_HEIGHT = 540;
const DESKTOP = 768;

/** Larger by itself only on large screens, where 100% leaves small text in a sea of space. */
export const autoScale = (width: number, height: number): number =>
  width >= 2400 && height >= 1200 ? 1.25 : width >= 1800 && height >= 900 ? 1.1 : 1;

/** The size really used. Phones keep their own text size setting. */
export function appliedScale(choice: UiScaleChoice, width: number, height: number): number {
  if (width < DESKTOP) return 1;
  const wanted = choice === "auto" ? autoScale(width, height) : choice;
  return Math.max(1, Math.min(wanted, Math.floor(Math.min(width / MIN_WIDTH, height / MIN_HEIGHT) * 100) / 100));
}

export function parseChoice(raw: string | null): UiScaleChoice {
  const n = Number(raw);
  return (UI_SCALES as readonly number[]).includes(n) ? (n as UiScaleChoice) : "auto";
}

interface State { choice: UiScaleChoice; scale: number; width: number }
let state: State = { choice: "auto", scale: 1, width: 1280 };
const listeners = new Set<() => void>();

function apply(choice: UiScaleChoice): void {
  const scale = appliedScale(choice, window.innerWidth, window.innerHeight);
  if (state.choice === choice && state.scale === scale && state.width === window.innerWidth) return;
  state = { choice, scale, width: window.innerWidth };
  document.documentElement.style.setProperty("--ui-scale", String(scale));
  listeners.forEach((l) => l());
}

/** Called once, before the first render. */
export function startUiScale(): void {
  let saved: string | null = null;
  try { saved = window.localStorage.getItem(KEY); } catch { /* private window: this visit only */ }
  apply(parseChoice(saved));
  window.addEventListener("resize", () => apply(state.choice));
}

export function setUiScale(choice: UiScaleChoice): void {
  try { window.localStorage.setItem(KEY, String(choice)); } catch { /* this visit only */ }
  apply(choice);
}

const read = () => state;
export function useUiScale(): State {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, read, read);
}
