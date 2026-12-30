/**
 * The nine subplots of a divided plot: a belt of holdings outside the wall, served by a lane, numbered clockwise from the gate.
 * Who owns one, what it is used for and its fortress tier come from the server's own record of it. Land nobody owns is staked
 * out and empty; land without a chosen use is levelled and empty. The belt is a drawing of the 3 by 3 grid, not a map of it.
 */
import * as THREE from "three";
import { MAX_ARCHETYPE_TIER, SUBPLOTS } from "./districtFacts";
import { ball, beam, block, box, cut, lathe, ngon, Parts, prism, ring, tube } from "./kit";
import type { Spot } from "./land";
import { PLATE } from "./settlement";

export type Use = "resource" | "trade" | "fortress" | "energy";
/** One subplot as it is drawn. `ownerId` null: for sale. */
export interface Lot { index: number; ownerId: string | null; use: Use | null; tier: 1 | 2 | 3 }
interface Row { subIndex: number; ownerId: string | null; archetype: Use | null; archetypeLevel: number }
export const lotsOf = (rows: readonly Row[]): Lot[] => rows.filter((r) => r.subIndex >= 0 && r.subIndex < SUBPLOTS).map((r) => ({ index: r.subIndex, ownerId: r.ownerId, use: r.ownerId ? r.archetype : null, tier: Math.max(1, Math.min(MAX_ARCHETYPE_TIER, r.archetypeLevel || 1)) as 1 | 2 | 3 })).sort((a, b) => a.index - b.index);

/** The belt: lane, then lots 15 wide and 6.4 deep. The ground is level out to APRON beyond the wall. */
export const WIDE = 15, DEEP = 6.4, INNER = PLATE + 2.9, MIDDLE = INNER + DEEP / 2, APRON = 11;
export interface LotPlace { x: number; z: number; /** Turns the lot's front to the settlement. */ yaw: number; /** 1, or less where a neighbour's settlement leaves less room; 0 where there is none. */ size: number }
export function placeOf(index: number, others: readonly Spot[] = []): LotPlace {
  const a = ((index + 1) * Math.PI) / 5, dir = [Math.sin(a), Math.cos(a)];
  for (const size of [1, 0.75, 0.5]) {
    const r = INNER + (DEEP * size) / 2, x = dir[0] * r, z = dir[1] * r, reach = Math.hypot(WIDE, DEEP) * 0.5 * size;
    if (others.every((o) => Math.hypot(o.x - x, o.z - z) > PLATE + reach)) return { x, z, yaw: a, size };
  }
  return { x: dir[0] * MIDDLE, z: dir[1] * MIDDLE, yaw: a, size: 0 };
}

/** What is the same for every settlement: the lane round the wall and the way to each lot. Open at the gate road. */
export function lane(): Parts {
  const p = new Parts(120), r = PLATE + 1.5;
  for (let i = 0; i < 60; i++) { const a = ((i + 0.5) / 60) * Math.PI * 2; if (Math.cos(a) > 0.994) continue; p.group({ r: [0, a, 0] }, () => { p.add("dark", box((2 * Math.PI * r) / 60 + 0.12, 0.07, 1.5), { p: [0, 0, r] }); if (i % 2) p.add("lamp", box(0.7, 0.02, 0.06), { p: [0, 0.075, r] }); }); }
  return p;
}

const pad = (p: Parts) => { p.add("concrete", block(cut(WIDE, DEEP, 0.7), 0.2, 0.995, 0.03), { p: [0, -0.02, 0] }).add("dark", box(1.5, 0.06, 0.9), { p: [0, 0.03, -DEEP / 2 - 0.4] }); for (const [x, z] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) p.add("dark", prism(0.17, 0.12, 0.8, 6), { p: [x * (WIDE / 2 - 0.5), 0.15, z * (DEEP / 2 - 0.5)] }).add("glow", prism(0.1, 0.06, 0.2, 6), { p: [x * (WIDE / 2 - 0.5), 0.95, z * (DEEP / 2 - 0.5)] }); };
const container = (p: Parts, x: number, y: number, z: number, turn: number, mat: "paint" | "hull" | "dark") => p.group({ p: [x, y, z], r: [0, turn, 0] }, () => { p.add(mat, box(2.1, 0.86, 0.88, 0.03)); for (let i = -3; i <= 3; i++) p.add("dark", box(0.05, 0.7, 0.92), { p: [i * 0.28, 0.08, 0] }); });
const turret = (p: Parts, x: number, z: number, h: number) => p.group({ p: [x, 0.18, z] }, () => { p.armoured(ngon(8, 0.95), h, 0.82, { rows: 2, size: 0.8, thick: 0.1, paint: 0.2 }).add("dark", prism(0.55, 0.5, 0.3, 8), { p: [0, h, 0] }).add("hull", block(cut(0.95, 1.1, 0.2), 0.45, [0.8, 0.7], 0.04), { p: [0, h + 0.28, 0] }); for (const s of [-1, 1]) p.add("metal", beam([0.2 * s, h + 0.5, 0.4], [0.2 * s, h + 0.66, 1.9], 0.1)); });

/** What stands on one lot, its front (the lane) at -z. */
export function lotModel(use: Use | "free" | "open", tier: 1 | 2 | 3 = 1): Parts {
  const p = new Parts(130 + tier);
  if (use === "free") {
    // Staked out and for sale.
    for (const [x, z] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) p.add("metal", prism(0.05, 0.03, 1, 5), { p: [x * (WIDE / 2 - 0.4), 0, z * (DEEP / 2 - 0.4)] }).add("lamp", box(0.12, 0.1, 0.12), { p: [x * (WIDE / 2 - 0.4), 0.98, z * (DEEP / 2 - 0.4)] });
    const w = WIDE / 2 - 0.4, d = DEEP / 2 - 0.4; for (const [a, b] of [[[-w, -d], [w, -d]], [[w, -d], [w, d]], [[w, d], [-w, d]], [[-w, d], [-w, -d]]]) p.add("metal", beam([a[0], 0.72, a[1]], [b[0], 0.72, b[1]], 0.025));
    return p;
  }
  pad(p);
  if (use === "open") { p.add("metal", prism(0.06, 0.04, 2.6, 6), { p: [-5.6, 0.18, -1.8] }).add("paint", box(0.95, 0.5, 0.03), { p: [-5.1, 2.2, -1.8] }).add("hull", box(1.8, 0.95, 1.1, 0.05), { p: [5.2, 0.18, 1.4] }).add("window", box(1, 0.3, 0.05), { p: [5.2, 0.65, 0.83] }); return p; }
  if (use === "resource") {
    p.group({ p: [-3.6, 0.18, 0.4] }, () => { p.add("dark", block(cut(3, 3, 0.5), 0.4, 0.95, 0.04)).truss(1, 0.35, 5.2, 6, 0.1, "paint").add("metal", prism(0.12, 0.12, 5.6, 8)).add("dark", box(1, 0.5, 1, 0.06), { p: [0, 2, 0] }).add("lamp", ball(0.12, 8), { p: [0, 5.75, 0] }).add("rock", lathe([[1.2, 0], [0.5, 0.35], [0, 0.4]], 12), { p: [2.1, 0, 1.4] }); });
    for (const x of [2.6, 5.1]) p.group({ p: [x, 0.18, 0.7] }, () => p.add("hull", tube(1.05, 1.05, 2.7, 20)).add("dark", ring(1.07, 0.06, 28), { p: [0, 0.9, 0], r: [Math.PI / 2, 0, 0] }).add("paint", ring(1.07, 0.09, 28), { p: [0, 2.2, 0], r: [Math.PI / 2, 0, 0] }).add("metal", lathe([[1.08, 2.7], [0.5, 3.2], [0, 3.25]], 20)));
    p.add("dark", beam([-2.4, 0.9, -0.6], [2.6, 3.5, 0.6], 0.45, 0.22)).add("metal", beam([0.2, 0.2, 0], [0.2, 2.2, 0], 0.12));
  }
  if (use === "trade") {
    const stack: [number, number, number, number, "paint" | "hull" | "dark"][] = [[-5, 0, -1.3, 0, "paint"], [-5, 0, -0.2, 0, "hull"], [-5, 0.88, -0.8, 0.04, "hull"], [-5, 0, 1.6, 0, "dark"], [-2.4, 0, 1.6, 0, "paint"], [-2.4, 0.88, 1.6, 0, "hull"], [-2.4, 0, -1.2, 0, "hull"]];
    for (const [x, y, z, t, m] of stack) container(p, x, y + 0.18, z, t, m);
    for (const x of [-6.6, -0.8]) for (const z of [-2.4, 2.5]) p.add("metal", beam([x, 0.18, z], [x, 3.7, z], 0.18));
    for (const z of [-2.4, 2.5]) p.add("paint", beam([-6.9, 3.8, z], [-0.5, 3.8, z], 0.26, 0.3)); p.add("dark", beam([-3.4, 3.95, -2.7], [-3.4, 3.95, 2.8], 0.4, 0.3)).add("metal", beam([-3.4, 3.8, 0.4], [-3.4, 2.5, 0.4], 0.05));
    p.group({ p: [3.9, 0.18, 0] }, () => { p.add("dark", block(ngon(12, 2.7), 0.16, 0.97, 0.03)).add("lamp", ring(2.3, 0.05, 40), { p: [0, 0.18, 0], r: [Math.PI / 2, 0, 0] }).add("lamp", box(1.5, 0.02, 0.18), { p: [0, 0.17, 0] }); for (const s of [-1, 1]) p.add("lamp", box(0.18, 0.02, 1.6), { p: [0.75 * s, 0.17, 0] }); });
  }
  if (use === "energy") {
    for (let i = 0; i < 4; i++) for (const z of [-1.4, 1.2]) p.group({ p: [-5.7 + i * 2.15, 0.18, z] }, () => p.add("metal", prism(0.08, 0.08, 0.8, 6)).add("dark", box(1.9, 0.07, 1.7, 0.02), { p: [0, 0.85, 0], r: [0.55, 0, 0] }).add("glass", box(1.76, 0.04, 1.56), { p: [0, 0.92, 0.02], r: [0.55, 0, 0] }));
    p.group({ p: [4.7, 0.18, 0] }, () => { p.add("dark", block(ngon(10, 1.9), 0.35, 0.95, 0.04)).armoured(ngon(10, 1.2), 1.4, 0.85, { y: 0.35, rows: 2, size: 0.8, thick: 0.1, paint: 0.25 }).add("glow", tube(0.55, 0.55, 1.5, 16), { p: [0, 1.75, 0] }).add("metal", lathe([[0.75, 3.2], [0.4, 3.55], [0, 3.6]], 16)); for (let i = 0; i < 3; i++) p.add("metal", ring(0.85, 0.07, 26), { p: [0, 2 + i * 0.45, 0], r: [Math.PI / 2, 0, 0] }); });
  }
  if (use === "fortress") {
    p.armoured(cut(4.4 + tier, 3.2, 0.6), 1.5 + tier * 0.55, [0.88, 0.78], { y: 0.18, rows: 1 + tier, size: 1, thick: 0.13, paint: 0.16 }).add("dark", block(cut(2.4, 1.7, 0.4), 0.6, 0.85, 0.05), { p: [0, 1.6 + tier * 0.55, 0] }).add("window", box(1.5, 0.14, 0.05), { p: [0, 1.9 + tier * 0.55, -0.78] }).add("dark", box(1, 1, 0.15), { p: [0, 0.18, -1.62] });
    for (const s of tier === 1 ? [1] : [-1, 1]) turret(p, 5.4 * s, 0.6, 1.1 + tier * 0.4);
    if (tier === 3) { p.add("metal", prism(0.12, 0.06, 3.4, 6), { p: [0.8, 3.6, 0.2] }).add("glow", ball(0.16, 10), { p: [0.8, 7, 0.2] }); }
    for (let i = -3; i <= 3; i++) p.add("concrete", block(cut(1.5, 0.5, 0.1), 0.75, [0.95, 0.5], 0.04), { p: [i * 1.95, 0.16, DEEP / 2 - 0.45] });
  }
  return p;
}
