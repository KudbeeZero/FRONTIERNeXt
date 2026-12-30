/**
 * How a settlement of the game is laid out with the Living Architecture buildings. A plot is a round plate: the headquarters in
 * the middle, the other five buildings around it, the gate to the south. Plots stand 0.022 planet radii apart at the closest, so
 * the plate has to stay inside PLATE to never touch a neighbour's. Only what the server says is built is ever drawn.
 */
import * as THREE from "three";
import type { BuildingType, MapBase } from "@shared/territory";
import { GLOBE_RADIUS } from "@/lib/globe/globeConstants";
import { latLngToVec3 } from "@/lib/globe/globeUtils";
import { headquarters, mine, MODELS, type Level, type Model } from "./buildings";
import { beam, block, box, cut, fromAfar, lathe, ngon, Parts, pipe, prism, ring, type Mat, type P2 } from "./kit";

/** One building unit (about three metres) on the planet. Half a plot is 30 of them, 0.013 radii, as in GlobeBases. */
export const PER_UNIT = (GLOBE_RADIUS * 0.013) / 30;
export const PLATE = 25;
/** The buildings are drawn for a subplot 20 wide and stand a little smaller here. */
export const FIT = 0.69;
const OUT = 17.2;
/** Degrees from south, clockwise seen from above; and how far each building turns towards the gate. */
const SEATS: Record<Exclude<BuildingType, "headquarters">, [number, number]> = { mine: [36, 0.2], farm: [108, 0.35], research_facility: [180, 0], warehouse: [252, -0.35], power_plant: [324, -0.2] };
export interface Seat { x: number; z: number; turn: number }
export const SEAT = Object.fromEntries([["headquarters", { x: 0, z: 0, turn: 0 }], ...Object.entries(SEATS).map(([type, [deg, turn]]) => { const a = (deg * Math.PI) / 180; return [type, { x: Math.sin(a) * OUT, z: Math.cos(a) * OUT, turn }]; })]) as Record<BuildingType, Seat>;
/** The same places in plot units (the plot is -1..1), for the lights and motes drawn by the older layers. */
export const LIVING_SPOTS = Object.fromEntries(Object.entries(SEAT).map(([t, s]) => [t, [s.x / 30, s.z / 30]])) as Record<BuildingType, [number, number]>;

const POLE = new THREE.Vector3(0, 1, 0);
/** Up is away from the planet and +z is south, so every gate faces the camera, which looks north. */
export function standing(lat: number, lng: number): { position: THREE.Vector3; quaternion: THREE.Quaternion } {
  const up = latLngToVec3(lat, lng, 1), east = POLE.clone().cross(up).normalize(), south = east.clone().cross(up);
  return { position: up.clone().multiplyScalar(GLOBE_RADIUS), quaternion: new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(east, up, south)) };
}

export const asLevel = (n: number | undefined): Level | 0 => Math.max(0, Math.min(3, Math.floor(n ?? 0))) as Level | 0;
export const modelOf = (type: BuildingType, level: Level): Model => (type === "headquarters" ? headquarters(level) : type === "mine" ? mine(level, true) : MODELS[type](level));

export interface Drawn { type: BuildingType; level: Level }
export interface Plan { built: Drawn[]; /** What is going up. `from` is the finished level under the scaffold, 0 for a new building. */ rising: { type: BuildingType; from: Level | 0; to: Level; startedAt: number; completesAt: number } | null }
/** What to draw for one settlement: exactly the finished levels the server reports. A level in progress is never drawn as finished. */
export function planOf(base: Pick<MapBase, "buildings" | "constructing" | "construction">): Plan {
  const built: Drawn[] = [];
  for (const type of Object.keys(SEAT) as BuildingType[]) { const level = asLevel(base.buildings[type]); if (level) built.push({ type, level }); }
  const type = base.constructing, from = type ? asLevel(base.buildings[type]) : 0;
  return { built, rising: type ? { type, from, to: asLevel(base.construction?.level ?? from + 1) || 1, startedAt: base.construction?.startedAt ?? 0, completesAt: base.construction?.completesAt ?? 0 } : null };
}
/** How far a new building has risen. It stops short of the top until the server says that it is finished. */
export const RISE_LIMIT = 0.86;
export function riseAt(r: { startedAt: number; completesAt: number }, now: number): number {
  const span = r.completesAt - r.startedAt;
  return span > 0 ? RISE_LIMIT * Math.min(1, Math.max(0.04, (now - r.startedAt) / span)) : 0.4;
}

// ── Factions ──────────────────────────────────────────────────────────────

export type StyleId = "FRONTIER" | "NEXUS-7" | "KRONOS" | "VANGUARD" | "SPECTRE";
export interface Style { hull: string; paint: string; glow: string; words: string }
/** Paint and light follow each faction's own colour in the game (lib/factions.ts), greyed so that it reads as painted armour. */
export const STYLES: Record<StyleId, Style> = {
  FRONTIER: { hull: "#b9c0c6", paint: "#c8651b", glow: "#39d5ff", words: "Bare armour and the owner's own colour." },
  "NEXUS-7": { hull: "#a9b9c6", paint: "#2f86b8", glow: "#4fc3f7", words: "Measured and exact: antenna rings above the command block." },
  KRONOS: { hull: "#948c9c", paint: "#6f5aa8", glow: "#a78bfa", words: "Built to outlast you: buttresses and heavy shoulder blocks." },
  VANGUARD: { hull: "#c2bcc0", paint: "#b04a7c", glow: "#f472b6", words: "Always about to march: raked prows and standards." },
  SPECTRE: { hull: "#5b6764", paint: "#23795a", glow: "#34d399", words: "Dark plate and thin blades that say little." },
};
export const styleOf = (faction: string | null | undefined): StyleId => (faction && faction in STYLES ? (faction as StyleId) : "FRONTIER");

/** What a faction adds around its headquarters. It keeps outside the building at every level. */
export function crest(style: StyleId, level: Level): Parts {
  const p = new Parts(90), h = 3 + level * 2.6;
  if (style === "NEXUS-7") for (const s of [-1, 1]) p.group({ p: [8.6 * s, 0.4, 5.4] }, () => { p.add("dark", prism(0.8, 0.5, 0.8, 8)).add("metal", prism(0.16, 0.07, h, 6)); for (let i = 0; i < 1 + level; i++) p.add("glow", ring(1.05 - i * 0.2, 0.05, 32), { p: [0, h * (0.52 + i * 0.13), 0], r: [Math.PI / 2, 0, 0] }).add("hull", ring(1.2 - i * 0.2, 0.07, 32), { p: [0, h * (0.52 + i * 0.13), 0], r: [Math.PI / 2, 0, 0] }); });
  if (style === "KRONOS") for (const [x, z, r] of [[9, 4.6, 0.5], [-9, 4.6, -0.5], [9, -3, 1.6], [-9, -3, -1.6]]) p.group({ p: [x, 0, z], r: [0, r, 0] }, () => p.armoured(cut(1.9, 2.6, 0.3), h * 0.62, [0.7, 0.6], { y: 0.2, rows: 1 + level, size: 1, thick: 0.16, paint: 0.12 }).add("dark", block(cut(1.7, 2, 0.25), 0.35, 1, 0.08), { p: [0, h * 0.62 + 0.2, 0] }).add("glow", box(0.9, 0.1, 0.06), { p: [0, h * 0.4, 1.12], r: [-0.12, 0, 0] }));
  if (style === "VANGUARD") for (const s of [-1, 1]) p.group({ p: [8.2 * s, 0.3, 6.6] }, () => { p.add("hull", block([[-0.7, -2.4], [0.7, -2.4], [0, 2.2]] as P2[], 1.7, [0.5, 0.8], 0.06), { r: [0, s * 0.25, 0] }).add("metal", prism(0.11, 0.06, h, 6), { p: [0, 1, -0.9] }).add("metal", beam([0, h + 0.8, -0.9], [1.5 * s, h + 0.8, -0.9], 0.07)); p.add("paint", block([[0, -0.03], [1.4 * s, -0.03], [1.4 * s, 0.03], [0, 0.03]].sort((a, b) => a[1] - b[1] || a[0] - b[0]) as P2[], 0.02, 1, 0), { p: [0, h - 1.7, -0.9] }).add("paint", box(1.35, 2.4, 0.05), { p: [0.75 * s, h - 1.65, -0.9] }).add("glow", prism(0.12, 0.02, 0.4, 5), { p: [0, h + 1, -0.9] }); });
  if (style === "SPECTRE") for (const [x, z, k] of [[8.4, 5.2, 1], [-8.4, 5.2, 1], [9.4, 3, 0.66], [-9.4, 3, 0.66]]) p.group({ p: [x, 0.2, z], r: [0, 0, x > 0 ? 0.1 : -0.1] }, () => p.add("dark", block(cut(0.55, 1.5, 0.2), h * 1.15 * k, [0.25, 0.12], 0.02)).add("glow", beam([0, 0.6, 0.72], [0, h * 1.05 * k, 0.14], 0.05)));
  return p;
}

// ── The plate everything stands on ────────────────────────────────────────

/** Roads, foundations, lamps and the low wall. Plots for buildings that do not exist yet are levelled ground with corner posts. */
export function plate(): Parts {
  const p = new Parts(71), rim = ngon(24, PLATE);
  // Sunk well below the surface: the planet is drawn from flat triangles that dip under the true sphere.
  p.add("rock", block(ngon(24, PLATE - 0.02), 3.05, 1, 0.02), { p: [0, -2.95, 0] }).add("concrete", block(ngon(24, PLATE - 0.3), 0.1, 1, 0.02), { p: [0, 0.08, 0] });
  p.add("dark", lathe([[9.05, 0.17], [10.05, 0.17], [10.05, 0.24], [9.05, 0.24], [9.05, 0.17]], 72));
  for (const s of [-1, 1]) p.add("lamp", ring(9.55 + s * 0.42, 0.02, 90), { p: [0, 0.25, 0], r: [Math.PI / 2, 0, 0] });
  for (const [deg] of [[0], ...Object.values(SEATS)]) p.group({ r: [0, (deg * Math.PI) / 180, 0] }, () => {
    const long = deg === 0 ? PLATE - 10 : 3;
    p.add("dark", box(deg === 0 ? 2.2 : 1.2, 0.08, long), { p: [0, 0.17, 9.6 + long / 2] });
    if (deg === 0) for (const s of [-1, 1]) for (let z = 11; z < PLATE - 1; z += 2.4) p.add("lamp", box(0.09, 0.06, 0.7), { p: [0.95 * s, 0.24, z] });
  });
  for (const seat of Object.values(SEATS)) { const a = (seat[0] * Math.PI) / 180; p.group({ p: [Math.sin(a) * OUT, 0.1, Math.cos(a) * OUT], r: [0, seat[1], 0] }, () => { p.add("concrete", block(ngon(8, 6.6), 0.12, 0.99, 0.02)); for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) p.add("metal", prism(0.07, 0.05, 0.8, 5), { p: [x * 4.4, 0.1, z * 4.4] }).add("lamp", box(0.13, 0.08, 0.13), { p: [x * 4.4, 0.9, z * 4.4] }); }); }
  // The wall, open at the gate, with a post at every corner.
  for (let i = 0; i < 24; i++) {
    const a = rim[i], b = rim[(i + 1) % 24], mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2, k = (PLATE - 0.55) / PLATE;
    p.group({ p: [a[0] * k, 0, a[1] * k] }, () => p.add("dark", prism(0.34, 0.24, 1.25, 6)).add("lamp", prism(0.12, 0.07, 0.22, 6), { p: [0, 1.25, 0] }));
    if (mz > PLATE * 0.95) continue;
    p.group({ p: [mx * k * 0.992, 0.05, mz * k * 0.992], r: [0, Math.atan2(mx, mz), 0] }, () => {
      // Poured footing, ribs against the pressure of the slope, an armoured cap: a wall that holds the ground back, not a fence.
      p.add("concrete", block(cut(5.9, 1, 0.14), 0.86, [1, 0.62], 0.05)).add("hull", block(cut(5.5, 0.5, 0.1), 0.26, [1, 0.7], 0.04), { p: [0, 0.86, 0] }).add("glow", box(4.6, 0.04, 0.04), { p: [0, 1.0, -0.24] });
      for (const x of [-1.9, 0, 1.9]) p.add("dark", block(cut(0.34, 0.5, 0.06), 0.8, [1, 0.35], 0.03), { p: [x, 0, -0.42] });
    });
  }
  // The owner's banners on every fourth post, facing the yard and the road.
  for (let i = 2; i < 24; i += 4) { const a = rim[i], k = (PLATE - 1) / PLATE; p.group({ p: [a[0] * k, 0, a[1] * k], r: [0, Math.atan2(a[0], a[1]), 0] }, () => {
    p.add("concrete", prism(0.62, 0.5, 0.5, 8)).add("metal", prism(0.07, 0.05, 5.4, 6), { p: [0, 0.4, 0] }).add("metal", box(1.5, 0.07, 0.07), { p: [0, 5.5, 0] }).add("paint", box(1.3, 2.7, 0.05), { p: [0, 2.75, 0] }).add("hull", box(0.62, 0.62, 0.07), { p: [0, 4.2, 0], r: [0, 0, Math.PI / 4] }).add("dark", box(1.3, 0.16, 0.07), { p: [0, 2.9, 0] }).add("lamp", box(0.12, 0.12, 0.12), { p: [0, 5.85, 0] });
  }); }
  // Worn lanes and stencilled bays between the foundations.
  for (const deg of [72, 144, 216, 288]) p.group({ r: [0, (deg * Math.PI) / 180, 0] }, () => { p.add("dark", box(0.9, 0.05, 11.5), { p: [0, 0.17, 16.2] }); for (const s of [-1, 1]) p.add("hull", box(0.06, 0.03, 11), { p: [0.62 * s, 0.18, 16.2] }); });
  for (const s of [-1, 1]) p.group({ p: [2.5 * s, 0, PLATE - 1.6] }, () => p.armoured(cut(1.3, 1.5, 0.3), 2.5, 0.8, { rows: 2, size: 0.8, thick: 0.09, paint: 0.3 }).add("lamp", box(0.5, 0.12, 0.1), { p: [0, 1.9, 0.72] }));
  // Power and water run under the ring road; where they surface there is a pipe.
  for (const [a, b] of [[0.63, 1.88], [1.88, 3.14], [3.14, 4.4], [4.4, 5.65]]) p.add("metal", pipe([[a + 0.16, 0.3], [(a + b) / 2, 0.42], [b - 0.16, 0.3]].map(([t, y]) => [Math.sin(t) * 11.1, y, Math.cos(t) * 11.1]), 0.11));
  return p;
}
/** Where a shuttle can come down: between the mine and the farm, clear of every building. */
export const PAD = { x: Math.sin((72 * Math.PI) / 180) * 20.4, z: Math.cos((72 * Math.PI) / 180) * 20.4 };
/** What stands about in the yard. It grows with the headquarters, holds nothing and means nothing for the game. */
export function yard(level: Level): Parts {
  const p = new Parts(72), at = (deg: number, r: number, f: () => void, turn = 0) => { const a = (deg * Math.PI) / 180; p.group({ p: [Math.sin(a) * r, 0.18, Math.cos(a) * r], r: [0, a + turn, 0] }, f); };
  p.group({ p: [PAD.x, 0.18, PAD.z] }, () => { p.add("concrete", prism(3.1, 2.95, 0.24, 16)).add("dark", prism(2.7, 2.7, 0.03, 16), { p: [0, 0.24, 0] }).add("hull", ring(2.1, 0.05, 40), { p: [0, 0.29, 0], r: [Math.PI / 2, 0, 0] }); for (const x of [-0.5, 0.5]) p.add("hull", box(0.18, 0.03, 1.5), { p: [x, 0.28, 0] }); p.add("hull", box(1, 0.03, 0.18), { p: [0, 0.28, 0] }); for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; p.add("lamp", box(0.14, 0.1, 0.14), { p: [Math.sin(a) * 2.85, 0.24, Math.cos(a) * 2.85] }); } });
  const crate = (x: number, y: number, z: number, mat: Mat) => p.add(mat, box(1.05, 0.62, 0.7, 0.04), { p: [x, y, z] }).add("dark", box(1.08, 0.06, 0.73), { p: [x, y + 0.28, z] });
  at(288, 21.4, () => { crate(-0.8, 0, 0, "paint"); crate(0.5, 0, 0.2, "hull"); crate(-0.2, 0.62, 0.1, "dark"); if (level > 1) { crate(-0.7, 0, 1.1, "hull"); crate(0.6, 0, 1.1, "paint"); } });
  if (level > 1) at(144, 21.6, () => { for (const x of [-0.9, 0.35]) p.add("metal", lathe([[0, 0], [0.34, 0.08], [0.5, 0.36], [0.5, 2.3], [0.34, 2.6], [0, 2.7]], 14).rotateX(Math.PI / 2), { p: [x, 0.72, -1.35] }).add("concrete", box(0.8, 0.3, 0.3), { p: [x, 0, -0.6] }).add("concrete", box(0.8, 0.3, 0.3), { p: [x, 0, 0.6] }).add("paint", ring(0.51, 0.04, 20), { p: [x, 0.72, 0.2] }); });
  if (level > 2) at(216, 21.6, () => { p.truss(0.42, 0.2, 6.4, 7, 0.06, "metal").add("glow", ring(0.5, 0.05, 20), { p: [0, 5.2, 0], r: [Math.PI / 2, 0, 0] }).add("lamp", box(0.16, 0.16, 0.16), { p: [0, 6.5, 0] }); p.add("dark", box(1.4, 0.8, 0.8, 0.05), { p: [1.6, 0, 0] }); });
  for (const deg of [18, 54, 90, 126, 162, 198, 234, 270, 306, 342]) at(deg, 12.4, () => p.add("dark", prism(0.09, 0.06, 1.7, 6)).add("dark", box(0.1, 0.07, 0.6), { p: [0, 1.7, -0.25] }).add("lamp", box(0.14, 0.05, 0.34), { p: [0, 1.66, -0.38] }));
  return p;
}
/** Beams, a crane and lamps round something that is going up. Drawn at the size of the building it surrounds. */
export function scaffold(height: number): Parts {
  const p = new Parts(95), h = height + 1.2;
  for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) p.group({ p: [x * 7.4, 0.2, z * 7.4] }, () => p.truss(0.42, 0.36, h, Math.max(3, Math.round(h / 1.5)), 0.07, "paint").add("lamp", box(0.2, 0.2, 0.2), { p: [0, h + 0.1, 0] }));
  for (let y = 2.4; y < h; y += 2.6) for (const s of [-1, 1]) p.add("metal", beam([-7.4, y, 7.4 * s], [7.4, y, 7.4 * s], 0.1)).add("metal", beam([7.4 * s, y, -7.4], [7.4 * s, y, 7.4], 0.1)).add("dark", box(14.6, 0.07, 0.8), { p: [0, y, 7.4 * s] });
  return p;
}
export function crane(height: number): Parts {
  const p = new Parts(96), h = height + 3.4;
  p.truss(0.5, 0.4, h, Math.max(4, Math.round(h / 1.5)), 0.09, "paint").add("dark", box(1.1, 0.8, 1.1, 0.08), { p: [0, h, 0] }).add("window", box(0.8, 0.45, 0.1), { p: [0, h + 0.2, 0.55] });
  p.add("paint", beam([-2.6, h + 0.9, 0], [8.4, h + 0.9, 0], 0.26, 0.32)).add("metal", beam([0, h + 2.4, 0], [8, h + 1, 0], 0.05)).add("metal", beam([0, h + 2.4, 0], [-2.5, h + 1, 0], 0.05)).add("metal", beam([0, h, 0], [0, h + 2.4, 0], 0.16)).add("concrete", box(1, 0.9, 0.9, 0.06), { p: [-2.4, h - 0.1, 0] });
  p.add("metal", beam([6.6, h + 0.8, 0], [6.6, h * 0.55, 0], 0.04)).add("hull", box(1.6, 0.5, 1, 0.05), { p: [6.6, h * 0.55 - 0.5, 0] });
  return p;
}

// ── From far away ─────────────────────────────────────────────────────────

/** How strongly each surface takes the faction's colour when seen from far away. */
const OWN: Partial<Record<Mat, number>> = { paint: 1, glow: 0.8, hull: 0.22 };
const PLAIN: Record<Mat, string> = { hull: "#b4bac0", dark: "#4b545e", metal: "#98a1a9", paint: "#f2efe8", concrete: "#6c6b68", rock: "#8a7260", glass: "#9fd6e6", window: "#ffdf9e", glow: "#d8f6ff", hot: "#ff9a44", plant: "#6fae48", lamp: "#ffe1b0" };
/** One plain piece per building and level, in plot units and already in its place on the plot. */
export function farBuilding(type: BuildingType, level: Level): THREE.BufferGeometry {
  return fromAfar(() => {
    const m = modelOf(type, level), p = m.still, s = SEAT[type];
    for (const x of m.movers) for (const [mat, list] of x.parts.lists) for (const g of list) { g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...x.at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...(x.turn ?? [0, 0, 0]))), new THREE.Vector3(1, 1, 1))); const into = p.lists.get(mat); if (into) into.push(g); else p.lists.set(mat, [g]); }
    return p.bakeFar(PLAIN, FIT / 30, OWN).rotateY(s.turn).translate(s.x / 30, 0, s.z / 30);
  });
}
export const farPlate = (): THREE.BufferGeometry => fromAfar(() => new Parts(1).add("rock", block(ngon(16, PLATE - 0.02), 3, 1, 0), { p: [0, -2.9, 0] }).add("concrete", block(ngon(16, PLATE - 0.5), 0.1, 1, 0), { p: [0, 0.12, 0] }).add("dark", ring(9.55, 0.4, 40), { p: [0, 0.1, 0], r: [Math.PI / 2, 0, 0], s: [1, 1, 0.3] }).bakeFar(PLAIN, 1 / 30));
