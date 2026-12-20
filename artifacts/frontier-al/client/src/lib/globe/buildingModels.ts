/**
 * The six buildings as low-poly models, each one merged mesh with vertex
 * colours. Coordinates are in plot units: the plot spans -1..1, y is up. Each
 * type has its own silhouette so it can be told apart from above.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { BUILDING_TYPES, type BuildingType } from "@shared/territory";

/** Where each building stands on the plot (x, z). */
export const SPOTS: Record<BuildingType, [number, number]> = {
  headquarters: [0, 0],
  mine: [0.6, 0.45],
  farm: [-0.6, 0.45],
  power_plant: [0.6, -0.5],
  warehouse: [-0.6, -0.5],
  research_facility: [0, 0.72],
};

type Place = { at?: [number, number, number]; turn?: [number, number, number] };

function part(geometry: THREE.BufferGeometry, color: string, { at = [0, 0, 0], turn = [0, 0, 0] }: Place = {}) {
  geometry.applyMatrix4(new THREE.Matrix4().compose(
    new THREE.Vector3(...at),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn)),
    new THREE.Vector3(1, 1, 1),
  ));
  const c = new THREE.Color(color);
  const colours = new Float32Array(geometry.attributes.position.count * 3);
  for (let i = 0; i < colours.length; i += 3) colours.set([c.r, c.g, c.b], i);
  geometry.setAttribute("color", new THREE.BufferAttribute(colours, 3));
  return geometry;
}

const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const cylinder = (top: number, bottom: number, h: number, sides = 10) => new THREE.CylinderGeometry(top, bottom, h, sides);

const PARTS: Record<BuildingType, () => THREE.BufferGeometry[]> = {
  // A tall white tower on a hexagonal base with a ring: the centre of the settlement.
  headquarters: () => [
    part(cylinder(0.4, 0.46, 0.22, 6), "#cbd5e1", { at: [0, 0.11, 0] }),
    part(cylinder(0.17, 0.24, 0.9, 8), "#f8fafc", { at: [0, 0.67, 0] }),
    part(new THREE.TorusGeometry(0.31, 0.055, 6, 18), "#22d3ee", { at: [0, 0.98, 0], turn: [Math.PI / 2, 0, 0] }),
    part(new THREE.SphereGeometry(0.19, 10, 6), "#67e8f9", { at: [0, 1.18, 0] }),
    part(cylinder(0.02, 0.02, 0.5, 4), "#e2e8f0", { at: [0, 1.55, 0] }),
  ],
  // An orange headframe over a dark pit, with a spoil heap.
  mine: () => [
    part(new THREE.TorusGeometry(0.23, 0.07, 6, 14), "#3f2a1d", { at: [0, 0.05, 0], turn: [Math.PI / 2, 0, 0] }),
    part(new THREE.ConeGeometry(0.25, 0.62, 4, 1, true), "#f97316", { at: [0, 0.33, 0] }),
    part(box(0.34, 0.07, 0.07), "#fdba74", { at: [0, 0.62, 0] }),
    part(new THREE.ConeGeometry(0.15, 0.2, 7), "#a16207", { at: [0.22, 0.1, -0.2] }),
  ],
  // Striped green field with a silo.
  farm: () => [
    part(box(0.62, 0.05, 0.52), "#3f6212", { at: [0, 0.025, 0] }),
    ...[-0.18, -0.06, 0.06, 0.18].map((z) => part(box(0.56, 0.05, 0.06), "#a3e635", { at: [0, 0.07, z] })),
    part(cylinder(0.09, 0.09, 0.4, 8), "#e2e8f0", { at: [-0.3, 0.2, -0.24] }),
    part(new THREE.SphereGeometry(0.09, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), "#ef4444", { at: [-0.3, 0.4, -0.24] }),
  ],
  // Two waisted blue cooling towers with glowing mouths.
  power_plant: () => [
    ...[-0.16, 0.16].flatMap((x) => [
      part(cylinder(0.11, 0.17, 0.5, 10), "#3b82f6", { at: [x, 0.25, 0] }),
      part(cylinder(0.085, 0.085, 0.03, 10), "#bfdbfe", { at: [x, 0.515, 0] }),
    ]),
    part(box(0.6, 0.08, 0.26), "#1e3a5f", { at: [0, 0.04, 0] }),
  ],
  // A long tan shed with a pitched brown roof.
  warehouse: () => [
    part(box(0.6, 0.22, 0.34), "#d6b88a", { at: [0, 0.11, 0] }),
    part(cylinder(0.2, 0.2, 0.62, 3), "#92400e", { at: [0, 0.28, 0], turn: [-Math.PI / 2, 0, Math.PI / 2] }),
  ],
  // A purple dome beside a tilted dish.
  research_facility: () => [
    part(new THREE.SphereGeometry(0.24, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), "#c084fc", { at: [-0.1, 0.02, 0] }),
    part(cylinder(0.025, 0.025, 0.34, 5), "#e2e8f0", { at: [0.22, 0.17, 0] }),
    part(cylinder(0.17, 0.05, 0.07, 12), "#f5f3ff", { at: [0.22, 0.36, 0], turn: [0.6, 0, -0.4] }),
  ],
};

export function buildingGeometry(type: BuildingType): THREE.BufferGeometry {
  const parts = PARTS[type]();
  const merged = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  return merged;
}

export const buildingGeometries = () =>
  Object.fromEntries(BUILDING_TYPES.map((t) => [t, buildingGeometry(t)])) as Record<BuildingType, THREE.BufferGeometry>;

/** Height and footprint grow with the level. */
export const levelScale = (level: number): [number, number, number] => {
  const extra = Math.max(0, level - 1);
  return [1 + 0.1 * extra, 1 + 0.4 * extra, 1 + 0.1 * extra];
};
