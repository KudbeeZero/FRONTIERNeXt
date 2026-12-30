/** The buildings of the showcase. Each one is a still part, merged by material, and a few moving parts. One unit is about three metres; a subplot is 20 wide. */
import * as THREE from "three";
import { ball, beam, block, box, cut, lathe, ngon, Parts, pipe, prism, ring, tube, type Mat, type P2, type P3 } from "./kit";

export interface Mover { parts: Parts; at: P3; turn?: P3; move: (o: THREE.Object3D, t: number, dt: number) => void }
export interface Model { still: Parts; movers: Mover[]; /** Highest point, for the camera. */ height: number; /** Chimneys: where steam leaves. */ steam?: { at: P3; size: number }[]; lights?: { at: P3; colour: string; power: number; reach: number }[] }
export type Level = 1 | 2 | 3;
export type Kind = "headquarters" | "power_plant" | "mine" | "farm" | "warehouse" | "research_facility" | "armory" | "academy" | "defence";

const mover = (at: P3, make: (p: Parts) => void, move: Mover["move"], turn?: P3, seed = 5): Mover => { const parts = new Parts(seed); make(parts); return { parts, at, move, turn }; };
const spin = (rate: number, axis: "x" | "y" | "z" = "y") => (o: THREE.Object3D, _t: number, dt: number) => { o.rotation[axis] += rate * dt; };

/** The mark of the Frontier: a chevron over a split hexagon, raised from the wall. Faces +z. */
function insignia(p: Parts, at: P3, s: number, turn: P3 = [0, 0, 0]) {
  p.group({ p: at, r: turn, s }, () => {
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2 + Math.PI / 6, b = a + Math.PI / 3 - 0.16; p.add("glow", beam([Math.cos(a) * 1.2, Math.sin(a) * 1.2, 0], [Math.cos(b) * 1.2, Math.sin(b) * 1.2, 0], 0.13, 0.14)); }
    p.add("glow", beam([-0.72, -0.35, 0], [0, 0.5, 0], 0.2, 0.18)).add("glow", beam([0.72, -0.35, 0], [0, 0.5, 0], 0.2, 0.18)).add("glow", beam([0, -0.75, 0], [0, 0.02, 0], 0.16, 0.18));
  });
}
function dish(p: Parts, r: number) {
  p.add("hull", lathe([[0.02, 0], [r * 0.45, r * 0.09], [r * 0.8, r * 0.3], [r, r * 0.52], [r * 1.02, r * 0.52], [r * 0.82, r * 0.24], [r * 0.45, r * 0.02], [0.02, -r * 0.08]], 26));
  for (let i = 0; i < 3; i++) { const a = (i / 3) * Math.PI * 2; p.add("metal", beam([Math.cos(a) * r * 0.8, r * 0.3, Math.sin(a) * r * 0.8], [0, r * 0.95, 0], 0.05)); }
  p.add("glow", ball(r * 0.09, 10), { p: [0, r * 0.95, 0] });
}
/** A landing platform on legs, with marks, lamps and a rail. */
function pad(p: Parts, r: number, h: number) {
  p.add("dark", block(ngon(12, r * 0.96), 0.34, 1, 0.06), { p: [0, h - 0.4, 0] }).add("concrete", block(ngon(12, r), 0.2, 1, 0.05), { p: [0, h - 0.1, 0] });
  p.add("paint", ring(r * 0.72, 0.035, 48), { p: [0, h + 0.1, 0], r: [Math.PI / 2, 0, 0], s: [1, 1, 0.6] }).add("lamp", ring(r * 0.93, 0.02, 48), { p: [0, h + 0.1, 0], r: [Math.PI / 2, 0, 0] });
  for (const [x, z, w, d] of [[-r * 0.25, 0, 0.14, r * 0.7], [r * 0.25, 0, 0.14, r * 0.7], [0, 0, r * 0.5, 0.14]]) p.add("paint", box(w, 0.03, d), { p: [x, h + 0.1, z] });
  p.around(12, () => p.add("lamp", box(0.09, 0.1, 0.09), { p: [r * 0.95, h + 0.1, 0] }));
  if (h > 1) p.around(5, () => { p.add("metal", beam([r * 0.7, 0, 0], [r * 0.6, h - 0.4, 0], 0.26)).add("metal", beam([r * 0.35, h - 1.6, 0], [r * 0.82, h - 0.4, 0], 0.13)); });
}
/** A dropship, 3 long, standing on its legs. Faces +z. */
export function ship(p: Parts) {
  p.armoured(cut(1.25, 3, 0.35), 0.75, [0.72, 0.82], { y: 0.45, rows: 1, size: 0.75, thick: 0.05, gap: 0.03, skip: 0, paint: 0.18 });
  p.add("window", block(cut(0.7, 0.8, 0.2), 0.32, 0.6, 0.04), { p: [0, 1.15, 0.85] }).add("dark", box(0.5, 0.25, 1.3, 0.05), { p: [0, 1.18, -0.5] });
  for (const s of [-1, 1]) {
    p.add("hull", block([[0, -0.75], [1.25 * s, -0.95], [1.25 * s, -0.35], [0, 0.6]].map(([x, z]) => [x, z] as P2).sort(() => 0), 0.12, 1, 0.03), { p: [0.5 * s, 0.85, 0], s: s > 0 ? 1 : [1, 1, 1] });
    p.add("dark", tube(0.3, 0.26, 1.15, 14), { p: [1.35 * s, 0.86, -1.2], r: [Math.PI / 2, 0, 0] }).add("glow", tube(0.21, 0.21, 0.05, 14), { p: [1.35 * s, 0.86, -1.23], r: [Math.PI / 2, 0, 0] });
    p.add("metal", beam([0.4 * s, 0.5, 0.9], [0.62 * s, 0, 1], 0.08)).add("metal", beam([0.4 * s, 0.5, -0.9], [0.62 * s, 0, -1], 0.08));
  }
}
const crates = (p: Parts, n: number, w: number, d: number, at: P3, seed: (i: number) => number) => p.group({ p: at }, () => { for (let i = 0; i < n; i++) { const s = 0.45 + seed(i) * 0.35; p.add((["dark", "paint", "hull"] as Mat[])[i % 3], box(s * 1.4, s, s, 0.04), { p: [(seed(i + 9) - 0.5) * w, 0, (seed(i + 31) - 0.5) * d], r: [0, Math.round(seed(i + 5) * 3) * 0.4, 0] }); } });
const wobble = (i: number) => ((Math.sin(i * 12.9898) * 43758.5453) % 1 + 1) % 1;

// ── 1. Command headquarters: outpost, command facility, fortress ──────────

export function headquarters(level: Level): Model {
  const p = new Parts(40 + level), movers: Mover[] = [], lights: Model["lights"] = [];
  const radar = (at: P3, r: number, rate: number) => movers.push(mover(at, (m) => { m.add("metal", tube(0.16, 0.12, r * 0.7, 10)); m.group({ p: [0, r * 0.75, 0], r: [1.05, 0, 0] }, () => dish(m, r)); }, spin(rate)));
  const mast = (at: P3, h: number) => { p.group({ p: at }, () => { p.truss(0.32, 0.1, h, Math.round(h / 0.8), 0.055); p.add("metal", tube(0.04, 0.02, h * 0.45, 6), { p: [0, h, 0] }).add("lamp", ball(0.1, 8), { p: [0, h * 1.45, 0] }); }); };

  if (level === 1) {
    // Something a landing party could raise in a week: one bunker, a watch room, a mast, a small pad.
    p.add("concrete", block(ngon(8, 6.8, 0), 0.4, 0.97, 0.1));
    p.armoured(cut(6.4, 5, 0.9), 2.3, 0.8, { y: 0.4, rows: 2, size: 1.3, paint: 0.05 });
    p.add("dark", block(cut(5.1, 3.9, 0.7), 0.25, 1, 0.08), { p: [0, 2.65, 0] }).greeble(4.4, 3.2, 2.9, 12, 0.5);
    p.armoured(cut(2.9, 2.3, 0.5), 1.3, 0.92, { y: 2.85, rows: 1, size: 1, thick: 0.08 }).windows(cut(2.86, 2.26, 0.5), 3.5, 0.42).add("hull", block(cut(3.2, 2.6, 0.55), 0.22, 0.95, 0.07), { p: [0, 4.12, 0] });
    p.add("dark", box(1.7, 1.45, 0.5, 0.08), { p: [0, 0.4, 2.55] }).add("hot", box(1.1, 0.06, 0.08), { p: [0, 1.62, 2.83] }).add("metal", box(1.15, 1.05, 0.06), { p: [0, 0.42, 2.8] });
    p.add("concrete", block(cut(2, 2.4), 0.28, [0.9, 0.6], 0.03), { p: [0, 0.14, 3.9] });
    insignia(p, [0, 2.2, 2.42], 0.42, [-0.19, 0, 0]);
    p.group({ p: [-4.9, 0.15, -3.4] }, () => pad(p, 2.1, 0.55)); mast([2.1, 2.9, -1.1], 3.6); crates(p, 9, 3.4, 3, [5, 0, -2.2], wobble);
    p.around(3, () => p.add("metal", beam([5.7, 0.4, 0], [3.4, 2.1, 0], 0.18)), 0.5);
    radar([-1.6, 2.9, -1], 0.75, 0.9);
    lights.push({ at: [0, 2.4, 5], colour: "#ffc98a", power: 14, reach: 11 });
    return { still: p, movers, height: 8, lights };
  }

  const big = level === 3, W = big ? 9.4 : 8, H1 = big ? 3.6 : 2.9;
  p.add("concrete", block(ngon(8, big ? 9.9 : 8.4), 0.5, 0.98, 0.12)).add("dark", block(ngon(8, big ? 8.7 : 7.4), 0.35, 0.97, 0.1), { p: [0, 0.45, 0] });
  p.around(8, () => p.add("glow", box(0.06, 0.07, big ? 3 : 2.4), { p: [big ? 8.32 : 7.06, 0.7, 0] }), Math.PI / 8);
  // First tier: sloped armour that a vehicle could drive up, broken by ribs.
  p.armoured(cut(W, W * 0.86, 1.7), H1, 0.82, { y: 0.8, rows: big ? 3 : 2, size: 1.35, thick: 0.17, paint: 0.06 });
  p.around(8, (i) => { if (i % 2) p.add("dark", beam([W * 0.5, 0.7, 0], [W * 0.37, H1 + 1.1, 0], 0.5, 0.7)).add("hull", beam([W * 0.54, 0.7, 0], [W * 0.41, H1 + 0.7, 0], 0.26, 0.44)); }, Math.PI / 8);
  const y2 = 0.8 + H1;
  p.add("dark", block(cut(W * 0.86, W * 0.74, 1.4), 0.35, 1, 0.1), { p: [0, y2 - 0.1, 0] }).windows(cut(W * 0.76, W * 0.64, 1.2), y2 + 0.2, 0.5);
  const h2 = big ? 3 : 2.2;
  p.armoured(cut(W * 0.72, W * 0.62, 1.2), h2, 0.8, { y: y2 + 0.65, rows: 2, size: 1.2, thick: 0.13, paint: 0.05, lit: 0.18 }).greeble(W * 0.78, W * 0.2, y2 + 0.2, 10, 0.4);
  const y3 = y2 + 0.65 + h2;
  p.add("dark", block(cut(W * 0.62, W * 0.54, 1), 0.28, 1, 0.08), { p: [0, y3, 0] });
  // Tower with vertical fins and the elevated command deck.
  const T = big ? 6.6 : 3.6, tw = big ? 3.1 : 2.8;
  p.armoured(cut(tw, tw * 0.92, 0.7), T, 0.74, { y: y3 + 0.2, rows: big ? 5 : 3, size: 0.95, thick: 0.1, lit: 0.35 });
  p.around(4, () => { p.add("hull", block([[tw * 0.42, -0.14], [tw * 0.78, -0.09], [tw * 0.78, 0.09], [tw * 0.42, 0.14]], T * 0.92, [0.72, 1], 0.05), { p: [0, y3 + 0.2, 0] }).add("glow", beam([tw * 0.8, y3 + 0.5, 0], [tw * 0.575, y3 + T * 0.88, 0], 0.045)); }, Math.PI / 4);
  const deck = (y: number, r: number) => {
    p.add("dark", block(ngon(10, r * 0.7), 0.6, 1.36, 0.02), { p: [0, y - 0.6, 0] }).add("hull", block(ngon(10, r), 0.3, 1, 0.09), { p: [0, y, 0] });
    p.add("window", block(ngon(10, r * 0.95), 0.72, 0.9, 0.01), { p: [0, y + 0.28, 0] }).around(10, () => p.add("hull", beam([r * 0.95, y + 0.24, 0], [r * 0.86, y + 1.03, 0], 0.1)), Math.PI / 10);
    p.add("hull", block(ngon(10, r * 0.99), 0.34, 0.86, 0.12), { p: [0, y + 0.98, 0] }).add("paint", block(ngon(10, r * 1.015), 0.09, 1, 0), { p: [0, y + 0.1, 0] });
  };
  const y4 = y3 + 0.2 + T;
  deck(y4, big ? 2.5 : 2.1);
  p.greeble(big ? 2.6 : 2.2, 2, y4 + 1.3, 12, 0.35);
  if (big) {
    p.armoured(ngon(8, 1.15), 1.7, 0.72, { y: y4 + 1.3, rows: 2, size: 0.8, thick: 0.07, lit: 0.4 }).add("dark", block(ngon(8, 1.05), 0.2, 1, 0.05), { p: [0, y4 + 3, 0] });
    p.add("metal", tube(0.16, 0.05, 3.6, 8), { p: [0, y4 + 3.1, 0] }).add("lamp", ball(0.13, 10), { p: [0, y4 + 6.75, 0] });
    for (const h of [0.7, 1.25, 1.75]) p.add("metal", ring(0.55 - h * 0.17, 0.035, 20), { p: [0, y4 + 3.1 + h, 0], r: [Math.PI / 2, 0, 0] });
  } else mast([0.4, y4 + 1.3, -0.3], 1.9);
  radar([big ? -1.1 : -0.9, y4 + 1.3, big ? 1.1 : 0.8], big ? 0.8 : 0.7, 1.1);

  // The gate: a deep, lit doorway under a heavy lintel with the insignia above it.
  const front = W * 0.43;
  p.add("dark", box(3.2, 2.5, 1.7, 0.12), { p: [0, 0.75, front] }).add("hull", box(3.7, 0.55, 2, 0.12), { p: [0, 2.95, front] });
  for (const s of [-1, 1]) p.add("hull", block(cut(0.7, 2, 0.15), 2.5, [0.8, 0.9], 0.1), { p: [1.65 * s, 0.75, front] }).add("glow", box(0.06, 1.8, 0.06), { p: [1.02 * s, 0.85, front + 0.88] });
  p.add("metal", box(1.9, 1.9, 0.08), { p: [0, 0.75, front + 0.82] }).add("window", box(1.5, 0.3, 0.05), { p: [0, 2.2, front + 0.86] }).add("hot", box(1.9, 0.06, 0.06), { p: [0, 2.76, front + 0.87] });
  p.add("concrete", block(cut(3.4, 4, 0), 0.72, [0.92, 0.55], 0.03), { p: [0, 0.05, front + 2.1] });
  insignia(p, [0, y2 + 0.65 + h2 * 0.52, W * 0.29 + 0.2], big ? 0.95 : 0.75, [-0.2, 0, 0]);

  // Landing platform on its own legs, joined to the second tier by a bridge.
  const lp: P3 = [big ? -6.9 : -6, 0.2, big ? -4.9 : -4.6], lh = big ? 4.4 : 3.1;
  p.group({ p: lp }, () => pad(p, 2.7, lh)).add("dark", beam([lp[0] + 1.6, lh + 0.05, lp[2] + 1.6], [-1.8, lh + 0.05, -1.4], 0.26, 1.1));
  p.railing([[lp[0] + 2.1, lh + 0.2, lp[2] + 1.5], [-2.2, lh + 0.2, -2]], 0.4);
  movers.push(mover([lp[0], lp[1] + lh + 0.1, lp[2]], ship, (o, t) => { const k = (t % 46) / 46, up = k < 0.55 ? 0 : k < 0.68 ? (k - 0.55) / 0.13 : k < 0.85 ? 1 : 1 - (k - 0.85) / 0.15, s = up * up * (3 - 2 * up); o.position.y = lp[1] + lh + 0.1 + s * 26; o.position.x = lp[0] - s * s * 30; o.rotation.y = 0.7 + s * 0.8; o.rotation.z = Math.sin(s * Math.PI) * 0.12; }, [0, 0.7, 0], 77));
  // Communications array on the other shoulder.
  p.group({ p: [W * 0.3, y2 + 0.25, -W * 0.28] }, () => { p.truss(0.5, 0.26, big ? 5 : 3.4, big ? 6 : 4, 0.06); for (const [y, a] of [[1.6, 0.4], [2.7, 2.2], [3.9, 4]] as const) if (y < (big ? 5 : 3.4)) p.group({ p: [Math.cos(a) * 0.45, y, Math.sin(a) * 0.45], r: [0, -a, -1.35] }, () => dish(p, 0.55)); });
  crates(p, 10, 2.6, 4, [big ? 8 : 6.8, 0.1, 2.8], wobble);
  lights.push({ at: [0, 3, front + 3.4], colour: "#ffc98a", power: 26, reach: 15 }, { at: [lp[0], lh + 3, lp[2]], colour: "#cfe6ff", power: 14, reach: 11 });

  if (big) {
    // Four corner bastions with twin guns that search the horizon, joined by walls.
    const c = 7.6;
    for (const [i, [x, z]] of ([[c, c], [-c, c], [c, -c]] as P2[]).entries()) {
      p.group({ p: [x, 0, z], r: [0, Math.atan2(x, z), 0] }, () => {
        p.armoured(ngon(6, 1.75), 3.1, 0.78, { rows: 2, size: 1.3, thick: 0.13, paint: 0.1 }).add("dark", block(ngon(6, 1.62), 0.3, 1, 0.08), { p: [0, 3.1, 0] }).windows(ngon(6, 1.37), 2.62, 0.2, 0.05);
      });
      movers.push(mover([x, 3.4, z], (m) => { m.add("dark", tube(0.75, 0.68, 0.3, 14)); m.armoured(cut(1.3, 1.5, 0.35), 0.75, 0.75, { y: 0.3, rows: 1, size: 0.7, thick: 0.06, paint: 0.3 }); for (const s of [-1, 1]) m.add("metal", tube(0.13, 0.1, 2.5, 10), { p: [0.3 * s, 0.68, 0.5], r: [Math.PI / 2 - 0.12, 0, 0] }).add("dark", tube(0.17, 0.17, 0.4, 10), { p: [0.3 * s, 0.95, 2.6], r: [Math.PI / 2 - 0.12, 0, 0] }); }, (o, t) => { o.rotation.y = Math.atan2(x, z) + Math.sin(t * 0.23 + i * 2) * 0.7; }, [0, 0, 0], 90 + i));
    }
    for (const [a, b] of [[[c - 1.5, 0, c], [2.9, 0, c + 0.6]], [[-c + 1.5, 0, c], [-2.9, 0, c + 0.6]], [[c, 0, c - 1.5], [c, 0, -c + 1.5]]] as [P3, P3][]) {
      const l = Math.hypot(b[0] - a[0], b[2] - a[2]), mid: P3 = [(a[0] + b[0]) / 2, 0, (a[2] + b[2]) / 2];
      p.group({ p: mid, r: [0, -Math.atan2(b[2] - a[2], b[0] - a[0]), 0] }, () => { p.armoured(cut(l, 0.9), 1.7, [1, 0.6], { rows: 1, size: 1.2, thick: 0.1 }).add("glow", box(l * 0.9, 0.05, 0.05), { p: [0, 1.72, 0] }); });
    }
    // Shield emitters.
    p.around(4, () => { p.add("dark", prism(0.42, 0.24, 1.2, 6), { p: [W * 0.33, y2 + 0.2, 0] }).add("glow", ball(0.2, 12), { p: [W * 0.33, y2 + 1.55, 0] }).add("metal", ring(0.3, 0.035, 18), { p: [W * 0.33, y2 + 1.55, 0], r: [Math.PI / 2, 0, 0] }); }, 0);
  }
  return { still: p, movers, height: big ? 22 : 14, lights };
}

// ── 2. Fusion power plant ─────────────────────────────────────────────────

/** Level 1 holds its star with four coils and one tower; 2 closes the ring; 3 adds the second tower, the walkway and the switchyard. */
export function powerPlant(level: Level = 3): Model {
  const p = new Parts(11), movers: Mover[] = [], CY = 4.3;
  p.add("concrete", block(cut(17.4, 17.4, 3), 0.35, 0.985, 0.1)).add("dark", block(ngon(16, 5), 0.5, 0.96, 0.12), { p: [0, 0.3, 0] }).add("hull", block(ngon(16, 4.1), 0.45, 0.93, 0.12), { p: [0, 0.75, 0] });
  // Eight superconducting D-coils stand around the core like ribs; that is the silhouette of this building.
  p.around(level === 1 ? 4 : 8, (i) => {
    const o: P2[] = [[1.75, 0.9], [2.9, 0.9], [4.2, 2], [4.75, 4.3], [4.2, 6.6], [2.9, 7.7], [1.75, 7.7]];
    for (let k = 0; k + 1 < o.length; k++) { const a: P3 = [o[k][0], o[k][1], 0], b: P3 = [o[k + 1][0], o[k + 1][1], 0]; p.add(k === 2 || k === 3 ? "hull" : "dark", beam(a, b, 0.62, 0.72)); if (k > 0 && k < 5) p.add("paint", beam([a[0] + 0.24, a[1], 0], [b[0] + 0.24, b[1], 0], 0.24, 0.3)); }
    p.add("metal", box(0.95, 0.5, 1, 0.08), { p: [4.35, 4.05, 0] }).add("glow", box(0.1, 1.1, 0.12), { p: [4.98, 3.75, 0] }).add("dark", block(cut(1.5, 1.2, 0.2), 1.7, 0.7, 0.1), { p: [4.4, 0.4, 0] });
    if (i % 2) p.add("metal", pipe([[4.4, 1.9, 0.4], [5.5, 1.9, 0.6], [6.2, 0.9, 0.8], [6.2, 0.3, 0.8]], 0.14));
  }, Math.PI / 8);
  for (const [y, r] of [[1.15, 3.1], [7.45, 3.1]]) p.add("metal", ring(r, 0.16, 48), { p: [0, y, 0], r: [Math.PI / 2, 0, 0] });
  // Upper and lower injectors that hold the core.
  p.add("dark", lathe([[1.6, 0], [1.45, 0.6], [0.75, 1.2], [0.55, 1.75], [0.02, 1.8]], 24), { p: [0, 1.15, 0] }).add("dark", lathe([[0.02, 0], [0.55, 0.05], [0.75, 0.6], [1.45, 1.2], [1.6, 1.8], [1.1, 2.2], [0.02, 2.2]], 24), { p: [0, 5.65, 0] });
  p.add("hull", block(ngon(12, 1.75), 0.55, 0.8, 0.12), { p: [0, 7.8, 0] }).greeble(1.6, 1.6, 8.3, 9, 0.35).add("metal", tube(0.12, 0.05, 1.6, 8), { p: [0, 8.3, 0] }).add("lamp", ball(0.1, 8), { p: [0, 9.95, 0] });
  // Catwalk around the coils with stairs.
  if (level === 3) p.add("metal", ring(5.75, 0.22, 48), { p: [0, 3.05, 0], r: [Math.PI / 2, 0, 0], s: [1, 1, 0.2] });
  if (level === 3) p.railing(Array.from({ length: 25 }, (_, i): P3 => { const a = (i / 24) * Math.PI * 2; return [Math.cos(a) * 5.92, 3.08, Math.sin(a) * 5.92]; }), 0.4);
  if (level === 3) p.around(8, () => p.add("metal", beam([5.75, 0.3, 0], [5.75, 3.05, 0], 0.09)), 0);
  // The core and its three containment rings.
  movers.push(mover([0, CY, 0], (m) => m.add("hot", ball(0.92, 26)), (o, t) => { o.scale.setScalar(1 + Math.sin(t * 3.1) * 0.03 + Math.sin(t * 7.7) * 0.015); o.rotation.y = t; }));
  for (const [i, r] of [1.35, 1.72, 2.1].slice(0, level).entries()) movers.push(mover([0, CY, 0], (m) => { m.add("metal", ring(r, 0.085, 56)).add("glow", ring(r, 0.035, 56), { s: [1.06, 1.06, 1] }); m.group({ r: [Math.PI / 2, 0, 0] }, () => m.around(10, () => m.add("dark", box(0.2, 0.3, 0.26, 0.04), { p: [r, -0.15, 0] }))); }, (o, _t, dt) => { o.rotation.x += dt * (0.75 - i * 0.16); o.rotation.y += dt * (0.4 + i * 0.22) * (i % 2 ? -1 : 1); }, [i, i * 0.8, 0], 31 + i));
  // Two waisted cooling towers with ribs.
  const steam: Model["steam"] = [];
  for (const [x, z] of ([[-6.4, -6.2], [-1.9, -7.2]] as P2[]).slice(0, level === 3 ? 2 : 1)) {
    p.group({ p: [x, 0.3, z], s: 0.92 }, () => {
      p.add("hull", lathe([[1.85, 0.7], [1.45, 2.4], [1.22, 4.2], [1.24, 5.2], [1.42, 6.2], [1.3, 6.2], [1.12, 5.2], [1.1, 4.2], [1.3, 2.4]], 32)).add("paint", tube(1.36, 1.44, 0.3, 32, true), { p: [0, 5.82, 0], s: 1.015 });
      p.around(14, () => { p.add("dark", beam([1.95, 0, 0], [1.75, 1, 0.3], 0.12)).add("dark", beam([1.95, 0, 0], [1.75, 1, -0.3], 0.12)); });
      p.around(16, () => p.add("dark", beam([1.84, 0.8, 0], [1.24, 4.2, 0], 0.07)));
    });
    steam.push({ at: [x, 6.1, z], size: 1.25 });
  }
  // Heat exchangers: finned drums in a row.
  p.group({ p: [6.7, 0.35, -5.3] }, () => { for (let i = 0; i < level; i++) { p.add("metal", tube(0.72, 0.72, 3.2, 20), { p: [0, 0.95, i * 1.75 - 1], r: [0, 0, Math.PI / 2], s: 1 }); for (let k = 0; k < 9; k++) p.add("dark", tube(0.86, 0.86, 0.07, 20), { p: [-0.35 - k * 0.32, 0.95, i * 1.75 - 1], r: [0, 0, Math.PI / 2] }); p.add("concrete", box(2.6, 0.4, 0.5, 0.05), { p: [-1.6, 0, i * 1.75 - 1] }); } });
  // Conduits to the core, control house, transformer yard.
  p.add("glow", pipe([[4.4, 0.65, -4.6], [3.4, 0.62, -3.9], [2.6, 0.95, -3]], 0.07)).add("metal", pipe([[5, 1.4, -6.3], [5, 2.3, -5], [4.4, 2.3, -3.6], [3.2, 1.6, -2.6]], 0.22)).add("metal", pipe([[-5, 1, -5.2], [-4.6, 1.4, -4], [-3.6, 1.2, -2.8]], 0.26));
  if (level === 3) p.add("metal", pipe([[-1.9, 1, -5.4], [-1.7, 1.5, -4.6], [-1.5, 1.2, -3.8]], 0.26));
  p.group({ p: [-6.3, 0.35, 5.8], r: [0, 0.75, 0] }, () => { p.armoured(cut(4.2, 2.6, 0.5), 1.9, 0.9, { rows: 1, size: 1.2, thick: 0.1, paint: 0.1 }).windows(cut(3.95, 2.42, 0.5), 1.15, 0.45, 0.13).greeble(3, 1.6, 1.9, 8, 0.4); p.add("dark", box(0.9, 1.2, 0.2, 0.04), { p: [0, 0, 1.33] }).add("hot", box(0.7, 0.05, 0.05), { p: [0, 1.28, 1.42] }); });
  if (level > 1) p.group({ p: [6.1, 0.35, 5.8] }, () => { for (let x = 0; x < 3; x++) for (let z = 0; z < 2; z++) p.group({ p: [x * 1.5 - 1.5, 0, z * 1.8 - 0.9] }, () => { p.add("dark", box(0.95, 0.9, 1.1, 0.08)); for (const k of [-0.28, 0, 0.28]) p.add("concrete", tube(0.07, 0.05, 0.6, 8), { p: [k, 0.9, 0] }).add("glow", ball(0.06, 8), { p: [k, 1.52, 0] }); }); p.railing([[-2.6, 0, -2], [2.4, 0, -2], [2.4, 0, 2], [-2.6, 0, 2], [-2.6, 0, -2]], 0.8); });
  return { still: p, movers, height: 11, steam, lights: [{ at: [0, CY, 0], colour: "#ff8a3c", power: 90, reach: 17 }, { at: [6, 3.4, 5.8], colour: "#9fe6ff", power: 10, reach: 8 }] };
}

// ── 3. Industrial mine ────────────────────────────────────────────────────

/** Where the pit is, in the mine's own coordinates; the ground is dug out there. */
export const PIT = { x: -3.6, z: -3.2, r: 4.9, depth: 3.2 };
/** The rim of a pit that stands on the ground instead of being dug into it: the game's planet has no hole to put it in. */
const RIM = 1.7;
function crater(p: Parts) {
  const out: P2[] = [[PIT.r + 2.5, 0], [PIT.r + 1.5, RIM * 0.75], [PIT.r + 0.75, RIM], [PIT.r, RIM]];
  for (let i = 0; i < 4; i++) { const r = PIT.r - i * 1.05, y = RIM - ((i + 1) * (RIM - 0.12)) / 4; out.push([r - 0.25, y], [r - 1.05, y - 0.01]); }
  p.add("rock", lathe([...out, [0.02, 0.1] as P2].reverse(), 40), { p: [PIT.x, 0, PIT.z] });
}
/** Level 1 is a shaft and a small pit; 2 brings the bucket-wheel excavator; 3 the belt, the crusher and the silos. */
export function mine(level: Level = 3, raised = false): Model {
  const p = new Parts(23), movers: Mover[] = [];
  if (raised) crater(p);
  // Rim, ramp lamps and boulders of the open pit (the pit itself is part of the ground).
  p.group({ p: [PIT.x, raised ? RIM : 0, PIT.z] }, () => { p.around(18, (i) => { if (i % 6 !== 4) p.add(i % 3 ? "rock" : "concrete", box(0.7, 0.4 + wobble(i) * 0.4, 1.3 + wobble(i + 3) * 0.4, 0.1), { p: [PIT.r + 0.35, 0, 0], r: [0, wobble(i + 7) * 0.4, 0] }); if (i % 3 === 0) p.add("metal", tube(0.04, 0.04, 1.2, 6), { p: [PIT.r + 0.1, 0, 0.9] }).add("lamp", ball(0.1, 8), { p: [PIT.r + 0.1, 1.25, 0.9] }); }); });
  // The bucket-wheel excavator: tracks, a turning body, a long boom, a cab, a counterweight on cables.
  if (level > 1) movers.push(mover([3.1, 0, -4.7], (m) => {
    m.armoured(cut(2.6, 2.6, 0.6), 1.2, 0.86, { y: 1.05, rows: 1, size: 0.9, thick: 0.08, mat: "paint", paint: 0 }).add("dark", tube(1.1, 1, 0.45, 20), { p: [0, 0.65, 0] }).greeble(1.8, 1.8, 2.25, 6, 0.4);
    m.group({ p: [0, 2.2, 0] }, () => m.truss(0.62, 0.2, 3, 4, 0.08));
    for (const s of [-1, 1]) { for (let i = 0; i < 9; i++) { const a: P3 = [-0.7 - i * 0.62, 1.9 - i * 0.1, 0.42 * s], b: P3 = [-0.7 - (i + 1) * 0.62, 1.8 - i * 0.1, 0.42 * s], c: P3 = [-1 - i * 0.62, 2.7 - i * 0.16, 0.3 * s]; m.add("paint", beam(a, b, 0.13)).add("paint", beam(a, c, 0.07)).add("paint", beam(c, b, 0.07)); if (i < 8) m.add("paint", beam(c, [-1 - (i + 1) * 0.62, 2.54 - i * 0.16, 0.3 * s], 0.1)); if (s > 0) m.add("metal", beam(a, [a[0], a[1], -0.42], 0.06)); } m.add("metal", beam([0, 5.15, 0.1 * s], [-5.4, 1.75, 0.3 * s], 0.035)).add("metal", beam([0, 5.15, 0.1 * s], [3.1, 2.5, 0.4 * s], 0.035)).add("dark", beam([0.6, 2, 0.5 * s], [3.2, 2.35, 0.5 * s], 0.18)); }
    m.add("concrete", box(1.2, 1.1, 1.9, 0.1), { p: [3.1, 1.75, 0] }).add("dark", box(4.8, 0.1, 0.4), { p: [-3.3, 1.9, 0], r: [0, 0, 0.16] });
    m.group({ p: [-1.1, 2.4, 1.05] }, () => m.add("window", block(cut(0.85, 0.85, 0.15), 0.6, 0.85, 0.05)).add("paint", block(cut(0.8, 0.8, 0.14), 0.14, 0.9, 0.04), { p: [0, 0.6, 0] }));
  }, (o, t) => { o.rotation.y = -0.12 + Math.sin(t * 0.16) * 0.3; }, [0, 0, 0], 61));
  if (level > 1) for (const s of [-1, 1]) p.group({ p: [3.1, 0, -4.7 + s * 1.15] }, () => { p.add("dark", box(3.9, 0.78, 0.8, 0.24)); for (let i = 0; i < 13; i++) p.add("metal", box(0.13, 0.06, 0.86), { p: [-1.75 + i * 0.29, 0.77, 0] }); for (let i = 0; i < 5; i++) p.add("metal", tube(0.27, 0.27, 0.1, 14), { p: [-1.4 + i * 0.7, 0.38, 0.42 * s], r: [Math.PI / 2, 0, 0] }); });
  // The wheel hangs at the end of the boom and follows it.
  if (level > 1) movers.push(mover([3.1, 0, -4.7], (m) => { m.group({ p: [0, 0, 0] }, () => { m.add("dark", ring(1.25, 0.13, 30)).add("paint", ring(0.95, 0.08, 30)).add("metal", tube(0.26, 0.26, 0.9, 14), { p: [0, 0, -0.45], r: [Math.PI / 2, 0, 0] }); for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; m.add("metal", beam([0, 0, 0], [Math.cos(a) * 1.25, Math.sin(a) * 1.25, 0], 0.09)).add("dark", box(0.5, 0.42, 0.62, 0.05), { p: [Math.cos(a) * 1.42, Math.sin(a) * 1.42 - 0.2, 0], r: [0, 0, a] }); } }); }, (o, t, dt) => { const a = -0.12 + Math.sin(t * 0.16) * 0.3; o.position.set(3.1 - Math.cos(a) * 6.5, 0.95, -4.7 + Math.sin(a) * 6.5); o.rotation.order = "YXZ"; o.rotation.y = a; o.rotation.z += dt * 1.1; }, undefined, 62));
  // Headframe over the shaft, with two turning sheaves.
  p.group({ p: [-5.6, 0, 5.4] }, () => { p.add("concrete", block(cut(4.4, 4.4, 0.6), 0.6, 0.95, 0.1)).truss(1.7, 0.85, 7.2, 6, 0.13, "paint"); p.add("dark", box(2.2, 0.3, 2.2, 0.06), { p: [0, 7.1, 0] }).railing([[-1.05, 7.4, -1.05], [1.05, 7.4, -1.05], [1.05, 7.4, 1.05], [-1.05, 7.4, 1.05], [-1.05, 7.4, -1.05]], 0.4); for (const s of [-1, 1]) p.add("metal", beam([1.1, 7.1, 0.35 * s], [4.4, 0.3, 0.5 * s], 0.2)).add("metal", beam([0, 7.9, 0.35 * s], [4.9, 1.5, 0.3 * s], 0.03)); p.add("dark", tube(0.95, 0.95, 0.5, 20), { p: [0, 0.55, 0] }).add("hot", ring(0.95, 0.05, 28), { p: [0, 1.06, 0], r: [Math.PI / 2, 0, 0] }).add("lamp", ball(0.11, 8), { p: [0.9, 8.1, 0.9] }); });
  for (const s of [-1, 1]) movers.push(mover([-5.6, 7.95, 5.4 + 0.38 * s], (m) => { m.add("metal", ring(0.72, 0.07, 28)); for (let i = 0; i < 6; i++) m.add("metal", beam([0, 0, 0], [Math.cos(i * 1.047) * 0.7, Math.sin(i * 1.047) * 0.7, 0], 0.05)); }, spin(1.7 * s, "z"), undefined, 63));
  p.group({ p: [-0.6, 0, 6.2] }, () => { p.armoured(cut(3, 2.5, 0.3), 2, 0.95, { rows: 1, size: 1.1, thick: 0.09 }).greeble(2.4, 1.8, 2, 8, 0.45).windows(cut(2.9, 2.4, 0.3), 1.2, 0.35, 0.12); });
  // Conveyor from the pit up to the crusher and the ore silos.
  const from: P3 = [0.9, 0.7, -1.4], to: P3 = [5.6, 5.3, 2.6];
  if (level === 3) {
  for (const s of [-1, 1]) p.add("metal", beam([from[0] - 0.35 * s, from[1], from[2] + 0.4 * s], [to[0] - 0.35 * s, to[1], to[2] + 0.4 * s], 0.14, 0.24));
  p.add("dark", beam(from, to, 0.08, 0.62));
  for (const k of [0.3, 0.62, 0.9]) { const x = from[0] + (to[0] - from[0]) * k, y = from[1] + (to[1] - from[1]) * k, z = from[2] + (to[2] - from[2]) * k; for (const s of [-1, 1]) p.add("metal", beam([x, y, z], [x - 0.6 * s, 0, z + 0.7 * s], 0.12)); }
  movers.push(...Array.from({ length: 9 }, (_, i) => mover(from, (m) => { for (let k = 0; k < 3; k++) m.add(k === 1 ? "glow" : "rock", box(0.26, 0.2, 0.28, 0.06), { p: [(wobble(i * 3 + k) - 0.5) * 0.3, 0.05, k * 0.2 - 0.2], r: [k, i, 0], s: k === 1 ? 0.6 : 1 }); }, (o, t) => { const k = (t * 0.075 + i / 9) % 1; o.position.set(from[0] + (to[0] - from[0]) * k, from[1] + 0.12 + (to[1] - from[1]) * k, from[2] + (to[2] - from[2]) * k); }, undefined, 100 + i)));
  p.group({ p: [6.4, 0, 3.2] }, () => {
    p.armoured(cut(2.6, 2.6, 0.5), 1.5, 1, { y: 4, rows: 1, size: 1.1, thick: 0.09, paint: 0.25 }).add("dark", block(cut(1.3, 1.3, 0.3), 1.2, 1.9, 0), { p: [0, 2.8, 0] }).greeble(1.8, 1.8, 5.5, 6, 0.35);
    for (const [x, z] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) p.add("metal", beam([x * 1.25, 0, z * 1.25], [x * 1.05, 4.1, z * 1.05], 0.2)); p.add("rock", block(ngon(9, 1.6), 1.2, 0.12, 0));
  });
  }
  for (const z of [6.9, 0].slice(0, level - 1)) p.group({ p: [z ? 3.4 : 7.6, 0, z || -1] }, () => { p.add("hull", tube(1.05, 1.05, 3.4, 22), { p: [0, 0.8, 0] }).add("dark", tube(0.4, 1.05, 0.7, 22), { p: [0, 0.15, 0] }).add("paint", tube(1.08, 1.08, 0.35, 22, true), { p: [0, 3.4, 0] }).add("hull", tube(1.05, 0.35, 0.5, 22), { p: [0, 4.2, 0] }).around(4, () => p.add("metal", beam([1.05, 0, 0], [1, 1.2, 0], 0.13)), 0.6); });
  // Ore heaps and the hauler that carries them off.
  for (const [x, z, r] of [[1, 3.4, 0.9], [7.4, -6.8, 1.5], [5.7, -7.8, 1]].slice(0, level)) p.add("rock", block(ngon(11, r), r * 0.75, 0.2, 0.05), { p: [x, 0, z] }).add("glow", prism(0.12, 0.02, 0.4, 5), { p: [x + 0.3, r * 0.55, z + 0.2], r: [0.3, 0, 0.3] }).add("glow", prism(0.09, 0.02, 0.3, 5), { p: [x - 0.4, r * 0.4, z + 0.3], r: [0.5, 0, -0.3] });
  return { still: p, movers, height: 9, lights: [{ at: [-1.6, 4.5, 1.6], colour: "#ffb35c", power: 34, reach: 15 }] };
}

// ── The rest of the settlement ────────────────────────────────────────────

/** One dome, two, three; the growing towers come last. */
export function farm(level: Level = 3): Model {
  const p = new Parts(31), movers: Mover[] = [];
  p.add("concrete", block(cut(17, 17, 3), 0.3, 0.985, 0.08));
  for (const [x, z, r, n] of [[-3.7, -3.4, 4, 5], [4.6, -3.9, 3, 4], [-0.2, 4.7, 3.3, 4]].slice(0, level)) p.group({ p: [x, 0.3, z] }, () => {
    p.add("hull", tube(r * 1.03, r * 1.01, 0.55, 40)).add("paint", tube(r * 1.035, r * 1.035, 0.1, 40, true), { p: [0, 0.36, 0] }).add("glass", ball(r, 36, true), { p: [0, 0.5, 0], s: [1, 0.86, 1] });
    p.around(8, () => { for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI * 0.5, b = ((k + 1) / 6) * Math.PI * 0.5; p.add("metal", beam([Math.cos(a) * r, 0.5 + Math.sin(a) * r * 0.86, 0], [Math.cos(b) * r, 0.5 + Math.sin(b) * r * 0.86, 0], 0.09)); } });
    for (const h of [0.34, 0.68]) p.add("metal", ring(r * Math.cos(Math.asin(h)), 0.05, 40), { p: [0, 0.5 + h * r * 0.86, 0], r: [Math.PI / 2, 0, 0] });
    p.add("rock", tube(r * 0.93, r * 0.93, 0.62, 30));
    // Stepped growing beds and one tree in the middle.
    for (let i = 1; i < n; i++) { const q = (i / n) * r * 0.9, c = Math.round(q * 5); for (let k = 0; k < c; k++) { const a = (k / c) * Math.PI * 2 + i; p.add("plant", prism(0.24, 0.05, 0.4 + wobble(i * 31 + k) * 0.45, 5), { p: [Math.cos(a) * q, 0.6, Math.sin(a) * q], r: [0, a, 0] }); } }
    p.add("rock", tube(0.13, 0.08, 1.3, 7), { p: [0, 0.6, 0] }); for (let i = 0; i < 6; i++) p.add("plant", ball(0.5 + wobble(i) * 0.25, 9), { p: [(wobble(i + 2) - 0.5) * 1.1, 1.9 + wobble(i + 4) * 0.6, (wobble(i + 8) - 0.5) * 1.1] });
    p.add("lamp", ring(r * 0.55, 0.035, 36), { p: [0, r * 0.66, 0], r: [Math.PI / 2, 0, 0] }).add("dark", box(1.5, 1.1, 1, 0.1), { p: [0, 0, r + 0.15] }).add("hot", box(0.8, 0.05, 0.05), { p: [0, 0.95, r + 0.68] });
  });
  // Vertical growing towers and water.
  if (level === 3) for (let i = 0; i < 4; i++) p.group({ p: [5.4 + (i % 2) * 1.7, 0.3, 2.9 + Math.floor(i / 2) * 2] }, () => { p.add("metal", tube(0.14, 0.14, 3.6, 8)); for (let k = 0; k < 6; k++) p.add("hull", tube(0.55, 0.62, 0.14, 16), { p: [0, 0.35 + k * 0.55, 0] }).add("plant", tube(0.6, 0.42, 0.24, 9), { p: [0, 0.48 + k * 0.55, 0] }); p.add("lamp", ball(0.1, 8), { p: [0, 3.7, 0] }); });
  p.group({ p: [-6.6, 0.3, 4.6] }, () => p.add("hull", tube(1.15, 1.15, 2.4, 24)).add("glow", tube(1.17, 1.17, 0.07, 24, true), { p: [0, 1.7, 0] }).add("hull", tube(1.15, 0.5, 0.4, 24), { p: [0, 2.4, 0] })).add("metal", pipe([[-5.5, 0.7, 4.6], [-4.2, 0.7, 4.9], [-3.3, 0.7, 4.8]], 0.12)).add("metal", pipe([[-6.6, 0.7, 3.4], [-6, 0.7, 1.6], [-4.6, 0.7, 0.8]], 0.12));
  return { still: p, movers, height: 5.5, lights: [{ at: [-3.7, 3, -3.4], colour: "#ffe2b0", power: 16, reach: 9 }] };
}

/** A hall and some crates; then the container yard with its crane; then the pad for traders. */
export function warehouse(level: Level = 3): Model {
  const p = new Parts(37), movers: Mover[] = [];
  p.add("concrete", block(cut(17.4, 17.4, 2), 0.3, 0.985, 0.08));
  p.group({ p: [-4.2, 0.3, -3.8] }, () => {
    p.armoured(cut(7.6, 7.4, 0.4), 3, [0.94, 1], { rows: 2, size: 1.7, thick: 0.12, paint: 0.08 });
    for (let i = 0; i < 5; i++) p.add("dark", beam([-3.7, 3, i * 1.6 - 3.2], [0, 4.3, i * 1.6 - 3.2], 0.28)).add("dark", beam([3.7, 3, i * 1.6 - 3.2], [0, 4.3, i * 1.6 - 3.2], 0.28));
    p.add("hull", block([[-3.7, -3.6], [0, -3.6], [0, 3.6], [-3.7, 3.6]], 0.12, 1, 0), { r: [0, 0, 0.34], p: [0, 4.05, 0], s: 1 }).add("hull", block([[0, -3.6], [3.7, -3.6], [3.7, 3.6], [0, 3.6]], 0.12, 1, 0), { r: [0, 0, -0.34], p: [0, 4.05, 0] });
    for (const x of [-2, 1.6]) p.add("metal", box(2.4, 2.1, 0.12), { p: [x, 0, 3.72] }).add("hot", box(2.4, 0.07, 0.07), { p: [x, 2.22, 3.86] }).add("lamp", box(0.3, 0.1, 0.2), { p: [x, 2.6, 3.9] });
  });
  const boxes: Mat[] = ["paint", "hull", "dark", "metal"];
  for (let x = 0; x < (level === 1 ? 2 : 5); x++) for (let z = 0; z < (level === 1 ? 2 : 3); z++) for (let y = 0; y < 1 + Math.floor(wobble(x * 7 + z * 3) * 3); y++) p.add(boxes[Math.floor(wobble(x + z * 5 + y * 11) * 4)], box(1.05, 0.98, 2.3, 0.05), { p: [2.3 + x * 1.2, 0.3 + y, 2.2 + z * 2.5] });
  if (level > 1) for (const z of [1, 7.4]) p.add("metal", box(8.2, 0.08, 0.16), { p: [4.4, 0.3, z] });
  if (level > 1) movers.push(mover([4.4, 0.35, 4.2], (m) => { for (const s of [-1, 1]) { m.add("paint", beam([-0.8, 0, 3.2 * s], [-0.45, 4.8, 3 * s], 0.2)).add("paint", beam([0.8, 0, 3.2 * s], [0.45, 4.8, 3 * s], 0.2)).add("dark", box(2.1, 0.35, 0.4, 0.06), { p: [0, 0, 3.2 * s] }); } m.add("paint", box(0.5, 0.45, 7.6, 0.06), { p: [0, 4.7, 0] }).add("window", box(0.8, 0.7, 0.8, 0.08), { p: [0, 3.9, -1.9] }).add("metal", beam([0, 4.7, 0.8], [0, 3.2, 0.8], 0.05)).add("hull", box(1.05, 0.95, 2.2, 0.05), { p: [0, 2.3, 0.8] }).add("lamp", ball(0.1, 8), { p: [0, 5.25, 0] }); }, (o, t) => { o.position.x = 4.4 + Math.sin(t * 0.17) * 2.7; }));
  if (level === 3) p.group({ p: [4.7, 0.3, -4.6] }, () => pad(p, 3.1, 0.5));
  if (level === 3) movers.push(mover([4.7, 0.95, -4.6], ship, (o, t) => { const k = ((t + 23) % 52) / 52, up = k < 0.5 ? 0 : k < 0.62 ? (k - 0.5) / 0.12 : k < 0.86 ? 1 : 1 - (k - 0.86) / 0.14, s = up * up * (3 - 2 * up); o.position.y = 0.95 + s * 22; o.position.z = -4.6 - s * s * 34; o.rotation.y = 2.6 + s * 0.5; }, [0, 2.6, 0], 78));
  return { still: p, movers, height: 7, lights: [{ at: [4.7, 4, -4.6], colour: "#ffe0b0", power: 14, reach: 11 }] };
}

/** The laboratory; then the great dish and the annex; then the accelerator ring. */
export function research(level: Level = 3): Model {
  const p = new Parts(41), movers: Mover[] = [];
  p.add("concrete", block(cut(17, 17, 4), 0.3, 0.985, 0.08)).add("hull", block(ngon(20, 5.2), 0.7, 0.95, 0.15), { p: [-1.6, 0.3, 0.6] });
  p.group({ p: [-1.6, 1, 0.6] }, () => {
    p.armoured(ngon(10, 4), 1.6, 0.94, { rows: 1, size: 1.3, thick: 0.1, lit: 0.55, paint: 0.06 }).add("dark", block(ngon(10, 3.8), 0.25, 1, 0.08), { p: [0, 1.6, 0] });
    p.add("glass", plainDome(3.1), { p: [0, 1.85, 0] }).around(10, () => p.add("metal", beam([3.1, 1.85, 0], [1.6, 4.5, 0], 0.08)).add("metal", beam([1.6, 4.5, 0], [0, 4.95, 0], 0.08))).add("metal", ring(3.1, 0.09, 40), { p: [0, 1.9, 0], r: [Math.PI / 2, 0, 0] });
  });
  // The specimen: a crystal held in a turning frame inside the dome.
  movers.push(mover([-1.6, 4.1, 0.6], (m) => m.add("glow", prism(0.55, 0.02, 1.15, 6)).add("glow", prism(0.55, 0.02, 0.75, 6), { r: [Math.PI, 0, 0] }).add("metal", ring(1.15, 0.05, 36)).add("metal", ring(1.35, 0.05, 36), { r: [0, Math.PI / 2, 0] }), (o, t) => { o.rotation.y = t * 0.5; o.position.y = 4.1 + Math.sin(t) * 0.1; }));
  if (level === 3) p.add("dark", ring(6.7, 0.32, 60, Math.PI * 1.25), { p: [-1.6, 0.8, 0.6], r: [Math.PI / 2, 0, 2.3] }).add("glow", ring(6.7, 0.07, 60, Math.PI * 1.25), { p: [-1.6, 1.13, 0.6], r: [Math.PI / 2, 0, 2.3] });
  if (level > 1) p.group({ p: [5.7, 0.3, -5.2] }, () => p.add("hull", block(ngon(8, 1.7), 1.6, 0.75, 0.15)).add("metal", tube(0.5, 0.4, 0.8, 12), { p: [0, 1.6, 0] }));
  if (level > 1) movers.push(mover([5.7, 2.6, -5.2], (m) => { m.add("metal", box(0.3, 1, 1.6, 0.06), { p: [0, -0.2, 0] }); m.group({ p: [0, 0.8, 0], r: [0.75, 0, 0] }, () => dish(m, 2.3)); }, (o, t) => { o.rotation.y = Math.sin(t * 0.12) * 1.3; }));
  if (level > 1) p.group({ p: [5.9, 0.3, 5] }, () => { p.armoured(cut(3.4, 4.4, 0.5), 2.2, 0.88, { rows: 2, size: 1.1, thick: 0.09, lit: 0.6 }).greeble(2.4, 3.2, 2.2, 10, 0.4); }).add("metal", pipe([[4.2, 1.2, 4.6], [3.2, 1.5, 3.6], [2.2, 1.5, 2.8]], 0.3));
  return { still: p, movers, height: 7, lights: [{ at: [-1.6, 4, 0.6], colour: "#7fe3ff", power: 26, reach: 11 }] };
}
const plainDome = (r: number) => prism(r, r * 0.5, r * 0.86, 10);

export function armory(): Model {
  const p = new Parts(47), movers: Mover[] = [];
  p.add("concrete", block(cut(17, 17, 2.4), 0.3, 0.985, 0.08));
  // Three low vaults under heavy roofs, set into earth walls.
  for (const x of [-5.2, 0, 5.2]) p.group({ p: [x, 0.3, -3.6] }, () => { p.armoured(cut(4.3, 6.8, 0.5), 2.2, [0.78, 0.92], { rows: 2, size: 1.1, thick: 0.15, mat: "dark", core: "dark", paint: 0.08 }).add("hull", block(cut(3.5, 6.4, 0.5), 0.5, [0.7, 0.94], 0.12), { p: [0, 2.2, 0] }); p.add("metal", box(2.2, 1.5, 0.2, 0.05), { p: [0, 0, 3.42] }).add("hot", box(2.2, 0.07, 0.07), { p: [0, 1.6, 3.55] }).add("paint", box(0.16, 1.5, 0.05), { p: [-0.5, 0, 3.54], r: [0, 0, 0.3] }).add("paint", box(0.16, 1.5, 0.05), { p: [0.3, 0, 3.54], r: [0, 0, 0.3] }); });
  for (const x of [-2.6, 2.6]) p.add("rock", block(cut(1.1, 7.4), 1.8, [0.3, 0.9], 0.05), { p: [x, 0.3, -3.6] });
  // Missiles on racks, and a launcher that rises and turns.
  for (let i = 0; i < 2; i++) p.group({ p: [-5.4 + i * 3, 0.3, 4.4] }, () => { p.add("dark", box(2, 0.35, 4.2, 0.06)); for (let k = 0; k < 3; k++) for (let j = 0; j < 2 - (k === 1 ? 0 : 1); j++) p.add("hull", tube(0.24, 0.24, 2.9, 14), { p: [k * 0.6 - 0.6, 0.62 + j * 0.52, -1.6], r: [Math.PI / 2, 0, 0] }).add("paint", tube(0.24, 0.02, 0.7, 14), { p: [k * 0.6 - 0.6, 0.62 + j * 0.52, 1.3], r: [Math.PI / 2, 0, 0] }).add("paint", tube(0.255, 0.255, 0.16, 14, true), { p: [k * 0.6 - 0.6, 0.62 + j * 0.52, 0.7], r: [Math.PI / 2, 0, 0] }); });
  p.group({ p: [4.3, 0.3, 4.4] }, () => p.add("dark", block(ngon(12, 2.3), 0.5, 0.94, 0.1)).add("lamp", ring(2, 0.03, 40), { p: [0, 0.52, 0], r: [Math.PI / 2, 0, 0] }));
  movers.push(mover([4.3, 0.8, 4.4], (m) => { m.add("dark", tube(1.2, 1, 0.5, 18)).add("paint", box(0.35, 1.5, 1, 0.08), { p: [-0.95, 0.4, 0] }).add("paint", box(0.35, 1.5, 1, 0.08), { p: [0.95, 0.4, 0] }); m.group({ p: [0, 1.6, 0], r: [-0.62, 0, 0] }, () => { m.add("hull", box(1.5, 1.15, 3.2, 0.1), { p: [0, -0.55, 0.3] }); for (let x = 0; x < 3; x++) for (let y = 0; y < 2; y++) m.add("dark", tube(0.19, 0.19, 0.1, 14), { p: [x * 0.46 - 0.46, y * 0.5 - 0.23, 1.88], r: [Math.PI / 2, 0, 0] }).add("hot", tube(0.12, 0.02, 0.2, 12), { p: [x * 0.46 - 0.46, y * 0.5 - 0.23, 1.9], r: [Math.PI / 2, 0, 0] }); }); }, (o, t) => { o.rotation.y = Math.sin(t * 0.2) * 1.1; }));
  return { still: p, movers, height: 5, lights: [{ at: [0, 3, 1.5], colour: "#ff9b52", power: 16, reach: 11 }] };
}

export function academy(): Model {
  const p = new Parts(53), movers: Mover[] = [];
  p.add("concrete", block(cut(17, 17, 3), 0.3, 0.985, 0.08));
  // A hall on steps behind tall fins; drill ground in front.
  for (let i = 0; i < 3; i++) p.add("hull", block(cut(11.6 - i * 0.9, 8 - i * 0.9, 1), 0.34, 0.98, 0.05), { p: [0, 0.3 + i * 0.32, -3.4] });
  p.group({ p: [0, 1.25, -3.4] }, () => {
    p.armoured(cut(8.2, 4.8, 0.8), 2.8, 0.94, { rows: 2, size: 1.3, thick: 0.1, lit: 0.5 });
    for (let i = 0; i < 7; i++) p.add("hull", block([[-0.13, -0.3], [0.13, -0.3], [0.13, 0.55], [-0.13, 0.55]], 3.7, [1, 0.5], 0.05), { p: [-3.6 + i * 1.2, 0, 2.6] });
    p.add("hull", block(cut(9, 5.8, 1), 0.4, 0.94, 0.14), { p: [0, 2.8, 0.1] }).armoured(cut(4.6, 2.8, 0.6), 1.4, 0.82, { y: 3.2, rows: 1, size: 1, thick: 0.08, lit: 0.7 }).add("dark", block(cut(4, 2.5, 0.5), 0.2, 1, 0.05), { p: [0, 4.6, 0] });
    insignia(p, [0, 4, 1.5], 0.45, [-0.15, 0, 0]);
  });
  p.add("dark", block(cut(12.6, 6, 0.5), 0.08, 1, 0), { p: [0, 0.3, 4.6] });
  for (let i = 0; i < 5; i++) p.add("paint", box(12, 0.02, 0.07), { p: [0, 0.39, 2.4 + i * 1.1] });
  for (const x of [-6.9, 6.9]) for (const z of [2, 7]) p.add("metal", tube(0.09, 0.05, 4.2, 8), { p: [x, 0.3, z] }).add("lamp", box(0.5, 0.12, 0.25), { p: [x, 4.4, z] }).add("paint", box(0.04, 1.9, 0.75), { p: [x, 2.2, z + 0.45] });
  return { still: p, movers, height: 7, lights: [{ at: [0, 3.2, 1.6], colour: "#ffd9a0", power: 20, reach: 12 }] };
}

export function defence(): Model {
  const p = new Parts(59), movers: Mover[] = [];
  p.add("concrete", block(cut(17, 17, 4.4), 0.3, 0.985, 0.08));
  // The great gun of the settlement on an armoured drum.
  p.group({ p: [-0.6, 0.3, -1.2] }, () => { p.armoured(ngon(10, 4.4), 2.4, 0.8, { rows: 2, size: 1.5, thick: 0.17, paint: 0.07 }).add("dark", block(ngon(16, 3.3), 0.4, 0.95, 0.1), { p: [0, 2.4, 0] }).windows(ngon(10, 3.7), 1.95, 0.22, 0.12); p.around(5, () => p.add("dark", beam([5.2, 0, 0], [3.5, 2.1, 0], 0.55, 0.5)), 0.3); });
  movers.push(mover([-0.6, 3.1, -1.2], (m) => {
    m.add("dark", tube(2.5, 2.4, 0.4, 28)); m.armoured(cut(3.4, 4.2, 0.9), 1.7, 0.76, { y: 0.4, rows: 1, size: 1.1, thick: 0.13, paint: 0.14 }).add("window", box(1, 0.16, 0.08), { p: [0.9, 1.35, 1.95] }).greeble(1.8, 2.2, 2.1, 7, 0.4);
    m.group({ p: [0, 1.3, 1.6], r: [-0.14, 0, 0] }, () => { for (const s of [-1, 1]) m.add("metal", box(0.24, 0.62, 7.4, 0.06), { p: [0.34 * s, -0.31, 3.7] }).add("glow", box(0.05, 0.1, 6.6), { p: [0.2 * s, -0.05, 3.9] }); for (let i = 0; i < 6; i++) m.add("dark", box(1.2, 1, 0.3, 0.08), { p: [0, -0.5, 1 + i * 1.12] }); m.add("dark", box(1.5, 1.3, 1.6, 0.14), { p: [0, -0.65, 0.2] }); });
  }, (o, t) => { o.rotation.y = 0.5 + Math.sin(t * 0.11) * 0.8; }, [0, 0.5, 0]));
  // Two quick guns and two shield emitters.
  for (const [i, [x, z]] of ([[6, 5.4], [-6.2, 5]] as P2[]).entries()) { p.group({ p: [x, 0.3, z] }, () => p.armoured(ngon(6, 1.5), 1.3, 0.8, { rows: 1, size: 1.2, thick: 0.1 })); movers.push(mover([x, 1.6, z], (m) => { m.add("dark", tube(0.7, 0.6, 0.35, 14)).add("paint", box(1, 0.7, 1.1, 0.12), { p: [0, 0.35, 0] }); for (const [a, b] of [[-0.2, 0.55], [0.2, 0.55], [-0.2, 0.85], [0.2, 0.85]]) m.add("metal", tube(0.06, 0.05, 1.7, 8), { p: [a, b, 0.4], r: [Math.PI / 2 - 0.45, 0, 0] }); }, (o, t) => { o.rotation.y = Math.sin(t * 0.5 + i * 3) * 1.4; }, undefined, 70 + i)); }
  for (const [x, z] of [[6.2, -5.6], [-6.4, -5.6]]) p.group({ p: [x, 0.3, z] }, () => { p.add("dark", prism(1.2, 0.8, 1, 8)).add("metal", tube(0.3, 0.2, 2.6, 12), { p: [0, 1, 0] }); for (const h of [1.7, 2.4, 3.1]) p.add("glow", ring(0.75 - h * 0.1, 0.05, 26), { p: [0, h, 0], r: [Math.PI / 2, 0, 0] }).add("dark", ring(0.88 - h * 0.1, 0.07, 26), { p: [0, h, 0], r: [Math.PI / 2, 0, 0] }); p.add("glow", ball(0.3, 14), { p: [0, 3.9, 0] }); });
  return { still: p, movers, height: 7, lights: [{ at: [6.2, 4, -5.6], colour: "#69dcff", power: 10, reach: 8 }] };
}

export const MODELS: Record<Exclude<Kind, "headquarters">, (level?: Level) => Model> = { power_plant: powerPlant, mine, farm, warehouse, research_facility: research, armory, academy, defence };
