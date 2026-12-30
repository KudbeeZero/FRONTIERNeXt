/** Where the camera stands while a settlement is looked at: a point on the ground, a distance and two angles. Building units throughout. */
import * as THREE from "three";
import type { BuildingType } from "@shared/territory";
import { placeOf, DEEP, INNER } from "./district";
import { modelOf, FIT, PER_UNIT, PLATE, SEAT, type Drawn } from "./settlement";

export interface Pose { x: number; y: number; z: number; dist: number; yaw: number; pitch: number }
export const LIMITS = { near: 9, far: 95, low: 0.09, high: 1.35 };
export const clampPose = (p: Pose): Pose => ({ ...p, dist: Math.min(LIMITS.far, Math.max(LIMITS.near, p.dist)), pitch: Math.min(LIMITS.high, Math.max(LIMITS.low, p.pitch)) });

/** The whole settlement, or one building from its open side. A narrow screen stands further back. */
export function poseFor(building: BuildingType | null, built: readonly Drawn[], aspect: number, lot: number | null = null, divided = false): Pose {
  const back = Math.max(1, 1.25 / Math.max(0.4, aspect));
  // A subplot is seen from outside the belt, with the settlement it belongs to behind it.
  if (lot !== null) { const p = placeOf(lot); return clampPose({ x: p.x * 0.97, y: 1.6, z: p.z * 0.97, dist: 16 * back, yaw: p.yaw + 0.3, pitch: 0.36 }); }
  if (!building) return clampPose({ x: 0, y: 2.2, z: 1, dist: (divided ? 62 : 47) * back, yaw: 0.42, pitch: 0.31 });
  const seat = SEAT[building], level = built.find((b) => b.type === building)?.level ?? 1, height = Math.min(16, modelHeight(building, level)) * FIT;
  // Look from outside towards the middle, so neighbours never stand in the way.
  const away = building === "headquarters" ? 0.06 : Math.atan2(seat.x, seat.z);
  return clampPose({ x: seat.x, y: height * 0.42, z: seat.z, dist: (15 + height * 1.1) * back, yaw: away, pitch: 0.3 });
}
const heights = new Map<string, number>();
/** Its highest point in the building's own units, worked out once. */
export function modelHeight(type: BuildingType, level: 1 | 2 | 3): number { const k = type + level; let h = heights.get(k); if (h === undefined) heights.set(k, h = modelOf(type, level).height); return h; }

/** The camera's place on the settlement, still in building units, +y away from the planet. */
export const eyeOf = (p: Pose, out = new THREE.Vector3()): THREE.Vector3 => { const c = Math.cos(p.pitch); return out.set(Math.sin(p.yaw) * c, Math.sin(p.pitch), Math.cos(p.yaw) * c).multiplyScalar(p.dist).add(new THREE.Vector3(p.x, p.y, p.z)); };
/** The pose that puts the camera where it already is: a walk begins without a jump. */
export function poseAt(eye: THREE.Vector3, aim: { x: number; y: number; z: number }): Pose {
  const d = eye.clone().sub(new THREE.Vector3(aim.x, aim.y, aim.z)), dist = d.length() || 1;
  return { ...aim, dist, yaw: Math.atan2(d.x, d.z), pitch: Math.asin(Math.min(1, Math.max(-1, d.y / dist))) };
}
const turnTo = (from: number, to: number) => { const d = (to - from) % (Math.PI * 2); return from + (d > Math.PI ? d - Math.PI * 2 : d < -Math.PI ? d + Math.PI * 2 : d); };
/** Between two poses, 0 to 1: distances shrink by equal shares, turns take the short way. */
export function between(a: Pose, b: Pose, t: number): Pose {
  const s = t * t * t * (t * (t * 6 - 15) + 10), mix = (x: number, y: number) => x + (y - x) * s;
  return { x: mix(a.x, b.x), y: mix(a.y, b.y), z: mix(a.z, b.z), dist: Math.exp(mix(Math.log(a.dist), Math.log(b.dist))), yaw: mix(a.yaw, turnTo(a.yaw, b.yaw)), pitch: mix(a.pitch, b.pitch) };
}
/** Through several poses in one unbroken movement, 0 to 1: slow at both ends, never standing still on the way. */
export function along(poses: readonly Pose[], t: number): Pose {
  const s = t * t * (3 - 2 * t), n = poses.length - 1, i = Math.min(n - 1, Math.floor(s * n)), u = s * n - i, yaws = poses.reduce<number[]>((l, p, k) => [...l, k ? turnTo(l[k - 1], p.yaw) : p.yaw], []);
  const pick = (f: (p: Pose, k: number) => number) => { const at = (k: number) => { const j = Math.max(0, Math.min(n, k)); return f(poses[j], j); }, a = at(i - 1), b = at(i), c = at(i + 1), d = at(i + 2); return 0.5 * (2 * b + (c - a) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (3 * b - a - 3 * c + d) * u * u * u); };
  return { x: pick((p) => p.x), y: pick((p) => p.y), z: pick((p) => p.z), dist: Math.exp(pick((p) => Math.log(p.dist))), yaw: pick((_, k) => yaws[k]), pitch: pick((p) => p.pitch) };
}
/** From orbit down over the country, past the power plant, to the doors of the headquarters. */
export const descent = (from: Pose, to: Pose): Pose[] => [from, { x: 0, y: 3, z: 4, dist: 230, yaw: to.yaw - 1.15, pitch: 0.62 }, { x: SEAT.power_plant.x * 0.75, y: 3, z: SEAT.power_plant.z * 0.75, dist: 44, yaw: to.yaw - 0.8, pitch: 0.22 }, to];

// ── On foot ───────────────────────────────────────────────────────────────

export const EYES = 0.62, ROAM = 170;
export interface Foot { x: number; z: number; yaw: number; pitch: number }
/** In front of the gate, facing the headquarters. */
export const atGate = (): Foot => ({ x: 0.5, z: PLATE + 5, yaw: 0, pitch: 0.06 });
/** Walls and buildings stop a visitor; the gate is open. `standing`: what is built or going up. */
export function walkable(x: number, z: number, standing: readonly BuildingType[], lots: readonly number[] = []): boolean {
  const r = Math.hypot(x, z);
  if (r > ROAM) return false;
  if (r > PLATE - 1.1 && r < PLATE + 0.4 && !(z > 0 && Math.abs(x) < 1.55)) return false;
  if (r > INNER && r < INNER + DEEP && lots.some((i) => { const p = placeOf(i); return Math.abs((x - p.x) * Math.cos(p.yaw) - (z - p.z) * Math.sin(p.yaw)) < 7; })) return false;
  return !standing.some((t) => Math.hypot(x - SEAT[t].x, z - SEAT[t].z) < (t === "headquarters" ? 4.1 : 3.9));
}
/** One step forward and sideways. Against a wall the visitor slides along it. */
export function stepOn(f: Foot, forward: number, side: number, standing: readonly BuildingType[], lots: readonly number[] = []): Foot {
  const dx = -Math.sin(f.yaw) * forward + Math.cos(f.yaw) * side, dz = -Math.cos(f.yaw) * forward - Math.sin(f.yaw) * side;
  for (const [x, z] of [[f.x + dx, f.z + dz], [f.x + dx, f.z], [f.x, f.z + dz]]) if (walkable(x, z, standing, lots)) return { ...f, x, z };
  return f;
}
export const nearFor = (dist: number): number => Math.max(0.6, dist * 0.02) * PER_UNIT;
