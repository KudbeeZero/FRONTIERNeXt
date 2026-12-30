/**
 * Movement in a settlement that is being visited: haulers on the road, a patrol, cargo drones, people on foot and steam. It is
 * decoration and carries no facts: nothing here means that goods, soldiers or raids are under way. Each part appears only where
 * its building really stands, and all of it is off with reduced motion, the calm map or the low graphics settings.
 */
import * as THREE from "three";
import type { BuildingType } from "@shared/territory";
import { BASE_RENDER_ORDER } from "@/lib/globe/globeConstants";
import { block, box, cut, lathe, ngon, Parts, prism, random, ring, tube, type Mat } from "./kit";
import { bend, type Land } from "./land";
import { FIT, PAD, PLATE, SEAT, type Drawn } from "./settlement";

export function hauler(): Parts {
  const p = new Parts(31);
  p.add("dark", box(0.62, 0.16, 1.7, 0.03), { p: [0, 0.2, 0] }).add("hull", block(cut(0.62, 0.5, 0.08), 0.46, [0.86, 0.7], 0.04), { p: [0, 0.34, 0.58] }).add("window", box(0.5, 0.15, 0.04), { p: [0, 0.52, 0.8], r: [-0.3, 0, 0] });
  p.add("paint", box(0.64, 0.5, 1.02, 0.03), { p: [0, 0.36, -0.28] }).add("dark", box(0.66, 0.05, 0.06), { p: [0, 0.6, -0.28] });
  for (const x of [-0.31, 0.31]) for (const z of [-0.6, -0.15, 0.55]) p.add("dark", tube(0.17, 0.17, 0.14, 10).rotateZ(Math.PI / 2), { p: [x + 0.07, 0.17, z] });
  for (const x of [-0.2, 0.2]) p.add("lamp", box(0.1, 0.06, 0.04), { p: [x, 0.36, 0.85] });
  return p;
}
export function rover(): Parts {
  const p = new Parts(32);
  p.add("hull", block([[-0.36, -0.75], [0.36, -0.75], [0.3, 0.85], [-0.3, 0.85]], 0.34, [0.8, 0.84], 0.05), { p: [0, 0.18, 0] }).add("paint", box(0.5, 0.05, 0.34), { p: [0, 0.52, -0.38] }).add("dark", prism(0.2, 0.16, 0.16, 8), { p: [0, 0.52, -0.02] }).add("dark", box(0.06, 0.06, 0.7), { p: [0, 0.6, 0.34] }).add("window", box(0.4, 0.1, 0.03), { p: [0, 0.36, 0.72], r: [-0.4, 0, 0] });
  for (const x of [-0.36, 0.36]) for (const z of [-0.52, 0.5]) p.add("dark", tube(0.21, 0.21, 0.16, 10).rotateZ(Math.PI / 2), { p: [x + 0.08, 0.21, z] });
  for (const x of [-0.18, 0.18]) p.add("lamp", box(0.09, 0.05, 0.03), { p: [x, 0.3, 0.86] });
  return p;
}
export function drone(): Parts {
  const p = new Parts(33);
  p.add("hull", block(ngon(6, 0.34), 0.18, 0.7, 0.03), { p: [0, 0.3, 0] }).add("paint", box(0.42, 0.3, 0.42, 0.03), { p: [0, -0.06, 0] }).add("glow", box(0.12, 0.05, 0.03), { p: [0, 0.36, 0.3] });
  for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) p.add("metal", box(0.05, 0.05, 0.62), { p: [x * 0.22, 0.38, z * 0.22], r: [0, (x * z * Math.PI) / 4, 0] }).add("dark", ring(0.22, 0.03, 18), { p: [x * 0.42, 0.42, z * 0.42], r: [Math.PI / 2, 0, 0] });
  return p;
}
/** A small transport that comes down on the pad, waits and leaves again. */
export function shuttle(): Parts {
  const p = new Parts(35);
  p.add("hull", block([[-0.62, -1.7], [0.62, -1.7], [0.7, 0.7], [0.34, 1.9], [-0.34, 1.9], [-0.7, 0.7]], 0.72, [0.7, 0.86], 0.07), { p: [0, 0.42, 0] }).add("window", box(0.52, 0.22, 0.3), { p: [0, 0.86, 1.2], r: [0.5, 0, 0] }).add("paint", box(0.3, 0.06, 2.1), { p: [0, 1.12, -0.5] });
  for (const s of [-1, 1]) { p.add("hull", block([[0, -0.7], [1.5, -1], [1.5, -0.2], [0, 0.6]].map(([x, z]) => [x * s, z] as [number, number]).sort(() => 0), 0.12, 0.92, 0.02), { p: [0.5 * s, 0.72, -0.1] }).add("dark", tube(0.34, 0.4, 0.86, 14), { p: [1.85 * s, 0.36, -0.6] }).add("glow", ring(0.3, 0.05, 20), { p: [1.85 * s, 0.38, -0.6], r: [Math.PI / 2, 0, 0] }); p.add("paint", box(0.07, 0.8, 0.6), { p: [0.5 * s, 1, -1.5], r: [0, 0, -0.3 * s] }); }
  for (const [x, z] of [[0, 1.1], [0.45, -1.1], [-0.45, -1.1]]) p.add("dark", tube(0.05, 0.05, 0.46, 6), { p: [x, 0, z] });
  return p;
}
/** Height above the pad and distance from it over one visit of 64 seconds. It never appears or vanishes near the settlement. */
export function visitAt(t: number): { high: number; off: number; shown: boolean } {
  const c = ((t % 64) + 64) % 64, ease = (k: number) => k * k * (3 - 2 * k); if (c > 56) return { high: 60, off: 190, shown: false };
  const k = c < 14 ? 1 - c / 14 : c > 42 ? (c - 42) / 14 : 0; return { high: 46 * ease(Math.min(1, k * 1.25)), off: 190 * Math.max(0, k - 0.22) ** 1.6 / 0.78 ** 1.6, shown: true };
}
/** About 1.8 m tall. */
export function person(): THREE.BufferGeometry { return new Parts(34).add("dark", box(0.13, 0.27, 0.09)).add("paint", box(0.19, 0.24, 0.11, 0.02), { p: [0, 0.26, 0] }).add("hull", lathe([[0, 0.5], [0.07, 0.53], [0.075, 0.6], [0, 0.66]], 8)).bakeFar({ hull: "#dfe3e6", dark: "#33383e", paint: "#e08a2e", metal: "#888", concrete: "#888", rock: "#888", glass: "#fff", window: "#fff", glow: "#fff", hot: "#fff", plant: "#fff", lamp: "#fff" }, 1); }

/** The way round, the way out along the road and the way back; `t` in building units along it. */
export function haulRoute(land: Land) {
  const lane = 0.5, out: THREE.Vector3[] = [], last = Math.min(land.roadEnd - 8, 150), at = (x: number, z: number) => new THREE.Vector3(x, Math.hypot(x, z) < PLATE ? 0.27 : bend(Math.hypot(x, z)) + land.height(x, z) + 0.15, z);
  for (let i = 0; i <= 40; i++) { const a = 0.14 + (i / 40) * (Math.PI * 2 - 0.28); out.push(at(Math.sin(a) * 9.55, Math.cos(a) * 9.55)); }
  for (let z = 11; z < last; z += 2.5) out.push(at(land.roadX(z) - lane, z));
  for (let i = 1; i < 6; i++) { const a = (i / 6) * Math.PI; out.push(at(land.roadX(last) - lane * Math.cos(a), last + Math.sin(a) * 1.4)); }
  for (let z = last; z > 11; z -= 2.5) out.push(at(land.roadX(z) + lane, z));
  return route(out);
}
export function route(points: THREE.Vector3[]) {
  const ends = [0]; for (let i = 0; i < points.length; i++) ends.push(ends[i] + points[i].distanceTo(points[(i + 1) % points.length]));
  const length = ends[points.length];
  return { length, at(d: number, into: THREE.Vector3) { const s = ((d % length) + length) % length; let a = 0, b = points.length; while (b - a > 1) { const m = (a + b) >> 1; if (ends[m] <= s) a = m; else b = m; } return into.lerpVectors(points[a], points[(a + 1) % points.length], (s - ends[a]) / (ends[a + 1] - ends[a] || 1)); } };
}

let puff: THREE.Texture | null = null;
function puffPicture() {
  if (puff || typeof document === "undefined") return puff;
  const el = document.createElement("canvas"); el.width = el.height = 64; const c = el.getContext("2d")!, g = c.createRadialGradient(32, 32, 2, 32, 32, 31); g.addColorStop(0, "rgba(255,255,255,.85)"); g.addColorStop(0.5, "rgba(255,255,255,.32)"); g.addColorStop(1, "rgba(255,255,255,0)"); c.fillStyle = g; c.fillRect(0, 0, 64, 64);
  return (puff = new THREE.CanvasTexture(el));
}
interface Mover { o: THREE.Object3D; go: (o: THREE.Object3D, t: number) => void }
const ahead = new THREE.Vector3(), here = new THREE.Vector3();

export class Life {
  readonly group = new THREE.Group();
  private movers: Mover[] = []; private own: { dispose(): void }[] = []; private people: THREE.InstancedMesh | null = null; private walks: { r: ReturnType<typeof route>; speed: number; from: number }[] = []; private steam: { s: THREE.Sprite; from: THREE.Vector3; at: number; dark: boolean }[] = [];
  constructor(built: readonly Drawn[], land: Land, look: Record<Mat, THREE.Material>, seed: number, stacks: readonly { type: BuildingType; at: readonly [number, number, number] }[] = []) {
    const has = new Map(built.map((b) => [b.type, b.level])), rnd = random(seed), haul = haulRoute(land), hq = has.get("headquarters") ?? 0;
    const model = (make: () => Parts, n: number) => { const g = make().bake(false); this.own.push(...g.values()); return Array.from({ length: n }, () => { const o = new THREE.Group(); for (const [mat, x] of g) { const m = new THREE.Mesh(x, look[mat]); m.renderOrder = BASE_RENDER_ORDER; m.raycast = () => {}; o.add(m); } this.group.add(o); return o; }); };
    const drive = (r: ReturnType<typeof route>, from: number, speed: number) => (o: THREE.Object3D, t: number) => { r.at(from + t * speed, o.position); r.at(from + t * speed + 1.1, ahead); ahead.sub(o.position); o.rotation.set(-Math.asin(ahead.y / (ahead.length() || 1)), Math.atan2(ahead.x, ahead.z), 0, "YXZ"); };
    const trucks = has.has("warehouse") || has.has("mine") ? 1 + hq : 0;
    model(hauler, trucks).forEach((o, i) => this.movers.push({ o, go: drive(haul, (i / trucks) * haul.length, 2.6) }));
    // The patrol follows the outside of the wall where the ground allows it.
    if (hq >= 2) { const round = route(Array.from({ length: 72 }, (_, i) => { const a = (i / 72) * Math.PI * 2, x = Math.sin(a) * (PLATE - 1.75), z = Math.cos(a) * (PLATE - 1.75); return new THREE.Vector3(x, 0.2, z); })); model(rover, hq - 1).forEach((o, i) => this.movers.push({ o, go: drive(round, i * round.length * 0.47, 1.7) })); }
    if (hq) model(shuttle, 1).forEach((o) => this.movers.push({ o, go: (d, t) => { const v = visitAt(t + seed % 9), out = (72 * Math.PI) / 180; d.visible = v.shown; d.position.set(PAD.x + Math.sin(out) * v.off, 0.46 + v.high, PAD.z + Math.cos(out) * v.off); d.rotation.set(v.off > 1 ? 0.06 : 0, out + Math.PI, 0); } }));
    // Light runs from the power plant along the pipes to whatever stands: only where there is a plant to send it.
    if (has.has("power_plant")) {
      const angle = (x: BuildingType) => (Math.atan2(SEAT[x].x, SEAT[x].z) + Math.PI * 2) % (Math.PI * 2), from = angle("power_plant"), to = built.map((b) => b.type).filter((x) => x !== "headquarters" && x !== "power_plant");
      const bead = () => new Parts(36).add("glow", box(0.62, 0.1, 0.1, 0.03));
      model(bead, to.length * 3).forEach((o, i) => { const end = angle(to[i % to.length]), span = end - from; this.movers.push({ o, go: (d, t) => { const k = (t * (0.9 / Math.abs(span)) * 0.5 + i / (to.length * 3)) % 1, a = from + span * k; d.position.set(Math.sin(a) * 11.1, 0.5, Math.cos(a) * 11.1); d.rotation.y = a; } }); });
    }
    const stops = (["mine", "warehouse", "farm", "power_plant", "research_facility"] as BuildingType[]).filter((x) => has.has(x));
    if (stops.length >= 2) model(drone, Math.min(4, stops.length)).forEach((o, i) => {
      const a = SEAT[stops[i % stops.length]], b = SEAT[stops[(i + 1 + (i % 2)) % stops.length]], high = 7.5 + i * 1.3, off = i * 4.1;
      this.movers.push({ o, go: (d, t) => { const c = ((t + off) % 26) / 26, there = c < 0.5, k = (c % 0.5) * 2, u = Math.min(1, Math.max(0, (k - 0.22) / 0.56)), s = u * u * (3 - 2 * u), up = Math.min(1, Math.min(k, 1 - k) / 0.22), e = up * up * (3 - 2 * up), p = there ? s : 1 - s; d.position.set(a.x + 3.4 + (b.x - a.x) * p, 0.55 + e * high + Math.sin(t * 2 + i) * 0.05, a.z + 3.4 + (b.z - a.z) * p); d.rotation.set(0.1 * e, Math.atan2(b.x - a.x, b.z - a.z) + (there ? 0 : Math.PI), 0); } });
    });
    if (built.length > 1) {
      const n = 6 + built.length * 2, g = person(); this.own.push(g); const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, transparent: true }); this.own.push(m);
      this.people = new THREE.InstancedMesh(g, m, n); this.people.renderOrder = BASE_RENDER_ORDER; this.people.raycast = () => {}; this.people.frustumCulled = false; this.group.add(this.people);
      for (let i = 0; i < n; i++) { const s = SEAT[built[i % built.length].type], r = built[i % built.length].type === "headquarters" ? 7.6 : 5.6, a = rnd() * 6.3, w = 0.7 + rnd() * 1.4, pts = [0, 1, 2, 3].map((k) => new THREE.Vector3(s.x + Math.sin(a + k * w * 0.4) * r * (k === 2 ? 0.94 : 1), 0.22, s.z + Math.cos(a + k * w * 0.4) * r)); this.walks.push({ r: route([...pts, ...pts.slice(1, 3).reverse()]), speed: 0.28 + rnd() * 0.2, from: rnd() * 40 }); }
    }
    const vent = (type: BuildingType, x: number, y: number, z: number, n: number, dark: boolean) => { const s = SEAT[type], v = new THREE.Vector3(x, y, z).multiplyScalar(FIT).applyAxisAngle(new THREE.Vector3(0, 1, 0), s.turn).add(new THREE.Vector3(s.x, 0.15, s.z)); for (let i = 0; i < n; i++) { const mat = new THREE.SpriteMaterial({ map: puffPicture(), color: dark ? "#8d7660" : "#e9eef0", transparent: true, depthWrite: false, opacity: 0 }); this.own.push(mat); const sp = new THREE.Sprite(mat); sp.renderOrder = BASE_RENDER_ORDER + 1; sp.raycast = () => {}; this.group.add(sp); this.steam.push({ s: sp, from: v, at: i / n, dark }); } };
    for (const s of stacks) vent(s.type, ...s.at, 9, false);
    if (has.has("mine")) vent("mine", 1.6, 0.6, -2.4, 5, true);
  }
  step(t: number) {
    for (const m of this.movers) m.go(m.o, t);
    if (this.people) { const o = new THREE.Object3D(); this.walks.forEach((w, i) => { w.r.at(w.from + t * w.speed, here); w.r.at(w.from + t * w.speed + 0.2, ahead); o.position.copy(here); o.rotation.y = Math.atan2(ahead.x - here.x, ahead.z - here.z); o.position.y += Math.abs(Math.sin(t * 6 * w.speed * 4 + i)) * 0.018; o.updateMatrix(); this.people!.setMatrixAt(i, o.matrix); }); this.people.instanceMatrix.needsUpdate = true; }
    for (const p of this.steam) { const k = (t * (p.dark ? 0.09 : 0.075) + p.at) % 1; p.s.position.set(p.from.x + k * k * 3.2, p.from.y + k * (p.dark ? 1.6 : 7), p.from.z - k * 1.1); p.s.scale.setScalar((p.dark ? 0.8 : 1.2) + k * (p.dark ? 2.4 : 4.2)); (p.s.material as THREE.SpriteMaterial).opacity = Math.min(1, k * 7) * (1 - k) * (p.dark ? 0.26 : 0.5); }
  }
  dispose() { this.group.removeFromParent(); this.people?.dispose(); this.own.forEach((x) => x.dispose()); this.own = []; this.movers = []; this.steam = []; }
}
