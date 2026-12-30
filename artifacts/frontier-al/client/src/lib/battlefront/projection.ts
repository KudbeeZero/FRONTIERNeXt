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
/** Where the map starts, from its shorter side: plots about 41 px wide at 1440×900 and 66 px at 2560×1440. */
export const homeRadius = ({ w, h }: Size) => clamp(Math.round(2.1 * Math.min(w, h)), MIN_RADIUS, MAX_RADIUS);
/** How far from a plot's centre a click still means that plot. */
export const reachFor = (radius: number) => Math.max(14, plotPx(radius) * 0.62);
/** Zoom keeping the ground under (x, y) where it is. */
export function zoomAt(view: MapView, factor: number, x: number, y: number, { w, h }: Size): MapView {
  const next = zoomBy(view, factor), k = next.radius / view.radius;
  return panBy(next, (x - w / 2) * (1 - k), (y - h / 2) * (1 - k));
}

type Point = { x: number; y: number };
/** One plot's tile on screen: a square of half-width `reach`, cut by the line halfway to each neighbour. */
export function cellOutline(at: Point, neighbours: readonly Point[], reach: number): Point[] {
  let shape: Point[] = [{ x: at.x - reach, y: at.y - reach }, { x: at.x + reach, y: at.y - reach }, { x: at.x + reach, y: at.y + reach }, { x: at.x - reach, y: at.y + reach }];
  for (const n of neighbours) {
    const dx = n.x - at.x, dy = n.y - at.y;
    if (!dx && !dy) continue;
    // Positive beyond the halfway line, on the neighbour's side.
    const past = (p: Point) => (p.x - at.x - dx / 2) * dx + (p.y - at.y - dy / 2) * dy;
    const next: Point[] = [];
    shape.forEach((p, i) => {
      const q = shape[(i + 1) % shape.length], a = past(p), b = past(q);
      if (a <= 0) next.push(p);
      if ((a < 0 && b > 0) || (a > 0 && b < 0)) next.push({ x: p.x + ((q.x - p.x) * a) / (a - b), y: p.y + ((q.y - p.y) * a) / (a - b) });
    });
    shape = next;
  }
  return shape;
}

/** Whether a chosen plot is too far out to be left where it is. */
export const needsRecentre = (p: Point | null, { w, h }: Size) => !p || p.x < w * 0.12 || p.x > w * 0.88 || p.y < h * 0.12 || p.y > h * 0.88;

/** Left edge of the card beside a plot: away from the launch plot where there is room. */
export function cardLeft(x: number, gap: number, width: number, { w }: Size, avoidX: number | null): number {
  const right = x + gap, left = x - gap - width;
  if (avoidX !== null && avoidX >= x) return left >= 0 ? left : right;
  return right + width <= w ? right : left;
}

/** A label's box, by its centre. */
export interface Box extends Point { w: number; h: number }
export const boxAt = ({ x, y }: Point, w: number, h: number): Box => ({ x, y, w, h });

/** Where a plot's LAUNCH or TARGET label goes: the preferred side (-1 above, 1 below), else the first place that covers no other label. */
export function chipSpot(at: Point, reach: number, width: number, prefer: -1 | 1, taken: readonly Box[]): Point {
  const up = { x: at.x, y: at.y - reach - 12 }, down = { x: at.x, y: at.y + reach + 14 };
  const beside = reach + width / 2 + 10;
  const spots = [...(prefer < 0 ? [up, down] : [down, up]), { x: at.x + beside, y: at.y }, { x: at.x - beside, y: at.y }];
  const free = (p: Point) => taken.every((b) => Math.abs(p.x - b.x) * 2 >= width + b.w || Math.abs(p.y - b.y) * 2 >= 18 + b.h);
  return spots.find(free) ?? spots[0];
}

const HOVER_W = 260, HOVER_H = 24;
/** Where the label under the pointer goes: below right, else below left, never off the map and never on the orders card. */
export function hoverSpot(p: Point, { w }: Size, card: { left: number; top: number; w: number; h: number } | null): { left: number; top: number } | null {
  const top = p.y + 14;
  const free = (left: number) => left >= 0 && left + HOVER_W <= w && (!card || left + HOVER_W <= card.left || left >= card.left + card.w || top + HOVER_H <= card.top || top >= card.top + card.h);
  const left = [p.x + 14, p.x - 14 - HOVER_W].find(free);
  return left === undefined ? null : { left, top };
}
