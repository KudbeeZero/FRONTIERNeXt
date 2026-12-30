/** Joins everything in a group that never moves on its own into one mesh for each material, so the graphics card gets a dozen orders instead of hundreds. */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/** `moves`: objects that keep their own place, with all that is in them. Returns the new shapes; whoever owns the group disposes of them. */
export function weld(group: THREE.Object3D, moves: ReadonlySet<THREE.Object3D> = new Set()): THREE.BufferGeometry[] {
  group.updateMatrixWorld(true);
  const back = group.matrixWorld.clone().invert(), lists = new Map<string, THREE.Mesh[]>(), made: THREE.BufferGeometry[] = [];
  (function visit(o: THREE.Object3D) {
    if (moves.has(o)) return;
    const m = o as THREE.Mesh;
    if (m.isMesh && !(m as THREE.InstancedMesh).isInstancedMesh && m.geometry.getAttribute("position")) {
      const key = [(m.material as THREE.Material).uuid, m.castShadow, m.receiveShadow, m.renderOrder, !!m.geometry.index, ...Object.entries(m.geometry.attributes).map(([n, a]) => `${n}${a.itemSize}${a.array.constructor.name}${a.normalized}`).sort()].join("|");
      const list = lists.get(key); if (list) list.push(m); else lists.set(key, [m]);
    }
    o.children.forEach(visit);
  })(group);
  for (const list of lists.values()) {
    if (list.length < 2) continue;
    const parts = list.map((m) => m.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(back, m.matrixWorld))), g = mergeGeometries(parts);
    parts.forEach((p) => p.dispose()); if (!g) continue;
    const like = list[0], one = new THREE.Mesh(g, like.material); one.castShadow = like.castShadow; one.receiveShadow = like.receiveShadow; one.renderOrder = like.renderOrder; one.raycast = () => {};
    list.forEach((m) => m.removeFromParent()); group.add(one); made.push(g);
  }
  return made;
}
