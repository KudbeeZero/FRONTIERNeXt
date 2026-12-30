/** Puts the settlement on the planet, flies the camera, and measures. No part of it talks to the game: every value on screen is synthetic or worked out by shared rules. */
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { headquarters, MODELS, type Kind, type Model } from "@/lib/living/buildings";
import { beam, block, box, cut, materials, Parts, prism, type Mat, type P3 } from "@/lib/living/kit";
import { around, cell, CELL, drop, ground, HALF, planet, plots, RADIUS, sky, stars, steam, surroundings } from "./world";

export const LAYOUT: Kind[] = ["research_facility", "academy", "power_plant", "farm", "headquarters", "mine", "warehouse", "armory", "defence"];
export type View = "orbit" | "region" | "territory" | "settlement" | "building";
export type Quality = "high" | "balanced" | "low";
export type Hour = "day" | "dusk" | "night";
const QUALITY = { high: { ratio: 1.5, bloom: true, shadow: 2048, every: 2, lights: 6, near: 3, tex: 1024, cells: 200 }, balanced: { ratio: 1, bloom: true, shadow: 1024, every: 4, lights: 3, near: 1, tex: 1024, cells: 160 }, low: { ratio: 0.8, bloom: false, shadow: 0, every: 0, lights: 0, near: 1, tex: 512, cells: 110 } } as const;
const HOURS: Record<Hour, { sun: P3; colour: string; power: number; ambient: number; horizon: string; zenith: string; glow: string; fog: string; night: number; env: Omit<Parameters<typeof surroundings>[1], "at">; exposure: number }> = {
  day: { sun: [0.55, 0.62, 0.55], colour: "#fff1dc", power: 3.4, ambient: 0.75, horizon: "#c9b39a", zenith: "#4d7ea8", glow: "#ffe9c4", fog: "#bfae9a", night: 0, exposure: 0.92, env: { sky: "#7fa6c8", horizon: "#d9c8b0", ground: "#6d4f3a", sun: "#fff0d8", power: 12 } },
  dusk: { sun: [0.72, 0.21, 0.52], colour: "#ffb070", power: 3.9, ambient: 0.5, horizon: "#d9854f", zenith: "#2b3a5e", glow: "#ffb066", fog: "#a8704f", night: 0.55, exposure: 1, env: { sky: "#3d5480", horizon: "#d08a5a", ground: "#4a3022", sun: "#ffb878", power: 14 } },
  night: { sun: [-0.45, 0.55, 0.35], colour: "#7f9fd8", power: 0.95, ambient: 0.3, horizon: "#1c2a40", zenith: "#060a16", glow: "#23365a", fog: "#141d2c", night: 1, exposure: 1.15, env: { sky: "#16233c", horizon: "#2b3b55", ground: "#0c0d12", sun: "#8fb0e6", power: 3 } },
};
interface Pose { at: THREE.Vector3; dist: number; yaw: number; pitch: number }
interface Placed { kind: Kind; group: THREE.Group; movers: { o: THREE.Object3D; move: Model["movers"][number]["move"] }[]; model: Model; rise: number }

export async function showcase(canvas: HTMLCanvasElement, options: { planet: string; settlements?: number; quality?: Quality; plot?: number; onPick?: (i: number) => void }) {
  const begun = performance.now(), quality = options.quality ?? "balanced", Q = QUALITY[quality];
  const gl = new THREE.WebGLRenderer({ canvas, antialias: !Q.bloom, powerPreference: "high-performance" });
  gl.toneMapping = THREE.ACESFilmicToneMapping; gl.shadowMap.enabled = Q.shadow > 0; gl.shadowMap.type = THREE.PCFSoftShadowMap; gl.shadowMap.autoUpdate = false; gl.info.autoReset = false;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(42, 1, 0.2, 12_000), mats = materials(Q.tex);
  scene.fog = new THREE.FogExp2("#a8704f", 0.0018);

  // The planet, with every plot of the game in its true place.
  const all = plots(), home = all[(options.plot ?? 8128) - 1], { turn, places } = around(home, all);
  const map = await new THREE.TextureLoader().loadAsync(options.planet); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8;
  const world = planet(map, turn), dome = sky(), night = stars(); scene.add(night, dome.mesh, world.group);
  const near = places.filter((p) => p.at.lengthSq() > 1).sort((a, b) => a.at.lengthSq() - b.at.lengthSq()), others: typeof near = [];
  // Settled neighbours keep open country between them: a plot is wider than the gap to its nearest neighbour.
  for (const p of near) { if (others.length >= (options.settlements ?? 7) - 1) break; if (p.at.length() > 104 && others.every((o) => o.at.distanceTo(p.at) > 92)) others.push(p); }
  const land = ground(mats.rock, others.map((p) => p.at), Q.cells); scene.add(land);

  // Markers of all plots, for the view from space.
  const dots = new THREE.InstancedMesh(new THREE.CircleGeometry(HALF * 0.26, 6).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.3, depthWrite: false, fog: false }), near.length);
  const m4 = new THREE.Matrix4(), one = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0), taken = new Set(others.map((o) => o.id)), tint = new THREE.Color();
  near.forEach((p, i) => { dots.setMatrixAt(i, m4.compose(p.at.clone().addScaledVector(up.clone().applyQuaternion(p.turn), 3), p.turn, one)); dots.setColorAt(i, tint.set(taken.has(p.id) ? "#ffb45e" : "#c4d6e6")); });
  dots.frustumCulled = false; scene.add(dots);
  // Where settlements stand, seen from space.
  const beacons = new THREE.Points(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 6, 0), ...others.map((o) => o.at.clone().addScaledVector(up.clone().applyQuaternion(o.turn), 6))]), new THREE.PointsMaterial({ color: new THREE.Color("#ffc070").multiplyScalar(3), size: 5, sizeAttenuation: false, transparent: true, fog: false, depthWrite: false })); beacons.frustumCulled = false; scene.add(beacons);

  // ── The settlement ──
  const settlement = new THREE.Group(); scene.add(settlement);
  const placed: Placed[] = [], picks: THREE.Mesh[] = [], pickMat = new THREE.MeshBasicMaterial({ visible: false });
  const toMeshes = (parts: Map<Mat, THREE.BufferGeometry>, into: THREE.Object3D) => { for (const [mat, g] of parts) { const mesh = new THREE.Mesh(g, mats[mat]); mesh.castShadow = !["glass", "glow", "lamp", "hot", "window"].includes(mat); mesh.receiveShadow = mat !== "glass"; into.add(mesh); } };
  function stand(kind: Kind, model: Model, i: number, rise = 1): Placed {
    const group = new THREE.Group(), [x, z] = cell(i); group.position.set(x, 0, z);
    toMeshes(model.still.bake(), group);
    const movers = model.movers.map((m) => { const o = new THREE.Group(); o.position.set(...m.at); if (m.turn) o.rotation.set(...m.turn); toMeshes(m.parts.bake(), o); group.add(o); return { o, move: m.move }; });
    settlement.add(group);
    return { kind, group, movers, model, rise };
  }
  let hq: 1 | 2 | 3 = 3;
  const pause = () => new Promise((r) => setTimeout(r));
  for (const [i, kind] of LAYOUT.entries()) {
    placed.push(stand(kind, kind === "headquarters" ? headquarters(hq) : MODELS[kind](), i));
    const pick = new THREE.Mesh(new THREE.BoxGeometry(18, placed[i].model.height, 18), pickMat); pick.position.set(cell(i)[0], placed[i].model.height / 2, cell(i)[1]); pick.userData.i = i; scene.add(pick); picks.push(pick);
    await pause();
  }

  // Roads, lamps, energy lines and the boundary, exactly on the plot's edges.
  const net = new Parts(71), R = [-CELL / 2, CELL / 2];
  for (const r of R) { net.add("dark", box(HALF * 2, 0.12, 2.2), { p: [0, 0.02, r] }).add("dark", box(2.2, 0.12, HALF * 2), { p: [r, 0.025, 0] }); for (let k = -HALF + 1; k < HALF; k += 2.4) { if (Math.abs(Math.abs(k) - CELL / 2) < 1.6) continue; net.add("lamp", box(0.8, 0.02, 0.06), { p: [k, 0.145, r] }).add("lamp", box(0.06, 0.02, 0.8), { p: [r, 0.15, k] }); } }
  for (const a of R) for (const b of R) { for (const [dx, dz] of [[1.5, 1.5], [-1.5, 1.5], [1.5, -1.5], [-1.5, -1.5]]) net.add("metal", beam([a + dx, 0, b + dz], [a + dx, 2.3, b + dz], 0.08)).add("lamp", box(0.34, 0.09, 0.34), { p: [a + dx * 0.9, 2.3, b + dz * 0.9] }); }
  for (const s of [-1, 1]) for (const swap of [false, true]) for (let k = -HALF + 2.5; k <= HALF - 2.5; k += 5) {
    if (Math.abs(Math.abs(k) - CELL / 2) < 2.6) continue;
    const p: P3 = swap ? [s * HALF, 0, k] : [k, 0, s * HALF], r: P3 = swap ? [0, Math.PI / 2, 0] : [0, 0, 0];
    net.add("hull", block(cut(4.6, 0.7, 0.12), 0.95, [1, 0.55], 0.06), { p, r }).add("glow", box(4.4, 0.05, 0.05), { p: [p[0], 0.97, p[2]], r });
  }
  for (const x of [-1, 1]) for (const z of [-1, 1]) net.add("dark", prism(0.9, 0.55, 2.6, 6), { p: [x * HALF, 0, z * HALF] }).add("glow", prism(0.3, 0.12, 0.9, 6), { p: [x * HALF, 2.6, z * HALF] });
  // Energy from the power plant runs along the roads to every subplot.
  const line = (pts: P3[]) => { for (let i = 0; i + 1 < pts.length; i++) net.add("dark", beam([pts[i][0], 0.17, pts[i][2]], [pts[i + 1][0], 0.17, pts[i + 1][2]], 0.34, 0.16)).add("glow", beam([pts[i][0], 0.27, pts[i][2]], [pts[i + 1][0], 0.27, pts[i + 1][2]], 0.05)); };
  line([[10.9, 0, -11.2], [10.9, 0, 11.2], [-10.9, 0, 11.2], [-10.9, 0, -11.2], [10.9, 0, -11.2]]); line([[12.5, 0, -12.6], [10.9, 0, -11.2]]);
  toMeshes(net.bake(), settlement);

  // Haulers and couriers keep to the right-hand lane of the ring road.
  const car = new Parts(72); car.armoured(cut(0.8, 1.7, 0.18), 0.55, 0.85, { y: 0.16, rows: 1, size: 0.6, thick: 0.04, mat: "paint" }).add("dark", box(0.86, 0.3, 1.5, 0.08), { p: [0, 0.03, 0] }).add("lamp", box(0.6, 0.08, 0.05), { p: [0, 0.32, 0.87] }).add("hot", box(0.6, 0.06, 0.05), { p: [0, 0.34, -0.87] });
  const CARS = 9, cars = [...car.bake()].map(([mat, g]) => { const im = new THREE.InstancedMesh(g, mats[mat], CARS); im.castShadow = mat === "paint"; im.frustumCulled = false; settlement.add(im); return im; });
  const loop = (t: number): [number, number, number] => { const s = CELL + 1, u = ((t % 4) + 4) % 4, k = u % 1, h = s / 2, side = Math.floor(u); return side === 0 ? [-h + k * s, h, Math.PI / 2] : side === 1 ? [h, h - k * s, Math.PI] : side === 2 ? [h - k * s, -h, -Math.PI / 2] : [-h, -h + k * s, 0]; };
  const e4 = new THREE.Euler(), q4 = new THREE.Quaternion(), v4 = new THREE.Vector3();

  const steamFrom = placed.flatMap((p) => (p.model.steam ?? []).map((s) => ({ at: new THREE.Vector3(...s.at).add(p.group.position), size: s.size }))), vapour = steam(steamFrom); scene.add(vapour.pts);
  const lamps = placed.flatMap((p) => (p.model.lights ?? []).map((l) => ({ ...l, at: new THREE.Vector3(...l.at).add(p.group.position) }))).sort((a, b) => b.power - a.power).slice(0, Q.lights).map((l) => { const x = new THREE.PointLight(l.colour, l.power, l.reach, 1.9); x.position.copy(l.at); x.userData.power = l.power; scene.add(x); return x; });

  // ── Other settlements: the full one shared by its nearest neighbours, one small model for all the rest ──
  const small = new Parts(80), smallGlow: Mat[] = ["glow", "window", "lamp"];
  small.add("dark", box(HALF * 1.96, 0.4, HALF * 1.96));
  for (const [i, kind] of LAYOUT.entries()) { const [x, z] = cell(i); small.group({ p: [x, 0.3, z] }, () => {
    small.add("concrete", box(17, 0.3, 17));
    if (kind === "headquarters") small.add("hull", block(cut(9, 8, 1.6), 4, 0.8, 0)).add("hull", block(cut(6, 5, 1), 3.4, 0.8, 0), { p: [0, 4, 0] }).add("hull", block(cut(3, 3, 0.6), 7, 0.7, 0), { p: [0, 7.4, 0] }).add("window", prism(2.6, 2.4, 1, 8), { p: [0, 14.4, 0] }).add("dark", prism(2.6, 2, 0.5, 8), { p: [0, 15.4, 0] });
    else if (kind === "power_plant") small.add("hot", prism(0.7, 0.7, 4.4, 8), { p: [0, 1.7, 0] }).add("dark", prism(5, 4, 1.2, 8)).around(8, () => small.add("hull", beam([4.6, 0, 0], [4.4, 6, 0], 0.8)).add("hull", beam([4.4, 6, 0], [1.5, 7.8, 0], 0.8))).add("hull", prism(1.9, 1.3, 6, 10), { p: [-6.4, 0, -6.2] }).add("hull", prism(1.9, 1.3, 6, 10), { p: [-1.9, 0, -7.2] });
    else if (kind === "farm") for (const [a, b, r] of [[-3.7, -3.4, 4], [4.6, -3.9, 3], [-0.2, 4.7, 3.3]]) small.add("plant", prism(r * 0.8, r * 0.3, r * 0.5, 9), { p: [a, 0, b] }).add("hull", prism(r, r, 0.5, 12), { p: [a, 0, b] });
    else if (kind === "mine") small.add("rock", prism(5, 3, 0.6, 10), { p: [-3.6, 0, -3.2] }).add("paint", prism(1.8, 0.8, 7.4, 4), { p: [-5.6, 0, 5.4] }).add("hull", prism(1.1, 1.1, 4.4, 10), { p: [3.4, 0, 6.9] }).add("paint", box(6, 0.8, 1), { p: [0, 2, -4.7] });
    else if (kind === "research_facility") small.add("hull", prism(5, 4.4, 2, 10)).add("window", prism(3.1, 1.2, 2.6, 10), { p: [0, 2, 0] });
    else if (kind === "warehouse") small.add("hull", box(7.6, 4, 7.4), { p: [-4.2, 0, -3.8] }).add("paint", box(6, 1.8, 6), { p: [4.2, 0, 4.4] });
    else if (kind === "defence") small.add("hull", prism(4.4, 3.4, 3, 8)).add("dark", box(3.4, 1.7, 4.2), { p: [0, 3, 0] }).add("metal", box(0.9, 0.7, 8), { p: [0, 4, 5] });
    else small.add("hull", box(12, 3, 6), { p: [0, 0, -3.4] }).add("window", box(11, 0.5, 6.1), { p: [0, 1.6, -3.4] });
  }); }
  const lod: THREE.InstancedMesh[] = []; for (const [mat, g] of small.bake()) { const im = new THREE.InstancedMesh(g, mats[mat], Math.max(1, others.length)); im.count = 0; im.frustumCulled = false; im.castShadow = false; im.receiveShadow = false; im.userData.glow = smallGlow.includes(mat); scene.add(im); lod.push(im); }
  // Full copies share every geometry; only the still parts are repeated.
  const copies: THREE.Group[] = Array.from({ length: Math.min(Q.near, others.length) }, () => { const g = new THREE.Group(); settlement.traverse((o) => { if (o instanceof THREE.Mesh && !(o instanceof THREE.InstancedMesh)) { const c = new THREE.Mesh(o.geometry, o.material); o.updateWorldMatrix(true, false); c.applyMatrix4(o.matrixWorld); g.add(c); } }); g.visible = false; scene.add(g); return g; });

  // The mark on the subplot being looked at.
  const mark = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, z]) => new THREE.Vector3(x * CELL * 0.49, 0.35, z * CELL * 0.49))), new THREE.LineBasicMaterial({ color: "#ffd27a", transparent: true, opacity: 0.9, fog: false })); mark.visible = false; scene.add(mark);

  // ── Light ──
  const sun = new THREE.DirectionalLight("#fff", 3); sun.castShadow = Q.shadow > 0; sun.shadow.mapSize.setScalar(Q.shadow || 512); Object.assign(sun.shadow.camera, { left: -48, right: 48, top: 48, bottom: -48, near: 10, far: 260 }); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.06; scene.add(sun, sun.target);
  const fill = new THREE.HemisphereLight("#9db7d6", "#5a4030", 0.3); scene.add(fill);
  const envs = new Map<Hour, THREE.Texture>(); let hour: Hour = "dusk", fogHere = 0.0018;
  function setHour(h: Hour) {
    hour = h; const s = HOURS[h], d = new THREE.Vector3(...s.sun).normalize();
    if (!envs.has(h)) envs.set(h, surroundings(gl, { ...s.env, at: d }));
    scene.environment = envs.get(h)!; scene.environmentIntensity = h === "night" ? 0.8 : 0.8; sun.position.copy(d).multiplyScalar(120); sun.color.set(s.colour); sun.intensity = s.power; fill.intensity = s.ambient; gl.toneMappingExposure = s.exposure;
    dome.m.uniforms.sun.value.copy(d); dome.m.uniforms.horizon.value.set(s.horizon); dome.m.uniforms.zenith.value.set(s.zenith); dome.m.uniforms.glow.value.set(s.glow); (scene.fog as THREE.FogExp2).color.set(s.fog); world.air.uniforms.sun.value.copy(d); 
    vapour.m.uniforms.colour.value.set(h === "night" ? "#39465a" : h === "dusk" ? "#e0b08c" : "#e6e9ec"); mats.setNight(s.night); for (const l of lamps) l.intensity = l.userData.power * (0.4 + s.night * 1.3); shadowIn = 0;
  }

  // ── Picture ──
  const size = new THREE.Vector2(); let composer: EffectComposer | null = null, bloom: UnrealBloomPass | null = null;
  if (Q.bloom) { composer = new EffectComposer(gl, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: quality === "high" ? 4 : 2 })); composer.addPass(new RenderPass(scene, camera)); bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.42, 0.55, 0.92); composer.addPass(bloom); composer.addPass(new OutputPass()); }
  function resize() { const w = canvas.clientWidth || innerWidth, h = canvas.clientHeight || innerHeight, r = Math.min(devicePixelRatio, Q.ratio); gl.setPixelRatio(r); gl.setSize(w, h, false); composer?.setPixelRatio(r); composer?.setSize(w, h); camera.aspect = w / h; camera.fov = w < h ? 58 : 42; camera.updateProjectionMatrix(); vapour.m.uniforms.scale.value = (h * r) / (2 * Math.tan((camera.fov * Math.PI) / 360)); }
  addEventListener("resize", resize);

  // ── Camera ──
  const pose = (v: View, i = 4): Pose => {
    if (v === "orbit") return { at: new THREE.Vector3(), dist: 5600, yaw: 0.5, pitch: 1.5 };
    if (v === "region") return { at: new THREE.Vector3(0, 0, 0), dist: 420, yaw: 0.55, pitch: 0.72 };
    if (v === "territory") return { at: new THREE.Vector3(0, 1, 0), dist: 112, yaw: 0.62, pitch: 0.62 };
    if (v === "settlement") return { at: new THREE.Vector3(0, 5, 2), dist: 58, yaw: 0.55, pitch: 0.3 };
    const h = placed[i].model.height, [x, z] = cell(i); return { at: new THREE.Vector3(x, h * 0.4, z), dist: Math.max(20, 13 + h * 1.15), yaw: [-2.4, 0.95, 2.3, -1.5, 0.42, 1.5, -0.75, 0.1, 0.7][i], pitch: i === 5 ? 0.5 : 0.3 };
  };
  let view: View = "orbit", looking = 4, now = pose("orbit"), from = now, to = now, k = 1, span = 1; const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const frames = new Set<(dt: number) => void>(), listeners = new Set<(v: View, i: number) => void>(), tell = () => listeners.forEach((l) => l(view, looking));
  function go(v: View, i = 4, instant = false) {
    view = v; looking = i; from = { ...now, at: now.at.clone() }; to = pose(v, i); to.yaw = from.yaw + Math.atan2(Math.sin(to.yaw - from.yaw), Math.cos(to.yaw - from.yaw));
    k = instant || calm ? 1 : 0; span = 1.1 + Math.min(2.6, Math.abs(Math.log(to.dist / from.dist)) * 0.7); if (k === 1) now = { ...to, at: to.at.clone() };
    mark.visible = v === "building"; mark.position.set(cell(i)[0], 0, cell(i)[1]); tell();
  }
  const hold = () => { if (k < 1) { k = 1; } };
  let down: { x: number; y: number; moved: number } | null = null; const fingers = new Map<number, [number, number]>(); let pinch = 0;
  canvas.addEventListener("pointerdown", (ev) => { fingers.set(ev.pointerId, [ev.clientX, ev.clientY]); down = { x: ev.clientX, y: ev.clientY, moved: 0 }; canvas.setPointerCapture(ev.pointerId); });
  canvas.addEventListener("pointermove", (ev) => {
    if (!fingers.has(ev.pointerId) || !down) return; fingers.set(ev.pointerId, [ev.clientX, ev.clientY]);
    if (fingers.size === 2) { const [a, b] = [...fingers.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) zoom(pinch / d); pinch = d; down.moved = 99; return; }
    const dx = ev.clientX - down.x, dy = ev.clientY - down.y; down.x = ev.clientX; down.y = ev.clientY; down.moved += Math.abs(dx) + Math.abs(dy); if (down.moved > 5) { hold(); now.yaw -= dx * 0.005; now.pitch = Math.min(1.5, Math.max(0.06, now.pitch + dy * 0.004)); }
  });
  const ray = new THREE.Raycaster();
  const release = (ev: PointerEvent) => { fingers.delete(ev.pointerId); pinch = 0; if (!down || fingers.size) return; const tap = down.moved < 6 && ev.type === "pointerup"; down = null; if (!tap || now.dist > 260) return; const b = canvas.getBoundingClientRect(); ray.setFromCamera(new THREE.Vector2(((ev.clientX - b.left) / b.width) * 2 - 1, 1 - ((ev.clientY - b.top) / b.height) * 2), camera); const hit = ray.intersectObjects(picks)[0]; if (hit) { go("building", hit.object.userData.i); options.onPick?.(hit.object.userData.i); } };
  canvas.addEventListener("pointerup", release); canvas.addEventListener("pointercancel", release);
  function zoom(f: number) {
    hold(); now.dist = Math.min(6400, Math.max(9, now.dist * f)); if (now.dist > 900) now.pitch += (1.5 - now.pitch) * 0.12; if (now.dist > 130) now.at.lerp(new THREE.Vector3(), 0.15);
    const v: View = now.dist > 1500 ? "orbit" : now.dist > 210 ? "region" : now.dist > 82 ? "territory" : view === "building" && now.dist < 48 ? "building" : "settlement"; if (v !== view) { view = v; mark.visible = v === "building"; tell(); }
  }
  canvas.addEventListener("wheel", (ev) => { ev.preventDefault(); zoom(Math.exp(ev.deltaY * 0.0011)); }, { passive: false });

  // ── Every frame ──
  let time = 0, shadowIn = 0, frame = 0, stopped = false, still = false; const eye = new THREE.Vector3(), clockOf = { last: performance.now() };
  function step(dt: number) {
    time += dt; frame++;
    if (k < 1) { k = Math.min(1, k + dt / span); const s = k * k * k * (k * (k * 6 - 15) + 10); now = { at: from.at.clone().lerp(to.at, s), dist: Math.exp(Math.log(from.dist) + (Math.log(to.dist) - Math.log(from.dist)) * s), yaw: from.yaw + (to.yaw - from.yaw) * s, pitch: from.pitch + (to.pitch - from.pitch) * s }; }
    else if (!down && !still && !calm) now.yaw += dt * (now.dist > 1500 ? 0.012 : 0.022);
    const c = Math.cos(now.pitch); eye.set(Math.sin(now.yaw) * c, Math.sin(now.pitch), Math.cos(now.yaw) * c).multiplyScalar(now.dist).add(now.at); eye.y = Math.max(eye.y, 1.2 - drop(eye.x, eye.z));
    camera.position.copy(eye); camera.near = Math.max(0.2, now.dist * 0.004); camera.updateProjectionMatrix(); camera.lookAt(now.at);
    const high = Math.max(0, eye.y), f = THREE.MathUtils.smoothstep(high, 90, 1300); fogHere = 0.0019 * (1 - THREE.MathUtils.smoothstep(high, 40, 420)); (scene.fog as THREE.FogExp2).density = fogHere; dome.m.uniforms.alpha.value = 1 - f; (dots.material as THREE.MeshBasicMaterial).opacity = 0.5 * THREE.MathUtils.smoothstep(high, 420, 900); dots.visible = high > 420; beacons.visible = high > 420; (beacons.material as THREE.PointsMaterial).opacity = THREE.MathUtils.smoothstep(high, 420, 1200); (land.material as THREE.MeshStandardMaterial).opacity = 1 - 0.85 * THREE.MathUtils.smoothstep(high, 700, 2200); world.air.uniforms.power.value = (hour === "night" ? 0.7 : 1.5) * f; night.visible = f > 0.02 || hour === "night"; if (bloom) bloom.strength = now.dist > 900 ? 0.28 : hour === "day" ? 0.24 : 0.42;
    const close = now.dist < 700; settlement.visible = now.dist < 2600; vapour.pts.visible = close; vapour.m.uniforms.t.value = time;
    if (close) for (const p of placed) { if (p.rise < 1) { p.rise = Math.min(1, p.rise + dt / 3.2); const s = 1 - (1 - p.rise) ** 3; p.group.position.y = -(p.model.height + 1) * (1 - s); shadowIn = 0; } if (now.dist < 320) for (const m of p.movers) m.move(m.o, time, dt); }
    if (now.dist < 320) { for (let i = 0; i < CARS; i++) { const [x, z, r] = loop(time * 0.05 * (1 + (i % 3) * 0.04) + (i * 4) / CARS); m4.compose(v4.set(x, 0.14, z), q4.setFromEuler(e4.set(0, r, 0)), one); for (const im of cars) im.setMatrixAt(i, m4); } for (const im of cars) { im.visible = true; im.instanceMatrix.needsUpdate = true; } } else for (const im of cars) im.visible = false;
    // Neighbours: hidden behind the horizon, small far away, whole only where that can be seen.
    if (frame % 6 === 1) { let whole = 0, few = 0; const horizon = Math.sqrt(2 * RADIUS * (high + 4)) + 220, sorted = others.map((o) => ({ o, d: eye.distanceTo(o.at) })).filter((x) => x.d < horizon + high && x.d < 3200).sort((a, b) => a.d - b.d); for (const c2 of copies) c2.visible = false; for (const { o, d } of sorted) { if (whole < copies.length && d < 150) { const g = copies[whole++]; g.visible = true; g.position.copy(o.at); g.quaternion.copy(o.turn); } else { m4.compose(o.at, o.turn, one); for (const im of lod) im.setMatrixAt(few, m4); few++; } } for (const im of lod) { im.count = few; im.instanceMatrix.needsUpdate = true; } }
    if (Q.shadow && close && now.dist < 320 && --shadowIn <= 0) { gl.shadowMap.needsUpdate = true; shadowIn = Q.every; }
    for (const l of frames) l(dt);
    gl.info.reset(); if (composer) composer.render(); else gl.render(scene, camera);
  }
  const tick = () => { if (stopped) return; const t = performance.now(), dt = Math.min(0.1, (t - clockOf.last) / 1000); clockOf.last = t; if (!document.hidden) step(dt); requestAnimationFrame(tick); };

  setHour("dusk"); resize(); step(0.016); const ready = performance.now() - begun; tick();
  /** Frame times over a few seconds, with the graphics card made to finish every frame. */
  async function measure(seconds = 3) {
    const g = gl.getContext(), px = new Uint8Array(4), cpu: number[] = [], whole: number[] = []; stopped = true; await new Promise((r) => setTimeout(r, 60)); const end = performance.now() + seconds * 1000;
    while (performance.now() < end) { await new Promise((r) => requestAnimationFrame(r)); const a = performance.now(); step(1 / 60); const b = performance.now(); g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, px); cpu.push(b - a); whole.push(performance.now() - a); }
    stopped = false; clockOf.last = performance.now(); tick(); const at = (l: number[], p: number) => Number([...l].sort((x, y) => x - y)[Math.min(l.length - 1, Math.floor(l.length * p))].toFixed(1));
    const { calls, triangles } = gl.info.render, memory = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
    return { frames: whole.length, medianMs: at(whole, 0.5), p95Ms: at(whole, 0.95), worstMs: at(whole, 1), cpuMedianMs: at(cpu, 0.5), calls, triangles, geometries: gl.info.memory.geometries, textures: gl.info.memory.textures, heapMB: memory ? Math.round(memory.usedJSHeapSize / 1e6) : null, whole: copies.filter((c2) => c2.visible).length + (settlement.visible ? 1 : 0), small: lod[0]?.count ?? 0 };
  }
  return {
    /** For staging something in the settlement: the scene itself, and a call before every picture. */
    scene, onFrame(l: (dt: number) => void) { frames.add(l); },
    go, setHour, measure, ready, quality, home, plotsDrawn: near.length + 1, settlements: others.length + 1,
    get view() { return view; }, get looking() { return looking; }, get hour() { return hour; }, get hq() { return hq; },
    onView(l: (v: View, i: number) => void) { listeners.add(l); }, setStill(s: boolean) { still = s; }, setFaction: (c: string) => mats.setFaction(c),
    /** A new level rises out of the ground where the old one stood. */
    setHeadquarters(level: 1 | 2 | 3, instant = false) { if (level === hq) return; hq = level; const old = placed[4]; settlement.remove(old.group); old.group.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); }); placed[4] = stand("headquarters", headquarters(level), 4, instant || calm ? 1 : 0); shadowIn = 0; if (view === "building" && looking === 4) go("building", 4, instant); },
    triangles: () => { let t = 0; settlement.traverse((o) => { if (o instanceof THREE.Mesh) t += o.geometry.attributes.position.count / 3; }); return t; },
    dispose() { stopped = true; removeEventListener("resize", resize); mats.dispose(); envs.forEach((x) => x.dispose()); composer?.dispose(); scene.traverse((o) => { if (o instanceof THREE.Mesh || o instanceof THREE.Points) o.geometry.dispose(); }); gl.dispose(); },
  };
}
export type Showcase = Awaited<ReturnType<typeof showcase>>;
