import * as THREE from "three";

/** Light from all around, taken from a tiny painted room: warm ground, sky, one bright side. */
export function surroundings(gl: THREE.WebGLRenderer, o: { sky: string; horizon: string; ground: string; sun: string; at: THREE.Vector3; power: number }): THREE.Texture {
  const s = new THREE.Scene(), g = new THREE.SphereGeometry(10, 32, 24), c = new Float32Array(g.attributes.position.count * 3), a = new THREE.Color(o.sky), h = new THREE.Color(o.horizon), d = new THREE.Color(o.ground), t = new THREE.Color();
  for (let i = 0; i < g.attributes.position.count; i++) { const y = g.attributes.position.getY(i) / 10; t.copy(h).lerp(y > 0 ? a : d, Math.min(1, Math.abs(y) * 2.4)); c.set(t.toArray(), i * 3); }
  g.setAttribute("color", new THREE.BufferAttribute(c, 3)); s.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(1.6, 16, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(o.sun).multiplyScalar(o.power) })); lamp.position.copy(o.at).normalize().multiplyScalar(8); s.add(lamp);
  const strip = new THREE.Mesh(new THREE.BoxGeometry(7, 0.4, 0.2), new THREE.MeshBasicMaterial({ color: new THREE.Color(o.sky).multiplyScalar(4) })); strip.position.set(-3, 5, -6); s.add(strip);
  const pm = new THREE.PMREMGenerator(gl), tex = pm.fromScene(s, 0.03).texture; pm.dispose(); return tex;
}
