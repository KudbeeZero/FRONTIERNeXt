import * as THREE from "three";

/**
 * A building as it looks when it is only a few points wide: its own outline, cut into a few layers, each layer one box in the average
 * colour of what is there. Made from the simple form, so a level 3 tower is still taller than a level 1 one. At most 10 triangles a layer.
 */
export function speck(from: THREE.BufferGeometry, layers = 5): THREE.BufferGeometry {
  const p = from.attributes.position, c = from.attributes.color, own = from.attributes.own, index = from.index, count = index ? index.count : p.count, at = (i: number) => (index ? index.getX(i) : i);
  let low = Infinity, high = -Infinity; for (let i = 0; i < count; i++) { const y = p.getY(at(i)); low = Math.min(low, y); high = Math.max(high, y); }
  const cut = Array.from({ length: layers }, () => ({ area: 0, x: 0, z: 0, xx: 0, zz: 0, r: 0, g: 0, b: 0, own: 0 })), a = new THREE.Vector3(), b = new THREE.Vector3(), d = new THREE.Vector3(), h = (high - low) / layers || 1;
  for (let i = 0; i + 2 < count; i += 3) {
    const n = [at(i), at(i + 1), at(i + 2)]; a.fromBufferAttribute(p, n[0]); b.fromBufferAttribute(p, n[1]); d.fromBufferAttribute(p, n[2]);
    const x = (a.x + b.x + d.x) / 3, z = (a.z + b.z + d.z) / 3, y0 = Math.min(a.y, b.y, d.y), y1 = Math.max(a.y, b.y, d.y), size = b.sub(a).cross(d.sub(a)).length() / 2;
    const first = Math.max(0, Math.min(layers - 1, Math.floor((y0 - low) / h))), last = Math.max(first, Math.min(layers - 1, Math.ceil((y1 - low) / h) - 1)), w = size / (last - first + 1);
    for (let k = first; k <= last; k++) { const l = cut[k]; l.area += w; l.x += x * w; l.z += z * w; l.xx += x * x * w; l.zz += z * z * w; l.r += c.getX(n[0]) * w; l.g += c.getY(n[0]) * w; l.b += c.getZ(n[0]) * w; l.own += (own ? own.getX(n[0]) : 0) * w; }
  }
  const pos: number[] = [], col: number[] = [], mine: number[] = [];
  cut.forEach((l, k) => {
    if (l.area <= 0) return; const x = l.x / l.area, z = l.z / l.area, w = 1.5 * Math.sqrt(Math.max(0, l.xx / l.area - x * x)) + 1e-4, e = 1.5 * Math.sqrt(Math.max(0, l.zz / l.area - z * z)) + 1e-4, y0 = low + k * h, y1 = y0 + h;
    const q = (...v: number[][]) => { for (const i of [0, 1, 2, 0, 2, 3]) { pos.push(...v[i]); col.push(l.r / l.area, l.g / l.area, l.b / l.area); mine.push(l.own / l.area); } }, [L, R, N, S] = [x - w, x + w, z - e, z + e];
    q([L, y1, S], [R, y1, S], [R, y1, N], [L, y1, N]); q([L, y0, S], [R, y0, S], [R, y1, S], [L, y1, S]); q([R, y0, S], [R, y0, N], [R, y1, N], [R, y1, S]); q([R, y0, N], [L, y0, N], [L, y1, N], [R, y1, N]); q([L, y0, N], [L, y0, S], [L, y1, S], [L, y1, N]);
  });
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3)); g.setAttribute("own", new THREE.Float32BufferAttribute(mine, 1)); g.computeVertexNormals(); return g;
}
