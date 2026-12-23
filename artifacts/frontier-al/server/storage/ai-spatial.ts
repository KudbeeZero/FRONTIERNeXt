/**
 * Spatial index for AI range queries — CANDIDATE (Claude). Replaces the O(owned × all) loop in
 * server/storage/ai-engine.ts:350-368 (enemyPlotsInRange) with a lat/lng grid: identical results,
 * only neighbouring cells are checked. Build once per AI turn, reuse for every faction.
 */
export interface Plot { id: string; ownerId: string | null; lat: number; lng: number; biome: string }

export function sphereDistance(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const r = Math.PI / 180, dLat = (lat2 - lat1) * r, dLng = (lng2 - lng1) * r;
  const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLng / 2) * Math.sin(dLng / 2); // same expression as server/sphereUtils.ts (bit-identical)
  return 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/** Grid with cells `cellDeg` wide. A query of `range` radians covers ceil(rangeDeg / cellDeg) cells each way in latitude;
 *  in longitude the span widens towards the poles (1 / cos(lat)), and near the poles the whole ring is scanned. */
export class PlotGrid {
  private cells = new Map<string, Plot[]>();
  private order = new Map<Plot, number>();
  constructor(private readonly plots: Plot[], private readonly cellDeg = 5) {
    plots.forEach((p, i) => this.order.set(p, i));
    for (const p of plots) {
      const k = this.key(this.row(p.lat), this.col(p.lng));
      let c = this.cells.get(k); if (!c) this.cells.set(k, (c = [])); c.push(p);
    }
  }
  private row(lat: number) { return Math.floor((lat + 90) / this.cellDeg); }
  private col(lng: number) { return Math.floor((((lng + 180) % 360) + 360) % 360 / this.cellDeg); }
  private key(r: number, c: number) { return `${r}:${c}`; }

  /** All plots within `range` radians of (lat, lng). */
  near(lat: number, lng: number, range: number): Plot[] {
    const rangeDeg = (range * 180) / Math.PI;
    const rows = Math.ceil(rangeDeg / this.cellDeg);
    const cols = Math.ceil(360 / this.cellDeg);
    const r0 = this.row(lat), c0 = this.col(lng);
    // A circle that reaches a pole wraps over it: every longitude in the nearby rows can be in range.
    const crossesPole = Math.abs(lat) + rangeDeg >= 90;
    const out: Plot[] = [];
    for (let dr = -rows; dr <= rows; dr++) {
      const r = r0 + dr; if (r < 0 || r >= Math.ceil(180 / this.cellDeg)) continue;
      const bandLat = Math.max(Math.abs(-90 + r * this.cellDeg), Math.abs(-90 + (r + 1) * this.cellDeg));
      const cosLat = Math.cos((Math.min(89.999, bandLat) * Math.PI) / 180);
      const span = crossesPole || cosLat < 1e-3 ? cols :Math.min(cols, Math.ceil(rangeDeg / cosLat / this.cellDeg) + 1);
      const seen = new Set<number>();
      for (let dc = -span; dc <= span; dc++) {
        const c = (((c0 + dc) % cols) + cols) % cols; if (seen.has(c)) continue; seen.add(c);
        const cell = this.cells.get(this.key(r, c)); if (!cell) continue;
        for (const p of cell) if (sphereDistance(lat, lng, p.lat, p.lng) <= range) out.push(p);
      }
    }
    // Same order as a scan of the original array, so stable sorts break ties exactly as before.
    return out.sort((a, b) => this.order.get(a)! - this.order.get(b)!);
  }
}

/** Same contract as ai-engine.ts enemyPlotsInRange (including duplicates when two owned plots see the same target). */
export function enemyPlotsInRange(aiId: string, owned: Plot[], grid: PlotGrid, range: number, battleTargetIds: Set<string>): Plot[] {
  const out: Plot[] = [];
  for (const o of owned) for (const p of grid.near(o.lat, o.lng, range)) {
    if (!p.ownerId || p.ownerId === aiId || p.biome === "water" || battleTargetIds.has(p.id)) continue;
    out.push(p);
  }
  return out;
}
