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

/** Where the map departs from the scene's colours: red ground reads as a rival's land. */
const MAP_RGB: Record<string, RGB> = { volcanic: [70, 66, 74] };

/** The terrain colour as the map shows it: dimmed and cooled, so holdings and threats read first. */
export function toned(biome: string): RGB {
  const [r, g, b] = MAP_RGB[biome] ?? BIOME_RGB[biome] ?? BIOME_RGB.plains;
  return [Math.round(r * 0.6 + 4), Math.round(g * 0.6 + 8), Math.round(b * 0.6 + 16)];
}

/** How rough each terrain's surface looks. */
const ROUGH: Record<string, number> = { mountain: 0.3, volcanic: 0.26, tundra: 0.14, desert: 0.12, forest: 0.16, swamp: 0.1, plains: 0.08, water: 0.04 };

/** Random values on the noise lattice, made once: the sines were most of the cost of a bake. */
function lattice(n: number) {
  const rows = n / 2 + 8, table = new Float32Array(n * rows);
  for (let y = 0; y < rows; y++) for (let x = 0; x < n; x++) { const s = Math.sin(x * 127.1 + (y - 4) * 311.7) * 43758.5453; table[y * n + x] = s - Math.floor(s); }
  return { n, table };
}
let lattices: ReturnType<typeof lattice>[] | null = null;

/** Smooth noise over the planet, the same every time and seamless across the date line. */
function height(u: number, v: number): number {
  lattices ??= [lattice(96), lattice(288)];
  let sum = 0;
  for (let o = 0; o < 2; o++) {
    const { n, table } = lattices[o];
    const x = u * n, y = (v * n) / 2, x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
    const xa = ((x0 % n) + n) % n, xb = (xa + 1) % n, row = (y0 + 4) * n;
    const top = table[row + xa] * (1 - fx) + table[row + xb] * fx, bottom = table[row + n + xa] * (1 - fx) + table[row + n + xb] * fx;
    sum += (o ? 0.35 : 0.65) * (top * (1 - fy) + bottom * fy);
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

export interface Texture {
  w: number;
  h: number;
  data: Uint8ClampedArray;
  /** Which plot each texel belongs to, and how the light falls on it (1 is level ground, stored ×100). */
  plot: Int32Array;
  lit: Uint8Array;
  /** Per plot: unit position, terrain colour, holder's colour and how strongly it tints, and who holds it (0 nobody). */
  xyz: Float64Array;
  base: Float32Array;
  tint: Float32Array;
  held: Int32Array;
}

const hex = (s: string): RGB => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16)) as RGB;

/** What depends only on where the plots are and what they are made of: kept, so a new holder only recolours. */
interface Ground { key: string; plot: Int32Array; lit: Uint8Array; xyz: Float64Array }
/** One per size: the small first picture and the full one. */
const kept = new Map<string, Ground>();

function groundKey(parcels: readonly LandParcel[], w: number, h: number): string {
  let hash = 2166136261;
  for (const p of parcels) hash = Math.imul(hash ^ Math.round(p.lat * 1e4) ^ Math.imul(Math.round(p.lng * 1e4), 31) ^ p.biome.charCodeAt(0) ^ (p.biome.charCodeAt(1) << 8), 16777619);
  return `${w}x${h}:${parcels.length}:${hash >>> 0}`;
}

/** Lays the ground a band of rows at a time: call until it returns it. */
function groundLayer(parcels: readonly LandParcel[], key: string, w: number, h: number): () => Ground | null {
  // Plots bucketed by position, about one and a half spacings to a cell, so each texel compares only a handful.
  const rows = Math.max(6, Math.min(90, Math.round(180 / (1.4 * Math.sqrt(41_253 / Math.max(1, parcels.length)))))), cols = rows * 2, cell = 180 / rows;
  const buckets: number[][] = Array.from({ length: cols * rows }, () => []);
  const xyz = new Float64Array(parcels.length * 3);
  parcels.forEach((p, i) => {
    xyz.set([Math.cos(p.lat * RAD) * Math.cos(p.lng * RAD), Math.cos(p.lat * RAD) * Math.sin(p.lng * RAD), Math.sin(p.lat * RAD)], i * 3);
    buckets[Math.min(rows - 1, Math.floor((p.lat + 90) / cell)) * cols + (Math.floor((p.lng + 180) / cell) % cols)].push(i);
  });
  /** The plots that can be nearest to a point of one cell: looked up once per cell, not once per texel. */
  const around = (row: number, col: number): Int32Array => {
    const found: number[] = [];
    for (let reach = 1; !found.length && reach <= cols; reach *= 2) {
      // Meridians close up towards the poles, so look further along the row there: all the way round next to a pole.
      const edge = Math.max(Math.abs((row - reach) * cell - 90), Math.abs((row + 1 + reach) * cell - 90));
      const wide = edge >= 90 ? cols / 2 : Math.min(cols / 2, Math.ceil(reach / Math.cos(edge * RAD)));
      for (let r = Math.max(0, row - reach); r <= Math.min(rows - 1, row + reach); r++) {
        for (let dx = -wide; dx <= (wide * 2 >= cols ? wide - 1 : wide); dx++) for (const i of buckets[r * cols + ((col + dx + cols) % cols)]) found.push(i);
      }
    }
    return Int32Array.from(found);
  };
  let nearby: Int32Array[] = [], nearbyRow = -1;
  const rough = parcels.map((p) => ROUGH[p.biome] ?? 0.1);
  const nearest = new Int32Array(w * h).fill(-1), shade = new Uint8Array(w * h);
  const cos = Float64Array.from({ length: w }, (_, tx) => Math.cos((((tx + 0.5) / w) * 360 - 180) * RAD));
  const sin = Float64Array.from({ length: w }, (_, tx) => Math.sin((((tx + 0.5) / w) * 360 - 180) * RAD));
  let ty = 0;
  return () => {
    for (const end = Math.min(h, ty + BAND); ty < end; ty++) {
      const lat = 90 - ((ty + 0.5) / h) * 180, cl = Math.cos(lat * RAD), z = Math.sin(lat * RAD), v = ty / h;
      const row = Math.min(rows - 1, Math.floor((lat + 90) / cell));
      if (row !== nearbyRow) { nearby = []; nearbyRow = row; }
      for (let tx = 0; tx < w; tx++) {
        const qx = cl * cos[tx], qy = cl * sin[tx], col = Math.floor((((tx + 0.5) / w) * 360) / cell);
        const near = (nearby[col] ??= around(row, col));
        let best = -1, bestDot = -2;
        for (let n = 0; n < near.length; n++) {
          const i = near[n], d = qx * xyz[i * 3] + qy * xyz[i * 3 + 1] + z * xyz[i * 3 + 2];
          if (d > bestDot) { bestDot = d; best = i; }
        }
        nearest[ty * w + tx] = best;
        if (best < 0) continue;
        const u = tx / w;
        // Lit from the north-west: the slope towards the light is brighter than the one away from it.
        shade[ty * w + tx] = Math.round(Math.max(0.75, Math.min(1.25, 1 + (height(u, v) - height(u - 0.004, v - 0.008)) * rough[best] * 6)) * 100);
      }
    }
    return ty < h ? null : { key, plot: nearest, lit: shade, xyz };
  };
}

/** An equirectangular picture of the planet: terrain, holders tinted over it, borders between holdings. */
export function bakeTerritory(parcels: readonly LandParcel[], playerId: string, w = 2160, h = 1080): Texture {
  const step = territoryBaker(parcels, playerId, w, h);
  let texture = step();
  while (!texture) texture = step();
  return texture;
}

/** The same picture a band at a time: call until it returns the texture. */
export function territoryBaker(parcels: readonly LandParcel[], playerId: string, w = 2160, h = 1080): () => Texture | null {
  const key = groundKey(parcels, w, h);
  const size = `${w}x${h}`;
  let ground = kept.get(size)?.key === key ? kept.get(size)! : null;
  const lay = ground ? null : groundLayer(parcels, key, w, h);

  const n = parcels.length;
  const base = new Float32Array(n * 3), tint = new Float32Array(n * 4), held = new Int32Array(n);
  const holders = new Map<string, number>();
  parcels.forEach((p, i) => {
    base.set(toned(p.biome), i * 3);
    if (!p.ownerId) return;
    if (!holders.has(p.ownerId)) holders.set(p.ownerId, holders.size + 1);
    held[i] = holders.get(p.ownerId)!;
    const mine = p.ownerId === playerId;
    tint.set([...(mine ? MINE_RGB : p.effectiveFaction ? hex(factionColor(p.effectiveFaction)) : OTHER_PLAYER), mine ? 0.55 : 0.45], i * 4);
  });
  const data = new Uint8ClampedArray(w * h * 4);
  let ty = 0;
  return () => {
    if (!ground) {
      ground = lay!();
      if (ground) kept.set(size, ground);
      return null;
    }
    const { plot: nearest, lit: shade, xyz } = ground;
    for (const end = Math.min(h, ty + BAND * 2); ty < end; ty++) {
      for (let tx = 0; tx < w; tx++) {
        const t = ty * w + tx, i = nearest[t];
        if (i < 0) continue;
        let edge = false;
        if (held[i]) {
          const mine = held[i];
          const right = nearest[ty * w + ((tx + 1) % w)], left = nearest[ty * w + ((tx + w - 1) % w)];
          const down = ty + 1 < h ? nearest[t + w] : i, up = ty > 0 ? nearest[t - w] : i;
          edge = (right >= 0 && held[right] !== mine) || (left >= 0 && held[left] !== mine) || (down >= 0 && held[down] !== mine) || (up >= 0 && held[up] !== mine);
        }
        const k = edge ? 1 : tint[i * 4 + 3], lit = shade[t] / 100;
        for (let c = 0; c < 3; c++) data[t * 4 + c] = base[i * 3 + c] * lit * (1 - k) + tint[i * 4 + c] * k;
        data[t * 4 + 3] = 255;
      }
    }
    return ty < h ? null : { w, h, data, plot: nearest, lit: shade, xyz, base, tint, held };
  };
}

/**
 * The planet for one view, one value per output pixel (the inverse of `unproject`, written flat for speed).
 * Moving: the baked picture, sampled. At rest: each pixel is given to its own nearest plot, so coasts and borders
 * are exact at any zoom, and a holding's border is a line `line` pixels wide.
 */
export function renderPlanet(texture: Texture, view: MapView, size: Size, exact: boolean, out: Uint8ClampedArray, line = 2): void {
  const step = planetPainter(texture, view, size, exact, out, line);
  while (!step());
}

/** Rows done per step: small enough that one step is a few milliseconds. */
const BAND = 8;
/** From this planet radius on screen, plots are wide enough (about 20 px) for an edge between every pair. */
const EDGED_RADIUS = 820;

/** The same picture a band of rows at a time: call until it returns true. */
export function planetPainter(texture: Texture, view: MapView, { w, h }: Size, exact: boolean, out: Uint8ClampedArray, line = 2): () => boolean {
  const { data: src, plot, lit, xyz, base, tint, held, w: tw, h: th } = texture;
  const radius = view.radius, sin0 = Math.sin(view.lat * RAD), cos0 = Math.cos(view.lat * RAD);
  const perX = tw / (2 * Math.PI), perY = th / Math.PI, turn = (view.lng + 180) * RAD;
  const owner = exact ? new Int32Array(w * h) : null, under = exact ? new Int32Array(w * h).fill(-1) : null;
  const fall = exact ? new Float32Array(w * h) : null;
  // A pixel's direction from the planet's centre is c·front + a·east + b·north: no further trigonometry.
  const sinL = Math.sin(view.lng * RAD), cosL = Math.cos(view.lng * RAD);
  const fx0 = cos0 * cosL, fy0 = cos0 * sinL, nx = -sin0 * cosL, ny = -sin0 * sinL;
  const fill = (from: number, to_: number) => { for (let y = from; y < to_; y++) {
    const b = (h / 2 - y - 0.5) / radius;
    for (let x = 0; x < w; x++) {
      const a = (x + 0.5 - w / 2) / radius, r2 = a * a + b * b;
      if (r2 >= 1) continue;
      const c = Math.sqrt(1 - r2);
      const lat = Math.asin(c * sin0 + b * cos0), lng = turn + Math.atan2(a, c * cos0 - b * sin0);
      const at = y * w + x, to = at * 4;
      // Light falls off towards the limb so the disc reads as a globe.
      const light = 1 - 0.55 * r2 * Math.sqrt(r2);
      const u = lng * perX, v = (Math.PI / 2 - lat) * perY;
      out[to + 3] = 255;
      if (!exact) {
        let tx = u | 0;
        if (tx >= tw) tx -= tw; else if (tx < 0) tx += tw;
        const at_ = (Math.min(th - 1, v | 0) * tw + tx) * 4;
        out[to] = src[at_] * light; out[to + 1] = src[at_ + 1] * light; out[to + 2] = src[at_ + 2] * light;
        continue;
      }
      const x0 = Math.floor(u - 0.5), y0 = Math.floor(v - 0.5), fx = u - 0.5 - x0, fy = v - 0.5 - y0;
      const xa = ((x0 % tw) + tw) % tw, xb = (xa + 1) % tw, ya = Math.max(0, Math.min(th - 1, y0)) * tw, yb = Math.max(0, Math.min(th - 1, y0 + 1)) * tw;
      const p = ya + xa, q = ya + xb, r = yb + xa, s = yb + xb;
      let i = plot[p];
      // Only where the surrounding texels disagree is there anything to decide.
      if (plot[q] !== i || plot[r] !== i || plot[s] !== i) {
        const px = c * fx0 - a * sinL + b * nx, py = c * fy0 + a * cosL + b * ny, pz = c * sin0 + b * cos0;
        let best = -2;
        for (let n = 0; n < 4; n++) {
          const j = plot[n === 0 ? p : n === 1 ? q : n === 2 ? r : s];
          if (j < 0) continue;
          const d = px * xyz[j * 3] + py * xyz[j * 3 + 1] + pz * xyz[j * 3 + 2];
          if (d > best) { best = d; i = j; }
        }
      }
      if (i < 0) continue;
      const shade = ((lit[p] * (1 - fx) + lit[q] * fx) * (1 - fy) + (lit[r] * (1 - fx) + lit[s] * fx) * fy) / 100;
      const k = tint[i * 4 + 3];
      for (let n = 0; n < 3; n++) out[to + n] = (base[i * 3 + n] * shade * (1 - k) + tint[i * 4 + n] * k) * light;
      under![at] = i; owner![at] = held[i]; fall![at] = light;
    }
  } };
  const borders = (from: number, to: number) => { for (let y = from; y < to; y++) {
    for (let x = 0; x < w; x++) {
      const at = y * w + x, i = under![at];
      if (i < 0) continue;
      // A faint line where one tile meets the next, so ground of one kind still reads as separate plots.
      if (radius >= EDGED_RADIUS && ((x + 1 < w && under![at + 1] >= 0 && under![at + 1] !== i) || (y + 1 < h && under![at + w] >= 0 && under![at + w] !== i))) {
        for (let n = 0; n < 3; n++) out[at * 4 + n] = out[at * 4 + n] * 0.7 + 90 * fall![at] * 0.3 + 14;
      }
      if (!owner![at]) continue;
      const mine = owner![at];
      const edge = (x + line < w && under![at + line] >= 0 && owner![at + line] !== mine)
        || (x >= line && under![at - line] >= 0 && owner![at - line] !== mine)
        || (y + line < h && under![at + line * w] >= 0 && owner![at + line * w] !== mine)
        || (y >= line && under![at - line * w] >= 0 && owner![at - line * w] !== mine);
      if (edge) for (let n = 0; n < 3; n++) out[at * 4 + n] = tint[i * 4 + n] * fall![at];
    }
  } };
  // Borders read their neighbours, so they follow once every row is filled.
  let row = 0;
  const end = exact ? 2 * h : h;
  return () => {
    if (row < h) fill(row, Math.min(h, row + BAND));
    else if (row < end) borders(row - h, Math.min(h, row - h + BAND));
    row = row < h ? Math.min(h, row + BAND) : row + BAND;
    return row >= end;
  };
}
