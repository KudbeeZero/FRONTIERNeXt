/** An orthographic view of the planet for the 2D tactical map. Pure. */
export interface MapView { lat: number; lng: number; /** Planet radius on screen, px. */ radius: number }
export interface Size { w: number; h: number }

const RAD = Math.PI / 180;
export const MIN_RADIUS = 260;
export const MAX_RADIUS = 6_000;
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const wrap = (lng: number) => ((((lng + 180) % 360) + 360) % 360) - 180;

export const clampView = (v: MapView): MapView => ({ lat: clamp(v.lat, -85, 85), lng: wrap(v.lng), radius: clamp(v.radius, MIN_RADIUS, MAX_RADIUS) });

/** Screen position, or null on the far side. */
export function project(lat: number, lng: number, view: MapView, { w, h }: Size): { x: number; y: number } | null {
  const phi = lat * RAD, phi0 = view.lat * RAD, d = (lng - view.lng) * RAD;
  const cos = Math.cos(phi), cosD = Math.cos(d);
  if (Math.sin(phi0) * Math.sin(phi) + Math.cos(phi0) * cos * cosD <= 0) return null;
  return { x: w / 2 + view.radius * cos * Math.sin(d), y: h / 2 - view.radius * (Math.cos(phi0) * Math.sin(phi) - Math.sin(phi0) * cos * cosD) };
}

/** Drag by screen pixels: the ground follows the pointer. */
export function panBy(view: MapView, dx: number, dy: number): MapView {
  const perPx = 1 / view.radius / RAD;
  return clampView({ ...view, lat: view.lat + dy * perPx, lng: view.lng - (dx * perPx) / Math.cos(view.lat * RAD) });
}

export const zoomBy = (view: MapView, factor: number): MapView => clampView({ ...view, radius: view.radius * factor });

export function hitTest<T extends { lat: number; lng: number }>(plots: readonly T[], view: MapView, size: Size, x: number, y: number, reach: number): T | null {
  let best: T | null = null, bestD = reach * reach;
  for (const plot of plots) {
    const p = project(plot.lat, plot.lng, view, size);
    if (!p) continue;
    const d = (p.x - x) ** 2 + (p.y - y) ** 2;
    if (d <= bestD) { best = plot; bestD = d; }
  }
  return best;
}

export type KeyAction = { pan: [number, number] } | { zoom: number } | { pick: true } | { home: true };
const STEP = 80;
/** What a key does on the map; null leaves it to the page. An arrow looks that way, so the ground moves the other. */
export function keyAction(key: string): KeyAction | null {
  switch (key) {
    case "ArrowLeft": return { pan: [STEP, 0] };
    case "ArrowRight": return { pan: [-STEP, 0] };
    case "ArrowUp": return { pan: [0, STEP] };
    case "ArrowDown": return { pan: [0, -STEP] };
    case "+": case "=": return { zoom: 1.35 };
    case "-": return { zoom: 1 / 1.35 };
    case "Enter": return { pick: true };
    case "Home": return { home: true };
    default: return null;
  }
}

/** Mean spacing of the 21,000 plots, as an angle. */
const PLOT_ANGLE = Math.sqrt((4 * Math.PI) / 21_000);
/** How wide a plot is on screen. */
export const plotPx = (radius: number) => radius * PLOT_ANGLE;
/** Where the map starts: about two dozen plots across, and never further out than a small screen's view. */
export const homeRadius = ({ w }: Size) => clamp(Math.round(Math.max(1_600, w / 24 / PLOT_ANGLE)), MIN_RADIUS, MAX_RADIUS);
/** How far from a plot's centre a click still means that plot. */
export const reachFor = (radius: number) => clamp(plotPx(radius) * 0.6, 14, 60);
/** Zoom keeping the ground under (x, y) where it is. */
export function zoomAt(view: MapView, factor: number, x: number, y: number, { w, h }: Size): MapView {
  const next = zoomBy(view, factor), k = next.radius / view.radius;
  return panBy(next, (x - w / 2) * (1 - k), (y - h / 2) * (1 - k));
}
