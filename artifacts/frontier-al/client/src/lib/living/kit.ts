/**
 * The construction kit of Living Architecture: armour plates, tapered blocks, pipes, trusses and lamps, all made in code.
 * Everything here is original and drawn at start-up; no model or picture is downloaded.
 *
 * Parts are collected per material and merged, so a building is a handful of draws however many parts it has.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export type Mat = "hull" | "dark" | "metal" | "paint" | "concrete" | "rock" | "glass" | "window" | "glow" | "hot" | "plant" | "lamp";
export type P2 = [number, number];
export type P3 = [number, number, number];
export interface At { p?: P3; r?: P3; s?: number | P3 }

/** Repeatable randomness: the same building always looks the same. */
export function random(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const flat = (g: THREE.BufferGeometry) => { const n = g.index ? g.toNonIndexed() : g; n.computeVertexNormals(); return n; };
const plain = (g: THREE.BufferGeometry) => (g.index ? g.toNonIndexed() : g);

// ── The same building, seen from far away ─────────────────────────────────

/** While this is on, small parts are left out and round ones get fewer sides: a tenth of the triangles, the same outline. */
let far = false;
export function fromAfar<T>(make: () => T): T { far = true; try { return make(); } finally { far = false; } }
const sidesOf = (n: number) => (far ? Math.max(6, Math.round(n / 3)) : n);
const TOO_SMALL = 0.62;

// ── Shapes ────────────────────────────────────────────────────────────────

/** A rectangle with cut corners, seen from above. */
export const cut = (w: number, d: number, c = 0): P2[] => (c <= 0 ? [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]]
  : [[-w / 2 + c, -d / 2], [w / 2 - c, -d / 2], [w / 2, -d / 2 + c], [w / 2, d / 2 - c], [w / 2 - c, d / 2], [-w / 2 + c, d / 2], [-w / 2, d / 2 - c], [-w / 2, -d / 2 + c]]);
export const ngon = (n: number, r: number, turn = 0): P2[] => Array.from({ length: n }, (_, i) => { const a = turn + ((i + 0.5) / n) * Math.PI * 2; return [Math.cos(a) * r, Math.sin(a) * r]; });

/** Two outlines with the same number of points, joined: bottom at y=0, top at y=h. */
function loft(rings: { o: P2[]; y: number }[], capBottom = false): THREE.BufferGeometry {
  const v: number[] = [], tri = (a: P3, b: P3, c: P3) => v.push(...a, ...b, ...c), at = (r: { o: P2[]; y: number }, i: number): P3 => { const p = r.o[i % r.o.length]; return [p[0], r.y, p[1]]; };
  for (let k = 0; k + 1 < rings.length; k++) for (let i = 0; i < rings[k].o.length; i++) {
    const a = at(rings[k], i), b = at(rings[k], i + 1), c = at(rings[k + 1], i + 1), d = at(rings[k + 1], i);
    tri(a, c, b); tri(a, d, c);
  }
  const top = rings[rings.length - 1], low = rings[0];
  for (let i = 1; i + 1 < top.o.length; i++) { tri(at(top, 0), at(top, i + 1), at(top, i)); if (capBottom) tri(at(low, 0), at(low, i), at(low, i + 1)); }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(v, 3));
  g.computeVertexNormals();
  return g;
}
const scaled = (o: P2[], k: number | P2): P2[] => o.map(([x, z]) => (typeof k === "number" ? [x * k, z * k] : [x * k[0], z * k[1]]));
const grown = (o: P2[], by: number): P2[] => o.map(([x, z]) => { const l = Math.hypot(x, z) || 1; return [x + (x / l) * by, z + (z / l) * by]; });

/** A block with softened upper edges, which is what catches the light and gives weight. */
export function block(o: P2[], h: number, top: number | P2 = 1, bevel = 0.12): THREE.BufferGeometry {
  const b = Math.min(bevel, h * 0.4), t = scaled(o, top);
  return loft(b > 0 ? [{ o, y: 0 }, { o: t, y: h - b }, { o: grown(t, -b), y: h }] : [{ o, y: 0 }, { o: t, y: h }]);
}
export const box = (w: number, h: number, d: number, bevel = 0): THREE.BufferGeometry => (bevel ? loft([{ o: grown(cut(w, d), -bevel), y: 0 }, { o: cut(w, d), y: bevel }, { o: cut(w, d), y: h - bevel }, { o: grown(cut(w, d), -bevel), y: h }], true) : plain(new THREE.BoxGeometry(w, h, d).translate(0, h / 2, 0)));
export const tube = (r1: number, r2: number, h: number, sides = 16, open = false) => plain(new THREE.CylinderGeometry(r2, r1, h, sidesOf(sides), 1, open).translate(0, h / 2, 0));
export const prism = (r1: number, r2: number, h: number, sides = 6) => flat(new THREE.CylinderGeometry(r2, r1, h, sides).translate(0, h / 2, 0));
export const lathe = (points: P2[], sides = 28) => plain(new THREE.LatheGeometry(points.map(([x, y]) => new THREE.Vector2(x, y)), sidesOf(sides)));
export const ring = (r: number, thick: number, sides = 40, arc = Math.PI * 2) => plain(new THREE.TorusGeometry(r, thick, far ? 4 : 8, sidesOf(sides), arc));
export const ball = (r: number, detail = 20, half = false) => plain(new THREE.SphereGeometry(r, sidesOf(detail), Math.round(sidesOf(detail) / 2), 0, Math.PI * 2, 0, half ? Math.PI / 2 : Math.PI));
export const pipe = (points: P3[], r: number, sides = 8) => plain(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), false, "catmullrom", 0.12), points.length * (far ? 2 : 6), r, far ? 4 : sides));
/** A square beam between two points. */
export function beam(a: P3, b: P3, w: number, d = w): THREE.BufferGeometry {
  const from = new THREE.Vector3(...a), to = new THREE.Vector3(...b), dir = to.clone().sub(from), g = new THREE.BoxGeometry(w, dir.length(), d);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize()));
  return plain(g.translate(...from.add(to).multiplyScalar(0.5).toArray()));
}

// ── Collecting parts ──────────────────────────────────────────────────────

const e = new THREE.Euler(), q = new THREE.Quaternion(), v1 = new THREE.Vector3(), v2 = new THREE.Vector3();
export class Parts {
  readonly lists = new Map<Mat, THREE.BufferGeometry[]>();
  private readonly rnd: () => number;
  private stack: THREE.Matrix4[] = [new THREE.Matrix4()];
  constructor(seed = 1) { this.rnd = random(seed); }

  add(mat: Mat, g: THREE.BufferGeometry, { p = [0, 0, 0], r = [0, 0, 0], s = 1 }: At = {}): this {
    const m = new THREE.Matrix4().compose(v1.set(...p), q.setFromEuler(e.set(...r)), typeof s === "number" ? v2.setScalar(s) : v2.set(...s)).premultiply(this.stack[this.stack.length - 1]);
    g.applyMatrix4(m);
    if (far) { g.computeBoundingSphere(); if (g.boundingSphere!.radius < TOO_SMALL) { g.dispose(); return this; } }
    // A slightly different tone for every part, so plates read as plates.
    const tone = 0.9 + this.rnd() * 0.16, n = g.attributes.position.count, c = new Float32Array(n * 3).fill(tone);
    g.setAttribute("color", new THREE.BufferAttribute(c, 3));
    for (const k of Object.keys(g.attributes)) if (!["position", "normal", "color"].includes(k)) g.deleteAttribute(k);
    const list = this.lists.get(mat); if (list) list.push(g); else this.lists.set(mat, [g]);
    return this;
  }
  /** Everything built inside `make` is moved together. */
  group({ p = [0, 0, 0], r = [0, 0, 0], s = 1 }: At, make: () => void): this {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(...p), new THREE.Quaternion().setFromEuler(new THREE.Euler(...r)), new THREE.Vector3().setScalar(typeof s === "number" ? s : 1));
    this.stack.push(this.stack[this.stack.length - 1].clone().multiply(m)); make(); this.stack.pop();
    return this;
  }
  /** The same thing several times around the middle. */
  around(n: number, make: (i: number) => void, turn = 0): this { for (let i = 0; i < n; i++) this.group({ r: [0, turn + (i / n) * Math.PI * 2, 0] }, () => make(i)); return this; }

  /** A leaning block with separate armour plates on every side: rows × columns per side, some set back, some lit. */
  armoured(o: P2[], h: number, top: number | P2, { y = 0, rows = 2, size = 1.5, thick = 0.13, gap = 0.07, mat = "hull" as Mat, core = "dark" as Mat, lit = 0, skip = 0.06, paint = 0 } = {}): this {
    this.add(far ? mat : core, block(o, h, top, 0.1), { p: [0, y, 0] });
    if (far) return lit ? this.windows(scaled(o, typeof top === "number" ? (1 + top) / 2 : [(1 + top[0]) / 2, (1 + top[1]) / 2]), y + h * 0.55, h * 0.16, 0.12) : this;
    const t = scaled(o, top), a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), d = new THREE.Vector3(), n = new THREE.Vector3();
    const put = (into: Record<string, number[]>, m: Mat, quad: THREE.Vector3[], lift: number) => {
      const out = quad.map((x) => x.clone().addScaledVector(n, lift)), mid = out.reduce((s, x) => s.add(x), new THREE.Vector3()).multiplyScalar(0.25), face = out.map((x) => x.clone().lerp(mid, 0.035)), w = (into[m] ??= []);
      const tri = (x: THREE.Vector3, y1: THREE.Vector3, z: THREE.Vector3) => w.push(...x.toArray(), ...y1.toArray(), ...z.toArray());
      tri(face[0], face[2], face[1]); tri(face[0], face[3], face[2]);
      for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; tri(quad[i], face[j], quad[j]); tri(quad[i], face[i], face[j]); }
    };
    const into: Record<string, number[]> = {};
    for (let i = 0; i < o.length; i++) {
      const j = (i + 1) % o.length;
      a.set(o[i][0], y, o[i][1]); b.set(o[j][0], y, o[j][1]); c.set(t[j][0], y + h - 0.1, t[j][1]); d.set(t[i][0], y + h - 0.1, t[i][1]);
      n.copy(c).sub(a).cross(v1.copy(b).sub(a)).normalize();
      const width = a.distanceTo(b), cols = Math.max(1, Math.round(width / size)), at = (u: number, w: number) => a.clone().lerp(b, u).lerp(d.clone().lerp(c, u), w);
      for (let k = 0; k < rows; k++) for (let m = 0; m < cols; m++) {
        const roll = this.rnd(); if (roll < skip && width > size) continue;
        const gu = gap / width, gw = gap / h, u0 = m / cols + gu, u1 = (m + 1) / cols - gu, w0 = k / rows + gw, w1 = (k + 1) / rows - gw;
        const isLit = lit > 0 && k === rows - 1 && this.rnd() < lit, isPaint = paint > 0 && this.rnd() < paint;
        put(into, isLit ? "window" : isPaint ? "paint" : mat, [at(u0, w0), at(u1, w0), at(u1, w1), at(u0, w1)], isLit ? thick * 0.4 : thick * (0.65 + this.rnd() * 0.6));
      }
    }
    for (const [m, list] of Object.entries(into)) { const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(list, 3)); g.computeVertexNormals(); this.add(m as Mat, g); }
    return this;
  }
  /** A band of windows around an outline. */
  windows(o: P2[], y: number, h: number, out = 0.04): this { return this.add("window", loft([{ o: grown(o, out), y: 0 }, { o: grown(o, out), y: h }]), { p: [0, y, 0] }); }
  /** Small machinery scattered over a flat roof. */
  greeble(w: number, d: number, y: number, n: number, max = 0.7): this {
    if (far) return this;
    for (let i = 0; i < n; i++) {
      const s = 0.18 + this.rnd() * max, h = 0.1 + this.rnd() * max * 0.7, p: P3 = [(this.rnd() - 0.5) * (w - s), y, (this.rnd() - 0.5) * (d - s)], roll = this.rnd();
      if (roll < 0.7) this.add(roll < 0.35 ? "dark" : "metal", box(s, h, s * (0.5 + this.rnd()), 0.03), { p });
      else if (roll < 0.9) this.add("metal", tube(s * 0.3, s * 0.3, h * 1.4, 10), { p });
      else this.add("lamp", box(0.07, 0.07, 0.07), { p });
    }
    return this;
  }
  railing(points: P3[], h = 0.45): this {
    if (far) return this;
    for (let i = 0; i + 1 < points.length; i++) {
      const [a, b] = [points[i], points[i + 1]], up = (p: P3, y: number): P3 => [p[0], p[1] + y, p[2]], l = Math.hypot(b[0] - a[0], b[2] - a[2]), n = Math.max(1, Math.round(l / 0.9));
      this.add("metal", beam(up(a, h), up(b, h), 0.04)).add("metal", beam(up(a, h * 0.5), up(b, h * 0.5), 0.025));
      for (let k = 0; k <= n; k++) { const p: P3 = [a[0] + ((b[0] - a[0]) * k) / n, a[1], a[2] + ((b[2] - a[2]) * k) / n]; this.add("metal", beam(p, up(p, h), 0.04)); }
    }
    return this;
  }
  /** A lattice mast from the ground up. */
  truss(r1: number, r2: number, h: number, bays: number, w = 0.08, mat: Mat = "metal"): this {
    const at = (k: number, i: number): P3 => { const r = r1 + ((r2 - r1) * k) / bays, a = Math.PI / 4 + (i * Math.PI) / 2; return [Math.cos(a) * r, (h * k) / bays, Math.sin(a) * r]; };
    for (let i = 0; i < 4; i++) { this.add(mat, beam(at(0, i), at(bays, i), w * 1.5)); for (let k = 0; k < bays; k++) this.add(mat, beam(at(k, i), at(k + 1, i + (k % 2 ? 1 : 3)), w * 0.8)).add(mat, beam(at(k + 1, i), at(k + 1, i + 1), w * 0.8)); }
    return this;
  }
  /** Everything in one piece, coloured per corner: for the view from far away. */
  bakeFar(colour: Record<Mat, string>, scale: number, own: Partial<Record<Mat, number>> = {}): THREE.BufferGeometry {
    const all = [...this.lists].flatMap(([mat, list]) => { const t = new THREE.Color(colour[mat]); for (const g of list) { g.setAttribute("own", new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(own[mat] ?? 0), 1)); const c = g.attributes.color; for (let i = 0; i < c.count; i++) { const k = c.getX(i); c.setXYZ(i, t.r * k, t.g * k, t.b * k); } } return list; });
    const g = mergeGeometries(all)!; all.forEach((x) => x.dispose()); this.lists.clear();
    return g.scale(scale, scale, scale);
  }
  /** One geometry per material, with texture coordinates laid on in real size and the foot of the building darkened. */
  bake(footShade = true): Map<Mat, THREE.BufferGeometry> {
    const out = new Map<Mat, THREE.BufferGeometry>();
    for (const [mat, list] of this.lists) { const g = mergeGeometries(list)!; list.forEach((x) => x.dispose()); out.set(mat, project(g, TILE[mat] ?? 6, footShade)); }
    this.lists.clear();
    return out;
  }
}
const TILE: Partial<Record<Mat, number>> = { hull: 7, dark: 6, metal: 4, paint: 7, concrete: 9, rock: 7, window: 3.2, glass: 5, plant: 2 };
/** Each triangle takes the picture from the side it faces, in world size. */
function project(g: THREE.BufferGeometry, tile: number, footShade = true): THREE.BufferGeometry {
  const p = g.attributes.position, n = g.attributes.normal, c = g.attributes.color, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i += 3) {
    const x = Math.abs(n.getX(i) + n.getX(i + 1) + n.getX(i + 2)), y = Math.abs(n.getY(i) + n.getY(i + 1) + n.getY(i + 2)), z = Math.abs(n.getZ(i) + n.getZ(i + 1) + n.getZ(i + 2));
    for (let k = i; k < i + 3; k++) {
      const [u, v] = y > x && y > z ? [p.getX(k), p.getZ(k)] : x > z ? [p.getZ(k), p.getY(k)] : [p.getX(k), p.getY(k)];
      uv[k * 2] = u / tile; uv[k * 2 + 1] = v / tile;
      const shade = !footShade ? 0.92 : 0.52 + 0.48 * Math.min(1, Math.max(0, p.getY(k)) / 1.7);
      c.setXYZ(k, c.getX(k) * shade, c.getY(k) * shade, c.getZ(k) * shade);
    }
  }
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  return g;
}

// ── Surfaces, painted in code ─────────────────────────────────────────────

type Paint = (c: CanvasRenderingContext2D, h: CanvasRenderingContext2D, r: CanvasRenderingContext2D, n: number, rnd: () => number) => void;
/** Colour, height and roughness are painted together; the height becomes a normal map. */
type Surface = { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture; roughnessMap: THREE.CanvasTexture };
/** Pictures painted ahead of time, one per step, so that arriving at a settlement does not have to wait for them. */
const painted = new Map<string, Surface>();
export const paintAhead = (size: number): (() => void)[] => {
  const keep = (n: number, seed: number, paint: Paint, strength: number) => () => { const k = `${n}/${seed}`; if (!painted.has(k)) painted.set(k, surface(n, seed, paint, strength)); };
  return [keep(size, 7, plates(size / 11, 1), 2.2), keep(size, 21, plates(size / 14, 1.6), 2.6), keep(size / 2, 5, speckle(170, 90, 900), 1.2), keep(size / 2, 9, speckle(150, 150, 1500), 4), keep(size / 2, 33, ground, 3.2)];
};
function surface(size: number, seed: number, paint: Paint, strength: number): Surface {
  const ahead = painted.get(`${size}/${seed}`); if (ahead) { painted.delete(`${size}/${seed}`); return ahead; }
  const make = () => { const el = document.createElement("canvas"); el.width = el.height = size; return el.getContext("2d", { willReadFrequently: true })!; };
  const c = make(), h = make(), r = make();
  paint(c, h, r, size, random(seed));
  const src = h.getImageData(0, 0, size, size).data, out = new ImageData(size, size), at = (x: number, y: number) => src[(((y + size) % size) * size + ((x + size) % size)) * 4];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = ((at(x - 1, y) - at(x + 1, y)) / 255) * strength, dy = ((at(x, y + 1) - at(x, y - 1)) / 255) * strength, l = 1 / Math.hypot(dx, dy, 1), i = (y * size + x) * 4;
    out.data[i] = (dx * l * 0.5 + 0.5) * 255; out.data[i + 1] = (-dy * l * 0.5 + 0.5) * 255; out.data[i + 2] = (l * 0.5 + 0.5) * 255; out.data[i + 3] = 255;
  }
  h.putImageData(out, 0, 0);
  const tex = (x: CanvasRenderingContext2D, colour = false) => { const t = new THREE.CanvasTexture(x.canvas); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; if (colour) t.colorSpace = THREE.SRGBColorSpace; return t; };
  return { map: tex(c, true), normalMap: tex(h), roughnessMap: tex(r) };
}
const grey = (v: number, a = 1) => `rgba(${v},${v},${v},${a})`;
const fill = (x: CanvasRenderingContext2D, n: number, v: number) => { x.fillStyle = grey(v); x.fillRect(0, 0, n, n); };
/** Splits a square into plates; every plate gets its own tone, seams, rivets and wear. */
const plates = (min: number, wear: number): Paint => (c, h, r, n, rnd) => {
  fill(c, n, 214); fill(h, n, 128); fill(r, n, 120);
  const go = (x: number, y: number, w: number, d: number): void => {
    if ((w > min * 2 || d > min * 2) && (rnd() < 0.86 || w > n / 2)) { const k = 0.35 + rnd() * 0.3; if (w > d) { const s = Math.round(w * k); go(x, y, s, d); go(x + s, y, w - s, d); } else { const s = Math.round(d * k); go(x, y, w, s); go(x, y + s, w, d - s); } return; }
    const tone = 196 + rnd() * 50, lift = 118 + rnd() * 26;
    c.fillStyle = grey(tone); c.fillRect(x, y, w, d); h.fillStyle = grey(lift); h.fillRect(x, y, w, d); r.fillStyle = grey(95 + rnd() * 70); r.fillRect(x, y, w, d);
    c.strokeStyle = grey(60, 0.75); c.lineWidth = 2; c.strokeRect(x + 1, y + 1, w - 2, d - 2); h.strokeStyle = grey(40); h.lineWidth = 3; h.strokeRect(x + 1, y + 1, w - 2, d - 2);
    if (rnd() < 0.5) for (const [px, py] of [[8, 8], [w - 8, 8], [8, d - 8], [w - 8, d - 8]]) { h.fillStyle = grey(190); h.beginPath(); h.arc(x + px, y + py, 2.2, 0, 7); h.fill(); c.fillStyle = grey(120, 0.6); c.beginPath(); c.arc(x + px, y + py, 2.6, 0, 7); c.fill(); }
    if (rnd() < 0.2 && w > 40 && d > 40) for (let i = 0; i < 5; i++) { h.fillStyle = grey(70); h.fillRect(x + w * 0.25, y + d * (0.3 + i * 0.09), w * 0.5, 3); c.fillStyle = grey(90, 0.7); c.fillRect(x + w * 0.25, y + d * (0.3 + i * 0.09), w * 0.5, 3); }
  };
  go(0, 0, n, n);
  for (let i = 0; i < 130 * wear; i++) { const x = rnd() * n, y = rnd() * n, l = 20 + rnd() * 130; const g = c.createLinearGradient(0, y, 0, y + l); g.addColorStop(0, "rgba(58,48,38,0.26)"); g.addColorStop(1, "rgba(58,48,38,0)"); c.fillStyle = g; c.fillRect(x, y, 1 + rnd() * 6, l); r.fillStyle = grey(210, 0.25); r.fillRect(x, y, 5, l); }
};
const speckle = (base: number, spread: number, dots: number): Paint => (c, h, r, n, rnd) => {
  fill(c, n, base); fill(h, n, 128); fill(r, n, 225);
  for (let i = 0; i < dots; i++) { const x = rnd() * n, y = rnd() * n, s = 0.6 + rnd() * rnd() * 26, v = base + (rnd() - 0.5) * spread; for (const ox of [-n, 0, n]) for (const oy of [-n, 0, n]) { if (x + ox < -30 || x + ox > n + 30 || y + oy < -30 || y + oy > n + 30) continue; c.fillStyle = grey(v, 0.28); c.beginPath(); c.ellipse(x + ox, y + oy, s, s * 0.7, v, 0, 7); c.fill(); h.fillStyle = grey(128 + (rnd() - 0.5) * 90, 0.35); h.beginPath(); h.ellipse(x + ox, y + oy, s * 0.7, s * 0.5, v, 0, 7); h.fill(); } }
};
/** Open ground: gravel and dust, without a pattern the eye can follow. */
const ground: Paint = (c, h, r, n, rnd) => { speckle(205, 60, 700)(c, h, r, n, rnd); speckle0(c, h, n, rnd); };
export const soil = (size: number) => surface(size, 33, ground, 3.2);
function speckle0(c: CanvasRenderingContext2D, h: CanvasRenderingContext2D, n: number, rnd: () => number) {
  for (let i = 0; i < n * 6; i++) { const x = rnd() * n, y = rnd() * n, s = 0.5 + rnd() * rnd() * 3.4, v = 130 + rnd() * 120; c.fillStyle = grey(v, 0.5); c.beginPath(); c.ellipse(x, y, s, s * 0.8, v, 0, 7); c.fill(); h.fillStyle = grey(150 + rnd() * 90, 0.7); h.beginPath(); h.ellipse(x - 0.4, y - 0.4, s * 0.8, s * 0.6, v, 0, 7); h.fill(); }
}
/** Rows of lit and dark panes; the picture is used as light, not as colour. */
function panes(seed: number): THREE.Texture {
  const n = 256, el = document.createElement("canvas"); el.width = el.height = n; const c = el.getContext("2d")!, rnd = random(seed);
  c.fillStyle = "#05080c"; c.fillRect(0, 0, n, n);
  for (let y = 0; y < 4; y++) for (let x = 0; x < 8; x++) { const on = rnd() < 0.72, k = on ? 0.45 + rnd() * 0.55 : 0.06; c.fillStyle = rnd() < 0.8 ? `rgb(${255 * k},${214 * k},${150 * k})` : `rgb(${160 * k},${220 * k},${255 * k})`; c.fillRect(x * 32 + 3, y * 64 + 7, 26, 50); c.fillStyle = "rgba(0,0,0,.35)"; if (rnd() < 0.4) c.fillRect(x * 32 + 3, y * 64 + 7, 26, 10 + rnd() * 26); }
  const t = new THREE.CanvasTexture(el); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

export type Materials = Record<Mat, THREE.MeshStandardMaterial> & { setNight(k: number): void; setFaction(colour: string): void; dispose(): void };
export function materials(size = 1024): Materials {
  const armour = surface(size, 7, plates(size / 11, 1), 2.2), steel = surface(size, 21, plates(size / 14, 1.6), 2.6), slab = surface(size / 2, 5, speckle(170, 90, 900), 1.2), stone = surface(size / 2, 9, speckle(150, 150, 1500), 4), lit = panes(3);
  const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ vertexColors: true, ...o });
  const m: Record<Mat, THREE.MeshStandardMaterial> = {
    hull: std({ ...armour, color: "#c2c7cb", metalness: 0.52, roughness: 0.8, envMapIntensity: 1.9, normalScale: new THREE.Vector2(1.25, 1.25) }), dark: std({ ...steel, color: "#454c54", metalness: 0.72, roughness: 0.84, envMapIntensity: 1.8 }), metal: std({ ...steel, color: "#9aa2a9", metalness: 0.9, roughness: 0.7, envMapIntensity: 1.8 }),
    paint: std({ ...armour, color: "#c8651b", metalness: 0.4, roughness: 0.8, envMapIntensity: 1.5 }), concrete: std({ ...slab, color: "#77787a", metalness: 0, roughness: 1 }), rock: std({ ...stone, color: "#8a7260", metalness: 0, roughness: 1 }),
    glass: std({ color: "#9fd6e6", metalness: 0.1, roughness: 0.06, transparent: true, opacity: 0.24, depthWrite: false, envMapIntensity: 2.2, side: THREE.DoubleSide }),
    window: std({ color: "#0a0f14", metalness: 0.4, roughness: 0.2, emissive: "#ffffff", emissiveMap: lit, emissiveIntensity: 1 }),
    glow: std({ color: "#02080a", emissive: "#39d5ff", emissiveIntensity: 2.4, roughness: 0.4 }), hot: std({ color: "#160500", emissive: "#ff7a1c", emissiveIntensity: 2.6, roughness: 0.4 }),
    plant: std({ color: "#5f9a3c", roughness: 0.85, metalness: 0 }), lamp: std({ color: "#201a10", emissive: "#ffd9a0", emissiveIntensity: 3 }),
  };
  return Object.assign(m, {
    setNight(k: number) { m.window.emissiveIntensity = 0.55 + 1.5 * k; m.lamp.emissiveIntensity = 1 + 5 * k; m.glow.emissiveIntensity = 1.5 + 1.6 * k; m.hot.emissiveIntensity = 2 + 1.4 * k; },
    setFaction(colour: string) { m.paint.color.set(colour); },
    dispose() { for (const s of [armour, steel, slab, stone]) Object.values(s).forEach((t) => t.dispose()); lit.dispose(); Object.values(m).forEach((x) => (x as THREE.Material).dispose?.()); },
  });
}
