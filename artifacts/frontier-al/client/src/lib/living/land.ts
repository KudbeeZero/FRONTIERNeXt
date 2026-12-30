/**
 * The country a settlement stands in, seen from the ground: relief, a road from the gate, stones and plants. It is scenery worked
 * out from the plot's real terrain and its number, so it is the same at every visit; it says nothing about the game. No hill, stone
 * or tree ever stands on another settlement's plate. Units are building units, +y away from the planet, +z south, as in settlement.ts.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { BiomeType } from "@shared/schema";
import { GLOBE_RADIUS } from "@/lib/globe/globeConstants";
import { GROUND } from "@/lib/globe/groundTint";
import { random } from "./kit";
import { PER_UNIT, PLATE } from "./settlement";

export const REACH = 430;
export const BEND = GLOBE_RADIUS / PER_UNIT;
export interface Spot { x: number; z: number }
interface Country { /** Height of the ranges on the horizon, and of the rolling ground. */ peaks: number; roll: number; rock: string; cap: string | null; trees: number; stones: number; grass: number; leaf: [string, string]; plant: "fir" | "round" | "reed" | "succulent" | "shard" | "column" }
export const COUNTRY: Record<BiomeType, Country> = {
  plains: { peaks: 30, roll: 5, rock: "#7d7258", cap: null, trees: 210, stones: 130, grass: 1500, leaf: ["#5f7a34", "#8c9a44"], plant: "round" },
  forest: { peaks: 44, roll: 9, rock: "#645b4c", cap: null, trees: 620, stones: 150, grass: 1100, leaf: ["#2c5230", "#4c7a3c"], plant: "fir" },
  swamp: { peaks: 14, roll: 2.6, rock: "#4e4a3b", cap: null, trees: 240, stones: 90, grass: 1700, leaf: ["#4f5f34", "#77824c"], plant: "reed" },
  desert: { peaks: 40, roll: 7, rock: "#a1663c", cap: null, trees: 90, stones: 240, grass: 220, leaf: ["#7d8a52", "#a99a62"], plant: "succulent" },
  mountain: { peaks: 92, roll: 13, rock: "#66625e", cap: "#e6ebee", trees: 300, stones: 330, grass: 420, leaf: ["#33493a", "#55664a"], plant: "fir" },
  tundra: { peaks: 60, roll: 7, rock: "#6f7b83", cap: "#f1f6f8", trees: 120, stones: 210, grass: 260, leaf: ["#7fa3b4", "#c7dde6"], plant: "shard" },
  volcanic: { peaks: 76, roll: 9, rock: "#2c2523", cap: null, trees: 150, stones: 320, grass: 0, leaf: ["#2b2524", "#4a3b36"], plant: "column" },
  water: { peaks: 0, roll: 0, rock: "#557", cap: null, trees: 0, stones: 0, grass: 0, leaf: ["#557", "#557"], plant: "reed" },
};
const step = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Smooth repeatable noise, 0 to 1. */
export function noise(seed: number) {
  const cell = (x: number, y: number) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed + 1, 2147483647); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  const at = (x: number, y: number) => { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, s = u * u * (3 - 2 * u), t = v * v * (3 - 2 * v), a = cell(i, j), b = cell(i + 1, j), c = cell(i, j + 1), d = cell(i + 1, j + 1); return a + (b - a) * s + (c - a) * t + (a - b - c + d) * s * t; };
  return { at, layers: (x: number, y: number, n: number) => { let sum = 0, k = 0.5, all = 0; for (let i = 0; i < n; i++) { sum += at(x + i * 17.3, y - i * 9.1) * k; all += k; x *= 2.03; y *= 2.03; k *= 0.5; } return sum / all; } };
}

export interface Land { biome: BiomeType; height(x: number, z: number): number; /** Where the road runs; it ends at `roadEnd`. */ roadX(z: number): number; roadEnd: number; roadGap(x: number, z: number): number; free(x: number, z: number): number }
/** `others`: the middles of every other settlement near by, in this settlement's units. */
export function landOf(biome: BiomeType, seed: number, others: readonly Spot[], apron = 0): Land {
  const c = COUNTRY[biome], n = noise(seed), side = seed % 2 ? 1 : -1, all = [{ x: 0, z: 0 }, ...others];
  const roadX = (z: number) => side * 26 * Math.pow(Math.max(0, z - PLATE) / 100, 2);
  let roadEnd = 190;
  for (let z = PLATE; z < 190; z += 2) if (others.some((o) => Math.hypot(o.x - roadX(z), o.z - z) < PLATE + 4)) { roadEnd = z - 2; break; }
  const roadGap = (x: number, z: number) => (z < PLATE - 1 || z > roadEnd + 12 ? 99 : Math.abs(x - roadX(z)));
  const free = (x: number, z: number) => { let d = 1e9; for (const o of all) d = Math.min(d, Math.hypot(x - o.x, z - o.z) - (o === all[0] ? apron : 0)); return d - PLATE; };
  const height = (x: number, z: number) => {
    const gap = free(x, z); if (gap <= 1) return 0;
    const r = Math.hypot(x, z), north = 0.5 - 0.5 * (z / (r || 1));
    // The base is dug into the slope behind it, so the ground rises steeply just outside the northern wall.
    const bank = step(1, 5.5, gap) * north * north * (0.5 + n.at(x * 0.07, z * 0.07)) * Math.min(3.4, c.roll * 0.5);
    const roll = step(3, 48, gap) * n.layers(x * 0.017, z * 0.017, 4) * c.roll;
    const ridge = 1 - Math.abs(2 * n.layers(x * 0.0085 + 40, z * 0.0085, 5) - 1);
    const range = step(62, 215, gap) * (1 - step(300, REACH - 16, r)) * ridge * ridge * c.peaks * (0.42 + 0.72 * north);
    return (bank + roll + range * (0.82 + 0.36 * n.at(x * 0.09, z * 0.09))) * step(1.8, 15, roadGap(x, z)) * (1 - step(REACH - 60, REACH - 14, r));
  };
  return { biome, height, roadX, roadEnd, roadGap, free };
}
/** How far the planet has curved away. */
export const bend = (r: number) => Math.sqrt(BEND * BEND - r * r) - BEND;

export function groundMesh(land: Land, seed: number, fine: boolean): THREE.BufferGeometry {
  const rings = fine ? 118 : 72, sides = fine ? 200 : 128, c = COUNTRY[land.biome], n = noise(seed + 5), base = new THREE.Color(GROUND[land.biome].colour).offsetHSL(0, -0.1, 0), rock = new THREE.Color(c.rock), cap = c.cap ? new THREE.Color(c.cap) : null, dust = base.clone().lerp(new THREE.Color("#6d5a46"), 0.72).multiplyScalar(0.8), dry = base.clone().lerp(rock, 0.45).lerp(new THREE.Color("#857a5e"), c.cap ? 0.08 : 0.3), k = new THREE.Color(), pos: number[] = [], col: number[] = [], uv: number[] = [], index: number[] = [];
  for (let i = 0; i <= rings; i++) for (let j = 0; j <= sides; j++) {
    const r = 14 * Math.pow(REACH / 14, i / rings), a = (j / sides) * Math.PI * 2, x = Math.sin(a) * r, z = Math.cos(a) * r, y = land.height(x, z), e = Math.max(0.8, r * 0.02);
    const slope = Math.hypot(land.height(x + e, z) - y, land.height(x, z + e) - y) / e, tone = 0.72 + 0.5 * n.layers(x * 0.05, z * 0.05, 3), patch = n.at(x * 0.021 + 9, z * 0.021);
    k.copy(base).lerp(rock, Math.min(1, step(0.34, 0.8, slope) + step(0.6, 0.85, patch) * 0.45));
    // Dry and worn patches, so that no hillside is one flat colour.
    k.lerp(dry, step(0.42, 0.7, n.layers(x * 0.013 + 70, z * 0.013, 3)) * 0.7);
    if (cap) k.lerp(cap, step(c.peaks * 0.34, c.peaks * 0.55, y + n.at(x * 0.06, z * 0.06) * 12) * (1 - step(1.1, 1.9, slope)));
    k.lerp(dust, Math.max(1 - step(1.6, 4.4, land.roadGap(x, z)) , (1 - step(0.4, 9, land.free(x, z) + (n.at(x * 0.19, z * 0.19) - 0.5) * 7)) * 0.8));
    pos.push(x, bend(r) + y + 0.03, z); uv.push(x / 11, z / 11); col.push(k.r * tone, k.g * tone, k.b * tone, 1 - step(REACH - 90, REACH - 6, r));
    if (i < rings && j < sides) { const p = i * (sides + 1) + j; index.push(p, p + sides + 1, p + 1, p + 1, p + sides + 1, p + sides + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("color", new THREE.Float32BufferAttribute(col, 4)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(index); g.computeVertexNormals();
  return g;
}
/** The road from the gate into the country, laid on the ground. */
export function roadMesh(land: Land): THREE.BufferGeometry {
  const pos: number[] = [], col: number[] = [], uv: number[] = [], index: number[] = []; let row = 0;
  for (let z = PLATE - 0.4; z <= land.roadEnd; z += 1.5, row++) {
    const x = land.roadX(z), t = Math.min(1, Math.max(0, (land.roadEnd - z) / 26));
    for (const [s, dark] of [[-1.35, 0.62], [-1.05, 1], [0, 0.92], [1.05, 1], [1.35, 0.62]] as const) { const r = Math.hypot(x + s, z); pos.push(x + s, bend(r) + land.height(x + s, z) + (Math.abs(s) > 1.2 ? 0.05 : 0.13), z); col.push(0.21 * dark, 0.2 * dark, 0.19 * dark, t); uv.push((x + s) / 6, z / 6); }
    if (row) for (let i = 0; i < 4; i++) { const p = (row - 1) * 5 + i; index.push(p, p + 5, p + 1, p + 1, p + 5, p + 6); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("color", new THREE.Float32BufferAttribute(col, 4)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(index); g.computeVertexNormals();
  return g;
}

// ── Stones and plants ─────────────────────────────────────────────────────

const tinted = (g: THREE.BufferGeometry, colour: string, dark = 0.55) => {
  const f = g.index ? g.toNonIndexed() : g; f.computeVertexNormals(); f.computeBoundingBox();
  const b = f.boundingBox!, p = f.attributes.position, c = new Float32Array(p.count * 3), k = new THREE.Color(colour);
  for (let i = 0; i < p.count; i++) { const t = dark + (1 - dark) * ((p.getY(i) - b.min.y) / (b.max.y - b.min.y || 1)); c.set([k.r * t, k.g * t, k.b * t], i * 3); }
  f.setAttribute("color", new THREE.BufferAttribute(c, 3)); f.deleteAttribute("uv"); return f;
};
const rough = (g: THREE.BufferGeometry, by: number, seed: number) => { const p = g.attributes.position, n = noise(seed); for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + (n.at(x * 2.3 + y * 3.1 + 9, z * 2.3 - y * 1.7 + 5) - 0.5) * by; p.setXYZ(i, x * k, y * k, z * k); } return g; };
export function stone(seed: number, colour: string): THREE.BufferGeometry { return tinted(rough(new THREE.IcosahedronGeometry(1, 1), 0.9, seed).scale(1, 0.68, 0.86).translate(0, 0.3, 0), colour, 0.5); }
export function plantOf(kind: Country["plant"], [low, high]: [string, string]): THREE.BufferGeometry {
  const trunk = (h: number, r = 0.09, c = "#54432f") => tinted(new THREE.CylinderGeometry(r * 0.6, r, h, 5, 1, true).translate(0, h / 2, 0), c), parts: THREE.BufferGeometry[] = [];
  if (kind === "fir") { parts.push(trunk(0.9)); for (let i = 0; i < 4; i++) parts.push(tinted(rough(new THREE.ConeGeometry(0.95 - i * 0.2, 1.05, 7, 1, true), 0.22, i).rotateY(i).translate(0, 1.05 + i * 0.56, 0), i > 1 ? high : low, 0.5)); }
  if (kind === "round") { parts.push(trunk(1.1, 0.1)); for (const [x, y, z, r] of [[0, 1.7, 0, 0.82], [0.55, 1.4, 0.2, 0.55], [-0.45, 1.45, -0.3, 0.6], [0.05, 2.15, -0.1, 0.5]]) parts.push(tinted(rough(new THREE.IcosahedronGeometry(r, 1), 0.5, r * 90).translate(x, y, z), y > 1.6 ? high : low, 0.45)); }
  if (kind === "reed") { for (let i = 0; i < 7; i++) parts.push(tinted(new THREE.ConeGeometry(0.07, 1.4 + (i % 3) * 0.5, 4, 1, true).translate(0, 0.8, 0).rotateZ((i - 3) * 0.12).rotateY(i * 1.9), i % 2 ? low : high, 0.4)); }
  if (kind === "succulent") { parts.push(tinted(new THREE.CapsuleGeometry(0.24, 1.7, 2, 6).translate(0, 1, 0), high, 0.5)); for (const s of [-1, 1]) parts.push(tinted(new THREE.CapsuleGeometry(0.15, 0.7, 2, 5).translate(0.52 * s, 1.3 + s * 0.14, 0), low, 0.5), tinted(new THREE.CapsuleGeometry(0.13, 0.4, 2, 5).rotateZ(Math.PI / 2).translate(0.32 * s, 0.95 + s * 0.14, 0), low, 0.5)); }
  if (kind === "shard") for (let i = 0; i < 5; i++) parts.push(tinted(new THREE.ConeGeometry(0.24 + (i % 2) * 0.1, 1.5 + (i % 3) * 0.7, 5).translate(0, 0.7, 0).rotateZ(0.18 + i * 0.11).rotateY(i * 1.3), i % 2 ? low : high, 0.6));
  if (kind === "column") for (let i = 0; i < 6; i++) parts.push(tinted(new THREE.CylinderGeometry(0.33, 0.36, 0.8 + ((i * 7) % 5) * 0.42, 6).translate(0, 0.4, 0).translate(Math.sin(i * 1.05) * 0.55, 0, Math.cos(i * 1.05) * 0.55), i % 2 ? low : high, 0.5));
  const g = mergeGeometries(parts)!; parts.forEach((x) => x.dispose()); return g;
}
export function tuft([low, high]: [string, string]): THREE.BufferGeometry {
  const parts = Array.from({ length: 5 }, (_, i) => tinted(new THREE.ConeGeometry(0.05, 0.5 + (i % 3) * 0.16, 3, 1, true).translate(0, 0.26, 0).rotateZ(0.12 + i * 0.09).rotateY(i * 1.26), i % 2 ? low : high, 0.35)), g = mergeGeometries(parts)!; parts.forEach((x) => x.dispose()); return g;
}
export interface Stand { x: number; y: number; z: number; size: number; turn: number; tone: number }
/** Places for `count` things that grow in groups, never on a plate, on the road or on a cliff. */
export function scatter(land: Land, seed: number, count: number, o: { from: number; to: number; clump: number; size: [number, number]; steep: number }): Stand[] {
  const rnd = random(seed), n = noise(seed + 3), out: Stand[] = [];
  for (let tries = 0; out.length < count && tries < count * 14; tries++) {
    const r = o.from + (o.to - o.from) * Math.pow(rnd(), 1.35), a = rnd() * Math.PI * 2, x = Math.sin(a) * r, z = Math.cos(a) * r, size = o.size[0] + (o.size[1] - o.size[0]) * rnd() ** 2, turn = rnd() * 6.3, tone = 0.8 + rnd() * 0.4;
    if (land.free(x, z) < 1.2 + size || land.roadGap(x, z) < 2.2 + size || n.layers(x * 0.03, z * 0.03, 2) < o.clump) continue;
    const y = land.height(x, z); if (Math.hypot(land.height(x + 1.5, z) - y, land.height(x, z + 1.5) - y) / 1.5 > o.steep) continue;
    out.push({ x, y: y + bend(r), z, size, turn, tone });
  }
  return out;
}
