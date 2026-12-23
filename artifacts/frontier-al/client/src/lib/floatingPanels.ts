/**
 * Detached desktop panels: a rail panel can float over the globe as a movable,
 * resizable window. Pure state; the component and storage live elsewhere.
 * One window per panel, so a panel is never shown twice (the rail shows a
 * placeholder while its panel floats).
 */
export interface FloatingWindow {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  z: number;
  minimized: boolean;
}

/** Usable area: the browser window below the top bar. */
export interface Viewport {
  width: number;
  height: number;
  top: number;
}

export const MIN_W = 280;
export const MIN_H = 200;
const DEFAULT_W = 380;
const DEFAULT_H = 520;
const CASCADE = 28;
/** At least this much of a window's header stays reachable on screen. */
const GRIP_W = 48;
const GRIP_H = 32;
const VERSION = 1;
export const FLOATING_STORAGE_KEY = "frontier.floatingPanels";

const topZ = (s: FloatingWindow[]) => s.reduce((m, w) => Math.max(m, w.z), 0);

function clampWindow(w: FloatingWindow, vp: Viewport): FloatingWindow {
  const width = Math.max(MIN_W, Math.min(w.w, vp.width));
  const height = Math.max(MIN_H, Math.min(w.h, vp.height - vp.top));
  const x = Math.min(Math.max(0, w.x), vp.width - GRIP_W);
  const y = Math.min(Math.max(vp.top, w.y), vp.height - GRIP_H);
  return { ...w, x, y, w: width, h: height };
}

export function isDetached(s: FloatingWindow[], id: string): boolean {
  return s.some((w) => w.id === id);
}

export function focus(s: FloatingWindow[], id: string): FloatingWindow[] {
  const z = topZ(s) + 1;
  return s.map((w) => (w.id === id ? { ...w, z } : w));
}

export function detach(s: FloatingWindow[], id: string, vp: Viewport): FloatingWindow[] {
  if (isDetached(s, id)) return focus(s, id);
  const n = s.length;
  const x = Math.round(vp.width / 2 - DEFAULT_W / 2 + n * CASCADE);
  const y = vp.top + 40 + n * CASCADE;
  return [...s, clampWindow({ id, x, y, w: DEFAULT_W, h: DEFAULT_H, z: topZ(s) + 1, minimized: false }, vp)];
}

export function dock(s: FloatingWindow[], id: string): FloatingWindow[] {
  return s.filter((w) => w.id !== id);
}

export function moveTo(s: FloatingWindow[], id: string, x: number, y: number, vp: Viewport): FloatingWindow[] {
  return s.map((w) => (w.id === id ? clampWindow({ ...w, x, y }, vp) : w));
}

export function resizeTo(s: FloatingWindow[], id: string, width: number, height: number, vp: Viewport): FloatingWindow[] {
  return s.map((w) => (w.id === id ? clampWindow({ ...w, w: width, h: height }, vp) : w));
}

export function toggleMinimized(s: FloatingWindow[], id: string): FloatingWindow[] {
  return s.map((w) => (w.id === id ? { ...w, minimized: !w.minimized } : w));
}

export function serializeFloating(s: FloatingWindow[]): string {
  return JSON.stringify({ v: VERSION, windows: s });
}

/** Anything unreadable, from another version, or naming a panel that no longer exists restores the default. */
export function parseFloating(raw: string | null, knownIds: readonly string[], vp: Viewport): FloatingWindow[] {
  try {
    const data = JSON.parse(raw ?? "null");
    if (!data || data.v !== VERSION || !Array.isArray(data.windows)) return [];
    const seen = new Set<string>();
    const out: FloatingWindow[] = [];
    for (const w of data.windows) {
      if (!w || typeof w.id !== "string" || !knownIds.includes(w.id) || seen.has(w.id)) continue;
      if (![w.x, w.y, w.w, w.h, w.z].every((n) => typeof n === "number" && Number.isFinite(n))) continue;
      seen.add(w.id);
      out.push(clampWindow({ id: w.id, x: w.x, y: w.y, w: w.w, h: w.h, z: w.z, minimized: w.minimized === true }, vp));
    }
    return out;
  } catch {
    return [];
  }
}
