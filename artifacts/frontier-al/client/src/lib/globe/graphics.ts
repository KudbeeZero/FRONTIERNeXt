/**
 * Graphics quality. It changes how finely things are drawn, never what is drawn: land, owners, buildings, battles, raids and
 * threats are the same at every setting. "High" is the default and is exactly what the game looked like before settings existed.
 */
import { useSyncExternalStore } from "react";

export const GRAPHICS = ["auto", "low", "balanced", "high", "ultra"] as const;
export type GraphicsChoice = (typeof GRAPHICS)[number];
const KEY = "frontier_graphics", ART = "/textures/planets/ascendancy/";

export interface Graphics {
  /** Pixels drawn for each pixel of the page: the least and the most. */
  dpr: [number, number];
  smoothEdges: boolean;
  planet: string;
  anisotropy: number;
  clouds: boolean;
  /** Smoke, lights and other moving decoration at settlements. */
  life: boolean;
  shadows: boolean;
}
const HIGH: Graphics = { dpr: [1, 2], smoothEdges: true, planet: ART + "planet_albedo.webp", anisotropy: 8, clouds: true, life: true, shadows: true };
export const PRESETS: Record<Exclude<GraphicsChoice, "auto">, Graphics> = {
  low: { dpr: [0.75, 1], smoothEdges: false, planet: ART + "planet_albedo_light.webp", anisotropy: 2, clouds: false, life: false, shadows: false },
  balanced: { ...HIGH, dpr: [1, 1.25], planet: ART + "planet_albedo_balanced.avif", anisotropy: 4 },
  high: HIGH,
  ultra: { ...HIGH, dpr: [1.5, 2.5], anisotropy: 16 },
};

/** What "auto" may lower, and only this: the picture gets softer, nothing disappears. */
export const AUTO_STEPS = [2, 1.25, 1, 0.8] as const;
const SLOW_MS = 26;
/** One step down when frames are slow; never up again by itself, so the picture cannot keep changing. */
export const nextStep = (step: number, frameMs: number): number => (frameMs > SLOW_MS ? Math.min(step + 1, AUTO_STEPS.length - 1) : step);

/** The middle one of the last frames. Long gaps are a hidden page or a loading screen, not a slow computer. */
export function typicalFrame(ms: readonly number[]): number | null {
  const real = ms.filter((x) => x < 250).sort((a, b) => a - b);
  return real.length < 90 ? null : real[real.length >> 1];
}

export const parseGraphics = (raw: string | null): GraphicsChoice => (GRAPHICS as readonly string[]).includes(raw ?? "") ? (raw as GraphicsChoice) : "high";
/** On the ground everything is close and large. A slow computer gets a softer picture there, and the full one back when it leaves. */
export const VISIT_STEPS = [1, 0.8, 0.62] as const;
const SLOW_VISIT_MS = 38, VISIT_FRAMES = 20;
export function nextVisitStep(step: number, ms: readonly number[]): number {
  const real = ms.filter((x) => x < 400).sort((a, b) => a - b);
  return real.length >= VISIT_FRAMES && real[real.length >> 1] > SLOW_VISIT_MS ? Math.min(step + 1, VISIT_STEPS.length - 1) : step;
}
interface State { choice: GraphicsChoice; step: number; visit: number; brokenPicture: boolean; now: Graphics }
const work = (s: Omit<State, "now">): State => {
  const base = s.choice === "auto" ? HIGH : PRESETS[s.choice], top = AUTO_STEPS[s.step];
  const dpr: [number, number] = s.choice === "auto" && s.step ? [Math.min(1, top), top] : base.dpr, screen = typeof window === "undefined" ? 1 : window.devicePixelRatio || 1, eased = Math.min(Math.max(screen, dpr[0]), dpr[1]) * VISIT_STEPS[s.visit];
  return { ...s, now: { ...base, dpr: s.visit ? [eased, eased] : dpr, ...(s.brokenPicture ? { planet: HIGH.planet } : {}) } as Graphics };
};
const read = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
let state = work({ choice: typeof window === "undefined" ? "high" : parseGraphics(read()), step: 0, visit: 0, brokenPicture: false });
const listeners = new Set<() => void>();
const set = (next: Omit<State, "now">) => { state = work(next); listeners.forEach((l) => l()); };

/** Trial, off by default: a small picture of the planet at once, the chosen one as soon as it arrives. */
export const FIRST_PLANET = ART + "planet_albedo_first.webp";
export const smallPlanetFirst = (): boolean => { try { return localStorage.getItem("frontier_planet_first") === "1"; } catch { return false; } };

export const graphics = (): Graphics => state.now;
export const graphicsChoice = (): GraphicsChoice => state.choice;
export function chooseGraphics(choice: GraphicsChoice): void {
  try { localStorage.setItem(KEY, choice); } catch { /* storage unavailable: for this visit only */ }
  set({ ...state, choice, step: 0 });
}
/** A measurement from the running game. Does nothing unless the player chose "auto". */
export function reportFrames(ms: readonly number[]): void {
  const typical = state.choice === "auto" ? typicalFrame(ms) : null;
  const step = typical === null ? state.step : nextStep(state.step, typical);
  if (step !== state.step) set({ ...state, step });
}
/** The frame times of a visit to a settlement; "ultra" is the player's own wish for the full picture. */
export function reportVisit(ms: readonly number[]): void {
  const visit = state.choice === "ultra" ? 0 : nextVisitStep(state.visit, ms);
  if (visit !== state.visit) set({ ...state, visit });
}
export function endVisit(): void { if (state.visit) set({ ...state, visit: 0 }); }
/** An older browser may not know the newer picture format: it gets the full picture instead. */
export function planetPictureFailed(url: string): boolean {
  if (url === HIGH.planet || url !== state.now.planet) return false;
  set({ ...state, brokenPicture: true });
  return true;
}
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const useGraphics = (): Graphics => useSyncExternalStore(subscribe, graphics, graphics);
export const useGraphicsChoice = (): GraphicsChoice => useSyncExternalStore(subscribe, graphicsChoice, graphicsChoice);
