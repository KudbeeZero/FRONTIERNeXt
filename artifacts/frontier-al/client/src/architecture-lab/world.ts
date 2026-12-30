/** The planet, the ground around the settlement, sky, stars and steam. The settlement stands at the origin, up is +y, and the planet's centre is straight below. */
import * as THREE from "three";
import { random } from "@/lib/living/kit";
import { PIT } from "@/lib/living/buildings";

/** Half a plot in showcase units. In the game half a plot is 0.013 of the planet's radius (GlobeBases.tsx); the same proportion here. */
export const HALF = 30;
export const RADIUS = HALF / 0.013;
export const CELL = 20;
/** Middle of a subplot, 0 to 8, row by row, as in shared/schema.ts. */
export const cell = (i: number): [number, number] => [((i % 3) - 1) * CELL, (Math.floor(i / 3) - 1) * CELL];

export interface Plot { id: number; lat: number; lng: number }
/** The game's own plot positions (server/sphereUtils.ts): the golden-angle spiral without the polar caps. */
export function plots(count = 21_000): Plot[] {
  const out: Plot[] = [], g = Math.PI * (3 - Math.sqrt(5)), all = Math.ceil(count * 1.1);
  for (let i = 0; i < all && out.length < count; i++) {
    const lat = Math.asin(1 - (i / (all - 1)) * 2) * (180 / Math.PI);
    if (Math.abs(lat) > 75) continue;
    const lng = ((g * i * 180) / Math.PI) % 360;
    out.push({ id: out.length + 1, lat, lng: lng > 180 ? lng - 360 : lng });
  }
  return out;
}
const onSphere = (lat: number, lng: number) => { const phi = ((90 - lat) * Math.PI) / 180, th = ((lng + 180) * Math.PI) / 180; return new THREE.Vector3(-Math.sin(phi) * Math.cos(th), Math.cos(phi), Math.sin(phi) * Math.sin(th)); };
/** Turns the planet so that this plot is on top, and gives every other plot its place around it. */
export function around(home: Plot, all: Plot[]) {
  const turn = new THREE.Quaternion().setFromUnitVectors(onSphere(home.lat, home.lng), new THREE.Vector3(0, 1, 0)), up = new THREE.Vector3(0, 1, 0);
  const places = all.map((p) => { const n = onSphere(p.lat, p.lng).applyQuaternion(turn); return { id: p.id, at: n.clone().multiplyScalar(RADIUS).add(new THREE.Vector3(0, -RADIUS, 0)), turn: new THREE.Quaternion().setFromUnitVectors(up, n) }; });
  return { turn, places };
}

// ── Ground ────────────────────────────────────────────────────────────────

function noise2(seed: number) {
  const rnd = random(seed), g = Array.from({ length: 256 }, () => rnd()), at = (x: number, y: number) => g[(((x * 73) ^ (y * 151)) & 255)], s = (t: number) => t * t * (3 - 2 * t);
  return (x: number, y: number) => { const i = Math.floor(x), j = Math.floor(y), u = s(x - i), v = s(y - j); return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v; };
}
const n = noise2(4);
const ridged = (x: number, y: number) => { let v = 0, a = 0.5, f = 1; for (let i = 0; i < 5; i++) { v += a * (1 - Math.abs(n(x * f, y * f) * 2 - 1)); a *= 0.5; f *= 2.1; } return v; };
const step = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const MINE_CELL = 5;
const [mx, mz] = cell(MINE_CELL), pit = { x: mx + PIT.x, z: mz + PIT.z };
export const drop = (x: number, z: number) => (x * x + z * z) / (2 * RADIUS);

/** Flat inside the plot, hills and cliffs outside it, and flat again on neighbouring settlements. */
function height(x: number, z: number, flats: THREE.Vector3[]): number {
  if (Math.hypot(x - pit.x, z - pit.z) < PIT.r + 0.5) return -6;
  const d = Math.max(Math.abs(x), Math.abs(z)), r = Math.hypot(x, z);
  let k = step(HALF + 1.5, HALF + 34, d);
  for (const f of flats) k *= step(HALF * 1.45, HALF * 2.4, Math.hypot(x - f.x, z - f.z));
  const hills = Math.pow(ridged(x * 0.011 + 3, z * 0.011 + 7), 2.4) * 40 + (n(x * 0.09, z * 0.09) - 0.5) * 2.6;
  return -drop(x, z) + 0.02 + hills * k * (1 - step(250, 400, r)) + (d > HALF ? (n(x * 0.3, z * 0.3) - 0.5) * 0.5 : 0);
}
export const REACH = 430;
export function ground(rock: THREE.MeshStandardMaterial, flats: THREE.Vector3[], cells = 200) {
  const v = (cells + 1) ** 2, p = new Float32Array(v * 3), c = new Float32Array(v * 4), uv = new Float32Array(v * 2), index: number[] = [], warp = (u: number) => REACH * (0.2 * u + 0.8 * u * u * u);
  const low = new THREE.Color("#7d5a40"), high = new THREE.Color("#c39a72"), dust = new THREE.Color("#a07a58"), t = new THREE.Color();
  for (let j = 0, i = 0; j <= cells; j++) for (let k = 0; k <= cells; k++, i++) {
    const x = warp((k / cells) * 2 - 1), z = warp((j / cells) * 2 - 1), y = height(x, z, flats), r = Math.hypot(x, z), up = y + drop(x, z);
    p.set([x, y, z], i * 3); uv.set([x / 13, z / 13], i * 2);
    t.copy(low).lerp(high, step(0, 20, up) * 0.8 + n(x * 0.04, z * 0.04) * 0.25).lerp(dust, up < 1 ? 0.7 : 0);
    const tone = 0.82 + n(x * 0.21 + 9, z * 0.21) * 0.36;
    c.set([t.r * tone, t.g * tone, t.b * tone, 1 - step(REACH * 0.62, REACH * 0.98, r)], i * 4);
    if (k < cells && j < cells) index.push(i, i + cells + 1, i + 1, i + 1, i + cells + 1, i + cells + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(p, 3)); g.setAttribute("color", new THREE.BufferAttribute(c, 4)); g.setAttribute("uv", new THREE.BufferAttribute(uv, 2)); g.setIndex(index); g.computeVertexNormals();
  const m = rock.clone(); m.color.set("#ffffff"); m.transparent = true; m.normalScale = new THREE.Vector2(1.5, 1.5);
  const mesh = new THREE.Mesh(g, m); mesh.receiveShadow = true;
  // The pit: benches cut into the rock, each with its own haul road.
  const steps: THREE.Vector2[] = [new THREE.Vector2(PIT.r + 1.7, 0.04), new THREE.Vector2(PIT.r, 0.12)];
  for (let i = 0; i < 4; i++) { const r = PIT.r - i * 1.05, y = -(i + 1) * (PIT.depth / 4); steps.push(new THREE.Vector2(r - 0.22, y), new THREE.Vector2(r - 1.05, y - 0.02)); }
  steps.push(new THREE.Vector2(0.02, -PIT.depth));
  const pg = new THREE.LatheGeometry(steps.reverse(), 40).toNonIndexed(); pg.computeVertexNormals();
  pg.setAttribute("color", new THREE.BufferAttribute(new Float32Array(pg.attributes.position.count * 3).map((_, i) => [0.62, 0.42, 0.29][i % 3] * (0.75 + 0.3 * random(i / 9 | 0)())), 3));
  const pm = rock.clone(); pm.color.set("#ffffff"); pm.side = THREE.DoubleSide;
  const hole = new THREE.Mesh(pg, pm); hole.position.set(pit.x, 0, pit.z); hole.receiveShadow = true; mesh.add(hole);
  return mesh;
}

// ── Planet and sky ────────────────────────────────────────────────────────

export function planet(texture: THREE.Texture, turn: THREE.Quaternion) {
  const group = new THREE.Group(); group.position.y = -RADIUS;
  const body = new THREE.Mesh(new THREE.SphereGeometry(RADIUS - 0.6, 160, 96), new THREE.MeshStandardMaterial({ map: texture, roughness: 0.95, metalness: 0 }));
  body.quaternion.copy(turn);
  const air = new THREE.Mesh(new THREE.SphereGeometry(RADIUS * 1.035, 96, 64), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.BackSide, blending: THREE.AdditiveBlending, uniforms: { sun: { value: new THREE.Vector3(0, 1, 0) }, power: { value: 1 } },
    vertexShader: "varying vec3 vN; varying vec3 vV; void main(){ vec4 w = modelMatrix*vec4(position,1.); vN = normalize(mat3(modelMatrix)*normal); vV = normalize(cameraPosition-w.xyz); gl_Position = projectionMatrix*viewMatrix*w; }",
    fragmentShader: "varying vec3 vN; varying vec3 vV; uniform vec3 sun; uniform float power; void main(){ float rim = pow(clamp(-dot(vN,vV)*3.6,0.,1.),2.2); float lit = clamp(dot(vN,sun)*.75+.35,0.04,1.); gl_FragColor = vec4(mix(vec3(1.,.45,.2),vec3(.35,.68,1.),clamp(dot(vN,sun)*2.+.3,0.,1.))*rim*lit*power,1.);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n }",
  }));
  group.add(body, air);
  return { group, body, air: air.material as THREE.ShaderMaterial };
}

export function sky() {
  const m = new THREE.ShaderMaterial({
    // Not "transparent" for three.js, so that it is drawn first, behind everything.
    side: THREE.BackSide, transparent: false, depthWrite: false, depthTest: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: { sun: { value: new THREE.Vector3(0, 0.3, 1) }, horizon: { value: new THREE.Color() }, zenith: { value: new THREE.Color() }, glow: { value: new THREE.Color() }, alpha: { value: 1 } },
    vertexShader: "varying vec3 d; void main(){ d = normalize(position); gl_Position = projectionMatrix*viewMatrix*vec4(cameraPosition+position,1.); }",
    fragmentShader: "varying vec3 d; uniform vec3 sun,horizon,zenith,glow; uniform float alpha; void main(){ vec3 v = normalize(d); float h = clamp(v.y+.03,0.,1.); float s = max(dot(v,sun),0.); vec3 c = mix(horizon,zenith,pow(h,.42)); c += glow*(pow(s,6.)*.35+pow(s,60.)*.6+smoothstep(.9994,.9998,s)*6.); c += horizon*.35*exp(-h*14.); float a = alpha*(1.-smoothstep(.1,1.,h)*.25); gl_FragColor = vec4(c,1.);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\ngl_FragColor *= a; }",
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(3000, 48, 32), m); mesh.frustumCulled = false; mesh.renderOrder = -5;
  return { mesh, m };
}
export function stars() {
  const rnd = random(12), p = new Float32Array(2600 * 3), c = new Float32Array(2600 * 3), v = new THREE.Vector3();
  for (let i = 0; i < 2600; i++) { v.set(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize().multiplyScalar(8000); p.set(v.toArray(), i * 3); const k = 0.25 + rnd() ** 4 * 1.1, w = rnd(); c.set([k * (w > 0.7 ? 1 : 0.8), k * 0.88, k * (w < 0.4 ? 1.1 : 0.85)], i * 3); }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(p, 3)); g.setAttribute("color", new THREE.BufferAttribute(c, 3));
  const s = new THREE.Points(g, new THREE.PointsMaterial({ size: 1.9, sizeAttenuation: false, vertexColors: true, depthWrite: false, fog: false })); s.frustumCulled = false; s.renderOrder = -6; return s;
}

/** Steam from the cooling towers: one draw for all of it, moved by the graphics card. */
export function steam(from: { at: THREE.Vector3; size: number }[], each = 26) {
  const total = Math.max(1, from.length * each), p = new Float32Array(total * 3), a = new Float32Array(total * 3), rnd = random(3);
  from.forEach((f, i) => { for (let k = 0; k < each; k++) { p.set(f.at.toArray(), (i * each + k) * 3); a.set([k / each, rnd(), f.size], (i * each + k) * 3); } });
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(p, 3)); g.setAttribute("a", new THREE.BufferAttribute(a, 3));
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { t: { value: 0 }, colour: { value: new THREE.Color("#cfd6dc") }, scale: { value: 600 }, far: { value: 1 } },
    vertexShader: "attribute vec3 a; uniform float t,scale; varying float k; varying float r; void main(){ k = fract(a.x+t*.055); r = a.y; vec3 p = position; float sp = a.z*(.35+k*1.9); p.y += k*11.*a.z; p.x += k*k*6.+sin(r*40.+t*.5)*sp*.35; p.z += cos(r*31.+t*.4)*sp*.35; vec4 e = modelViewMatrix*vec4(p,1.); gl_Position = projectionMatrix*e; gl_PointSize = clamp(sp*2.4*scale/-e.z,0.,420.); }",
    fragmentShader: "uniform vec3 colour; uniform float far; varying float k; varying float r; void main(){ vec2 q = gl_PointCoord-.5; float d = length(q)*2.; float s = sin(q.x*9.+r*20.)*sin(q.y*8.+r*13.)*.12; float al = smoothstep(1.,.15,d+s)*smoothstep(0.,.12,k)*(1.-k)*(1.-k)*.34*far; gl_FragColor = vec4(colour*(1.05-d*.25),al);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n }",
  });
  const pts = new THREE.Points(g, m); pts.frustumCulled = false; pts.renderOrder = 5;
  return { pts, m };
}

export { surroundings } from "@/lib/living/light";
