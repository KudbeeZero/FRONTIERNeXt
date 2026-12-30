import { expect, it } from "vitest";
import * as THREE from "three";
import { weld } from "./weld";

const count = (o: THREE.Object3D) => { let meshes = 0, corners = 0; o.traverse((m) => { if ((m as THREE.Mesh).isMesh) { meshes++; corners += (m as THREE.Mesh).geometry.index!.count; } }); return { meshes, corners }; };

it("joins what stands still, keeps every triangle in its place, and leaves moving parts alone", () => {
  const a = new THREE.MeshStandardMaterial(), b = new THREE.MeshStandardMaterial(), group = new THREE.Group(), mover = new THREE.Group(), box = new THREE.BoxGeometry(1, 1, 1);
  group.position.set(4, 5, 6); group.scale.setScalar(0.5);
  for (let i = 0; i < 5; i++) { const seat = new THREE.Group(); seat.position.x = i * 10; seat.rotation.y = i; seat.add(new THREE.Mesh(box, a), new THREE.Mesh(box, b)); group.add(seat); }
  mover.add(new THREE.Mesh(box, a)); group.add(mover);
  group.updateMatrixWorld(true); const before = count(group), size = new THREE.Box3().setFromObject(group, true);
  const made = weld(group, new Set([mover])), after = count(group), now = new THREE.Box3().setFromObject(group, true);
  expect(made).toHaveLength(2); expect(before.meshes).toBe(11); expect(after).toEqual({ meshes: 3, corners: before.corners });
  expect(now.min.distanceTo(size.min) + now.max.distanceTo(size.max)).toBeLessThan(1e-5);
  expect(mover.children).toHaveLength(1); expect(box.attributes.position.count).toBe(24);
});

it("does not join pieces that throw a shadow with pieces that do not", () => {
  const m = new THREE.MeshStandardMaterial(), g = new THREE.Group(), box = new THREE.BoxGeometry(), x = new THREE.Mesh(box, m), y = new THREE.Mesh(box, m); x.castShadow = true; g.add(x, y);
  expect(weld(g)).toHaveLength(0); expect(g.children).toHaveLength(2);
});
