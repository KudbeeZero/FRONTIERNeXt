/** The planet painted by plot: every point takes the terrain and holder of the nearest real plot. Pure. */
import { factionColor } from "@/lib/battle/factionColor";
import type { LandParcel } from "@shared/schema";
import type { MapView, Size } from "./projection";

export type RGB = [number, number, number];
export const BIOME_RGB: Record<string, RGB> = {
  plains: [78, 112, 62], forest: [34, 84, 52], mountain: [100, 100, 108], desert: [152, 124, 76],
  tundra: [128, 146, 160], volcanic: [112, 52, 40], swamp: [58, 84, 70], water: [18, 56, 88],
};
export const MINE_RGB: RGB = [248, 250, 252];
const OTHER_PLAYER: RGB = [103, 232, 249];
const RAD = Math.PI / 180;

/** The terrain colour as the map shows it: dimmed and cooled, so holdings and threats read first. */
export function toned(biome: string): RGB {
  const [r, g, b] = BIOME_RGB[biome] ?? BIOME_RGB.plains;
  return [Math.round(r * 0.6 + 4), Math.round(g * 0.6 + 8), Math.round(b * 0.6 + 16)];
}

/** How rough each terrain's surface looks. */
const ROUGH: Record<string, number> = { mountain: 0.3, volcanic: 0.26, tundra: 0.14, desert: 0.12, forest: 0.16, swamp: 0.1, plains: 0.08, water: 0.04 };

/** Smooth noise over the planet, the same every time and seamless across the date line. */
function height(u: number, v: number): number {
  const at = (x: number, y: number, n: number) => { const s = Math.sin((((x % n) + n) % n) * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
  let sum = 0;
  for (const [n, k] of [[96, 0.65], [288, 0.35]]) {
    const x = u * n, y = (v * n) / 2, x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
    const top = at(x0, y0, n) * (1 - fx) + at(x0 + 1, y0, n) * fx, bottom = at(x0, y0 + 1, n) * (1 - fx) + at(x0 + 1, y0 + 1, n) * fx;
    sum += k * (top * (1 - fy) + bottom * fy);
  }
  return sum;
}

/** The place under a screen point, or null off the planet. */
export function unproject(x: number, y: number, view: MapView, { w, h }: Size): { lat: number; lng: number } | null {
  const a = (x - w / 2) / view.radius, b = (h / 2 - y) / view.radius, r2 = a * a + b * b;
  if (r2 >= 1) return null;
  const c = Math.sqrt(1 - r2), phi0 = view.lat * RAD;
  const lat = Math.asin(c * Math.sin(phi0) + b * Math.cos(phi0)) / RAD;
  const lng = view.lng + Math.atan2(a, c * Math.cos(phi0) - b * Math.sin(phi0)) / RAD;
  return { lat, lng: ((((lng + 180) % 360) + 360) % 360) - 180 };
}

export interface Texture { w: number; h: number; data: Uint8ClampedArray }

const hex = (s: string): RGB => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16)) as RGB;

/** An equirectangular picture of the planet: terrain, holders tinted over it, borders between holdings. */
export function bakeTerritory(parcels: readonly LandParcel[], playerId: string, w = 2160, h = 1080): Texture {
  // Plots bucketed by position, so each texel only compares its neighbourhood.
  const cell = 4, cols = 360 / cell, rows = 180 / cell;
  const buckets: number[][] = Array.from({ length: cols * rows }, () => []);
  const xyz = parcels.map((p) => [Math.cos(p.lat * RAD) * Math.cos(p.lng * RAD), Math.cos(p.lat * RAD) * Math.sin(p.lng * RAD), Math.sin(p.lat * RAD)]);
  parcels.forEach((p, i) => buckets[Math.min(rows - 1, Math.floor((p.lat + 90) / cell)) * cols + (Math.floor((p.lng + 180) / cell) % cols)].push(i));

  const nearest = new Int32Array(w * h).fill(-1);
  for (let ty = 0; ty < h; ty++) {
    const lat = 90 - ((ty + 0.5) / h) * 180, cl = Math.cos(lat * RAD), z = Math.sin(lat * RAD);
    const row = Math.min(rows - 1, Math.floor((lat + 90) / cell));
    for (let tx = 0; tx < w; tx++) {
      const lng = ((tx + 0.5) / w) * 360 - 180, qx = cl * Math.cos(lng * RAD), qy = cl * Math.sin(lng * RAD);
      const col = Math.floor((lng + 180) / cell);
      // Meridians close up towards the poles, so look further along the row there.
      let best = -1, bestDot = -2;
      for (let reach = 1; best < 0 && reach <= cols; reach *= 2) {
        const wide = Math.min(cols / 2, Math.ceil(reach / Math.max(0.05, cl)));
        for (let dy = -reach; dy <= reach; dy++) {
          const r = row + dy;
          if (r < 0 || r >= rows) continue;
          for (let dx = -wide; dx <= wide; dx++) {
            for (const i of buckets[r * cols + ((col + dx + cols) % cols)]) {
              const d = qx * xyz[i][0] + qy * xyz[i][1] + z * xyz[i][2];
              if (d > bestDot) { bestDot = d; best = i; }
            }
          }
        }
      }
      nearest[ty * w + tx] = best;
    }
  }

  const holder = parcels.map((p) => (p.ownerId ?? ""));
  const tint = parcels.map((p): RGB | null => (p.ownerId === playerId ? MINE_RGB : p.ownerId ? (p.effectiveFaction ? hex(factionColor(p.effectiveFaction)) : OTHER_PLAYER) : null));
  const data = new Uint8ClampedArray(w * h * 4);
  for (let ty = 0; ty < h; ty++) {
    for (let tx = 0; tx < w; tx++) {
      const t = ty * w + tx, i = nearest[t];
      if (i < 0) continue;
      const biome = parcels[i].biome, over = tint[i], u = tx / w, v = ty / h;
      // Lit from the north-west: the slope towards the light is brighter than the one away from it.
      const lit = Math.max(0.75, Math.min(1.25, 1 + (height(u, v) - height(u - 0.004, v - 0.008)) * (ROUGH[biome] ?? 0.1) * 6));
      const base = toned(biome).map((c) => c * lit) as RGB;
      let rgb = base;
      if (over) {
        const right = nearest[ty * w + ((tx + 1) % w)], down = ty + 1 < h ? nearest[t + w] : i;
        const left = nearest[ty * w + ((tx + w - 1) % w)], up = ty > 0 ? nearest[t - w] : i;
        const edge = [right, down, left, up].some((n) => n >= 0 && holder[n] !== holder[i]);
        const k = parcels[i].ownerId === playerId ? 0.55 : 0.45;
        rgb = edge ? over : (base.map((c, n) => Math.round(c * (1 - k) + over[n] * k)) as RGB);
      }
      data.set([rgb[0], rgb[1], rgb[2], 255], t * 4);
    }
  }
  return { w, h, data };
}
