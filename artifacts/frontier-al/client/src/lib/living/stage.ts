/**
 * The few settlements close to the camera, drawn in full. Finished pieces are shared between settlements and made one per frame, so
 * coming down from orbit never stops the picture; until every piece of a settlement is there, its simple form stays on screen.
 */
import { APRON, lane, lotModel, placeOf, type Lot, type Use } from "./district";
import * as THREE from "three";
import type { BuildingType, MapBase } from "@shared/territory";
import { BASE_RENDER_ORDER } from "@/lib/globe/globeConstants";
import { materials, soil, type Mat, type Materials } from "./kit";
import type { Level, Model } from "./buildings";
import { asLevel, crane, crest, FIT, modelOf, PER_UNIT, planOf, PLATE, plate, riseAt, yard, scaffold, SEAT, standing, STYLES, type StyleId } from "./settlement";

import { weld } from "./weld";
import { bend, COUNTRY, groundMesh, landOf, plantOf, roadMesh, scatter, stone, tuft, type Land, type Spot, type Stand } from "./land";
import { Life } from "./life";
import type { BiomeType } from "@shared/schema";

type Pieces = Map<Mat, THREE.BufferGeometry>;
interface Made { still: Pieces; movers: { pieces: Pieces; at: [number, number, number]; turn?: [number, number, number]; move: Model["movers"][number]["move"] }[]; height: number; steam?: Model["steam"] }
export interface CloseSite { base: MapBase; style: StyleId; /** The owner's own colour, for settlements without a faction. */ paint: THREE.Color; /** The colour of the land it stands on; none on water. */ ground: string | null; biome?: BiomeType; key: string }
interface Standing { /** False until the graphics card can draw it without a pause. */ ready: boolean; site: CloseSite; group: THREE.Group; joined: THREE.BufferGeometry[]; movers: { o: THREE.Object3D; move: Made["movers"][number]["move"] }[]; rising: { plane: THREE.Plane; height: number; seat: THREE.Matrix4; clones: THREE.Material[]; plan: { startedAt: number; completesAt: number } } | null }

const UNLIT: ReadonlySet<Mat> = new Set(["glass", "glow", "lamp", "hot", "window"]);
/** Everything about a settlement that changes how it is drawn. */
export const siteKey = (b: MapBase, style: StyleId, paint: string) => [b.parcelId, style, paint, ...Object.entries(b.buildings).sort().map((e) => e.join("")), b.constructing ?? "", b.construction?.level ?? "", b.construction?.completesAt ?? ""].join("|");

export class LivingStage {
  readonly group = new THREE.Group();
  readonly mats: Materials;
  /** Prepares what an object is made of without holding up the picture; set by whoever owns the renderer. */
  compile: ((o: THREE.Object3D) => Promise<unknown>) | null = null;
  /** Runs `then` when the object can be drawn at once; after eight seconds in any case, so nothing stays away for good. */
  private prepare(o: THREE.Object3D, then: () => void) {
    if (!this.compile) return then(); let done = false; const go = () => { if (!done) { done = true; clearTimeout(late); then(); } }, late = setTimeout(go, 8000);
    this.compile(o).then(go, go);
  }
  private isUp(key: string) { return !!this.standing.get(key)?.ready; }
  private groundReady: "no" | "soon" | "yes" = "no";
  private made = new Map<string, Made>();
  private queue: string[] = [];
  private styles = new Map<string, Record<Mat, THREE.Material>>();
  private standing = new Map<string, Standing>();
  private time = 0;
  private readonly ground: { mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>; maps: ReturnType<typeof soil>; sky: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> };
  /** Set whenever something still has changed place, so shadows are drawn again only then. */
  shadowsStale = true;
  constructor(textureSize = 1024, private readonly fine = true, make: (size: number) => Materials = materials) {
    this.mats = make(textureSize);
    // Drawn after the plot tiles, which ignore depth: only see-through materials are sorted by render order.
    for (const m of Object.values(this.mats)) if (m instanceof THREE.Material) m.transparent = true;
    // Air between the eye and the hills: far things fade into the colour of the horizon.
    const air = (s: { uniforms: Record<string, unknown>; fragmentShader: string }) => { s.uniforms.haze = this.haze; s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nuniform float haze;").replace("#include <dithering_fragment>", `#include <dithering_fragment>\nfloat miles = length(vViewPosition) / ${PER_UNIT.toExponential(6)}; gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.74, 0.74, 0.70), haze * 0.62 * (1.0 - exp(-pow(miles / 250.0, 1.5))));`); };
    this.things.onBeforeCompile = (s) => { air(s); s.uniforms.clear = this.clear; s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nuniform float clear;").replace("#include <clipping_planes_fragment>", `float away = length(vViewPosition) / ${PER_UNIT.toExponential(6)}; if (away < clear * (0.8 + 0.4 * fract(sin(dot(floor(gl_FragCoord.xy), vec2(12.9898, 78.233))) * 43758.5453))) discard;\n#include <clipping_planes_fragment>`); };
    const maps = typeof document === "undefined" ? ({} as ReturnType<typeof soil>) : soil(textureSize / 2), mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ ...maps, vertexColors: true, transparent: true, metalness: 0, roughness: 1, normalScale: new THREE.Vector2(1.9, 1.9) }));
    // The same picture at two sizes, so that no pattern repeats across open country.
    mesh.material.onBeforeCompile = (s) => { air(s); s.fragmentShader = s.fragmentShader.replace("#include <map_fragment>", "vec3 grit = texture2D(map, vMapUv).rgb, broad = texture2D(map, vMapUv * 0.137 + 0.31).rgb; diffuseColor.rgb *= grit * (0.45 + 0.75 * broad) * 1.25;").replace("#include <normal_fragment_maps>", THREE.ShaderChunk.normal_fragment_maps.replace("texture2D( normalMap, vNormalMapUv ).xyz", "( texture2D( normalMap, vNormalMapUv ).xyz * 0.45 + texture2D( normalMap, vNormalMapUv * 0.09 ).xyz * 0.55 )")); };
    mesh.scale.setScalar(PER_UNIT); mesh.renderOrder = BASE_RENDER_ORDER + 0.5; mesh.receiveShadow = true; mesh.raycast = () => {}; mesh.visible = false;
    // Buildings come first, then the land, then the sky: what is hidden behind them is not painted.
    // The sky as it is seen from the ground: pale at the horizon, deep overhead. The planet covers its lower half.
    const sky = new THREE.Mesh(new THREE.SphereGeometry(900, 24, 32), new THREE.ShaderMaterial({ side: THREE.BackSide, transparent: true, depthWrite: false, uniforms: { k: { value: 0 } },
      vertexShader: "varying vec3 p; void main() { p = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: "varying vec3 p; uniform float k; float r(vec2 a) { return fract(sin(dot(a, vec2(41.3, 289.1))) * 43758.55); } float v(vec2 a) { vec2 i = floor(a), f = fract(a); f = f * f * (3.0 - 2.0 * f); return mix(mix(r(i), r(i + vec2(1, 0)), f.x), mix(r(i + vec2(0, 1)), r(i + vec2(1, 1)), f.x), f.y); } void main() { float h = normalize(p).y; vec3 c = mix(vec3(0.80, 0.78, 0.72), vec3(0.42, 0.60, 0.76), smoothstep(-0.05, 0.16, h)); c = mix(c, vec3(0.13, 0.27, 0.46), smoothstep(0.12, 0.75, h)); if (h > 0.015) { vec2 q = p.xz / (h + 0.09) * vec2(0.55, 0.95); float n = v(q) * 0.5 + v(q * 2.1 + 3.7) * 0.27 + v(q * 4.3 + 9.1) * 0.15 + v(q * 9.0) * 0.08; c = mix(c, mix(vec3(0.80, 0.80, 0.79), vec3(0.98, 0.95, 0.90), smoothstep(0.5, 0.78, n)), 0.62 * smoothstep(0.47, 0.72, n) * smoothstep(0.015, 0.14, h)); } gl_FragColor = vec4(c, k * (1.0 - 0.35 * smoothstep(0.5, 1.0, h))); }" }));
    sky.renderOrder = BASE_RENDER_ORDER + 0.6; sky.raycast = () => {}; mesh.add(sky);
    this.ground = { mesh, maps, sky }; this.group.add(mesh);
  }

  private make(key: string): Made {
    const [what, n] = key.split(":"), level = Number(n) as Level;
    if (what === "plate") return { still: plate().bake(false), movers: [], height: 1 };
    if (what === "yard") return { still: yard(level).bake(), movers: [], height: 1 };
    if (what === "lane") return { still: lane().bake(false), movers: [], height: 1 };
    if (what === "lot") { const [use, tier] = n.split("/"); return { still: lotModel(use as Use, Number(tier) as Level).bake(), movers: [], height: 1 }; }
    if (what === "crest") { const [style, l] = n.split("/"); return { still: crest(style as StyleId, Number(l) as Level).bake(), movers: [], height: 1 }; }
    if (what === "scaffold") return { still: scaffold(level).bake(), movers: [{ pieces: crane(level).bake(), at: [7.4, 0.2, -7.4], move: (o, t) => { o.rotation.y = 2.2 + Math.sin(t * 0.25) * 0.9; } }], height: level };
    const m = modelOf(what as BuildingType, level);
    return { still: m.still.bake(), movers: m.movers.map((x) => ({ pieces: x.parts.bake(), at: x.at, turn: x.turn, move: x.move })), height: m.height, steam: m.steam };
  }
  /** Asks for a piece; true when it is there. */
  private has(key: string): boolean { if (this.made.has(key)) return true; if (!this.queue.includes(key)) this.queue.push(key); return false; }
  private needs(site: CloseSite): string[] {
    const { built, rising } = planOf(site.base), hq = built.find((b) => b.type === "headquarters");
    const list = ["plate:0", ...built.map((b) => `${b.type}:${b.level}`)];
    if (hq) list.push(`yard:${hq.level}`);
    if (hq && site.style !== "FRONTIER") list.push(`crest:${site.style}/${hq.level}`);
    if (rising) { const shown = `${rising.type}:${rising.from || rising.to}`; list.push(shown); const m = this.made.get(shown); if (m) list.push(`scaffold:${Math.round(m.height)}`); }
    return list;
  }
  private look(site: CloseSite): Record<Mat, THREE.Material> {
    const key = `${site.style}|${site.style === "FRONTIER" ? site.paint.getHexString() : ""}|${site.ground}`;
    let set = this.styles.get(key);
    if (!set) {
      const s = STYLES[site.style], own = (m: Mat, change: (x: THREE.MeshStandardMaterial) => void) => { const c = this.mats[m].clone(); c.envMap = this.mats[m].envMap; change(c); return c; };
      // The owner's screen colours are bright; on armour they are paint under dust.
      const paint = site.style === "FRONTIER" ? site.paint.clone().lerp(new THREE.Color("#6b6660"), 0.45) : new THREE.Color(s.paint);
      set = { ...(this.mats as Record<Mat, THREE.Material>), hull: own("hull", (x) => x.color.set(s.hull)), paint: own("paint", (x) => x.color.copy(paint)), glow: own("glow", (x) => x.emissive.set(s.glow)), concrete: own("concrete", (x) => x.color.set("#9a9da0").lerp(new THREE.Color(site.ground ?? "#8b8883"), 0.1)), rock: own("rock", (x) => x.color.lerp(new THREE.Color(site.ground ?? "#8a7260"), 0.55)) };
      // Dust of this very land lies on everything that stands in it, thickest at the foot.
      const dust = { value: new THREE.Color(site.ground ?? "#77706a").lerp(new THREE.Color("#6e655b"), 0.72) };
      for (const m of ["hull", "paint", "concrete"] as const) set[m].onBeforeCompile = (s) => {
        s.uniforms.dustiness = { value: m === "concrete" ? 0.13 : m === "hull" ? 0.55 : 0.42 };
        s.uniforms.dust = dust; s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vFoot;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvFoot = position;");
        s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vFoot; uniform vec3 dust; uniform float dustiness;").replace("#include <color_fragment>", "#include <color_fragment>\nfloat streak = 0.5 + 0.5 * sin(vFoot.x * 7.3 + sin(vFoot.z * 5.1) * 2.0) * sin(vFoot.z * 6.7 + vFoot.y * 0.6); diffuseColor.rgb = mix(diffuseColor.rgb, dust, dustiness * (smoothstep(1.4 + streak, 0.0, vFoot.y) + 0.2 * streak));");
      };
      this.styles.set(key, set);
    }
    return set;
  }

  private put(pieces: Pieces, look: Record<Mat, THREE.Material>, into: THREE.Object3D, casts = true) {
    for (const [mat, g] of pieces) {
      const mesh = new THREE.Mesh(g, look[mat]);
      mesh.castShadow = casts && !UNLIT.has(mat); mesh.receiveShadow = !UNLIT.has(mat);
      mesh.renderOrder = BASE_RENDER_ORDER + (mat === "glass" ? 1 : 0); mesh.raycast = () => {};
      into.add(mesh);
    }
  }
  private stand(site: CloseSite): Standing {
    const group = new THREE.Group(), look = this.look(site), at = standing(site.base.lat, site.base.lng), movers: Standing["movers"] = [];
    group.position.copy(at.position); group.quaternion.copy(at.quaternion); group.scale.setScalar(PER_UNIT);
    this.put(this.made.get("plate:0")!.still, look, group);
    const lead = asLevel(site.base.buildings.headquarters); if (lead) this.put(this.made.get(`yard:${lead}`)!.still, look, group);
    const seat = (type: BuildingType) => { const g = new THREE.Group(), s = SEAT[type]; g.position.set(s.x, 0.15, s.z); g.rotation.y = s.turn; g.scale.setScalar(FIT); group.add(g); return g; };
    const raise = (key: string, into: THREE.Group, with_: Record<Mat, THREE.Material>, moving = true) => {
      const m = this.made.get(key)!; this.put(m.still, with_, into);
      if (moving) for (const x of m.movers) { const o = new THREE.Group(); o.position.set(...x.at); if (x.turn) o.rotation.set(...x.turn); this.put(x.pieces, with_, o, false); x.move(o, 0, 0); into.add(o); movers.push({ o, move: x.move }); }
    };
    const { built, rising } = planOf(site.base);
    for (const b of built) raise(`${b.type}:${b.level}`, seat(b.type), look, rising?.type !== b.type);
    const hq = built.find((b) => b.type === "headquarters");
    if (hq && site.style !== "FRONTIER") raise(`crest:${site.style}/${hq.level}`, seat("headquarters"), look);
    let up: Standing["rising"] = null, inside: THREE.Group | null = null;
    if (rising) {
      const g = seat(rising.type), key = `${rising.type}:${rising.from || rising.to}`, height = this.made.get(key)!.height;
      raise(`scaffold:${Math.round(height)}`, g, look);
      if (!rising.from) {
        // A new building grows inside the scaffold: everything above the line is cut away.
        const plane = new THREE.Plane(), clones: THREE.Material[] = [], cutLook = Object.fromEntries(Object.entries(look).filter(([, m]) => m instanceof THREE.Material).map(([k, m]) => { const c = m.clone(); (c as THREE.MeshStandardMaterial).envMap = (m as THREE.MeshStandardMaterial).envMap; c.clippingPlanes = [plane]; clones.push(c); return [k, c]; })) as Record<Mat, THREE.Material>;
        inside = new THREE.Group(); g.add(inside); this.put(this.made.get(key)!.still, cutLook, inside, false);
        group.updateMatrixWorld(true);
        up = { plane, height, seat: g.matrixWorld.clone(), clones, plan: rising };
      }
    }
    const joined = weld(group, new Set([...movers.map((m) => m.o), ...(inside ? [inside] : [])]));
    this.group.add(group); this.shadowsStale = true;
    group.visible = false; return { ready: false, site, group, joined, movers, rising: up };
  }
  private drop(key: string) {
    const s = this.standing.get(key); if (!s) return;
    this.group.remove(s.group); s.rising?.clones.forEach((m) => m.dispose()); s.joined.forEach((g) => g.dispose()); this.standing.delete(key); this.shadowsStale = true;
  }

  /** The settlements that should be shown in full, nearest first. Returns the plots that are, which their simple form must leave. */
  show(sites: readonly CloseSite[]): string[] {
    const wanted = new Map(sites.map((s) => [s.key, s]));
    for (const site of sites) if (!this.standing.has(site.key) && this.needs(site).map((k) => this.has(k)).every(Boolean)) { const s = this.stand(site); this.standing.set(site.key, s); this.prepare(s.group, () => { s.ready = s.group.visible = true; this.shadowsStale = true; }); }
    // An old form of the same settlement stays until the new one can take its place.
    for (const [key, s] of this.standing) if (!wanted.has(key) && !sites.some((x) => x.base.parcelId === s.site.base.parcelId && !this.isUp(x.key))) this.drop(key);
    return [...new Set([...this.standing.values()].filter((s) => s.ready).map((s) => s.site.base.parcelId))];
  }
  private country: { key: string; near: Spot[]; land: Land; things: THREE.Object3D[]; dispose(): void } | null = null;
  private belt: { key: string; group: THREE.Group; own: { dispose(): void }[] } | null = null;
  /** The subplots of the settlement in front, or none. `tone`: an owner's colour; null keeps the settlement's own. */
  district(site: CloseSite | undefined, lots: readonly Lot[], tone: (ownerId: string) => string | null) {
    const s = site && this.standing.get(site.key), c = this.country, key = s && c && lots.length ? [site!.key, c.key, ...lots.map((l) => `${l.index}${l.ownerId && (tone(l.ownerId) ?? "own")}${l.use}${l.tier}`)].join("|") : "";
    if (key === (this.belt?.key ?? "")) return;
    const names = key ? ["lane:0", ...lots.map((l) => `lot:${l.ownerId ? l.use ?? "open" : "free"}/${l.tier}`)] : [];
    if (!names.map((n) => this.has(n)).every(Boolean)) return;
    if (this.belt) { this.belt.group.removeFromParent(); this.belt.own.forEach((m) => m.dispose()); this.belt = null; this.shadowsStale = true; }
    if (!key) return;
    const group = new THREE.Group(), own: { dispose(): void }[] = [], look = this.look(site!), looks = new Map<string, Record<Mat, THREE.Material>>();
    const lookOf = (colour: string | null) => { if (!colour) return look; let l = looks.get(colour); if (!l) { const paint = look.paint.clone() as THREE.MeshStandardMaterial, glow = look.glow.clone() as THREE.MeshStandardMaterial; paint.envMap = (look.paint as THREE.MeshStandardMaterial).envMap; paint.color.set(colour); glow.emissive.set(colour); own.push(paint, glow); looks.set(colour, l = { ...look, paint, glow }); } return l; };
    const at = new THREE.Group(); at.position.y = bend(PLATE + 1.5) + 0.06; group.add(at); this.put(this.made.get("lane:0")!.still, look, at, false);
    lots.forEach((l, i) => { const p = placeOf(l.index, c!.near); if (!p.size) return; const g = new THREE.Group(); g.position.set(p.x, bend(Math.hypot(p.x, p.z)) + 0.05, p.z); g.rotation.y = p.yaw; g.scale.setScalar(p.size); group.add(g); this.put(this.made.get(names[i + 1])!.still, l.ownerId ? lookOf(tone(l.ownerId)) : look, g); });
    own.push(...weld(group)); s!.group.add(group); this.belt = { key, group, own }; this.shadowsStale = true;
  }
  private life: Life | null = null; private lifeKey = "";
  /** Movement in the settlement that is being visited; `on` is the player's own choice of quiet or lively. */
  enliven(site: CloseSite | undefined, on: boolean) {
    const s = site && this.standing.get(site.key), key = on && s && this.country ? site.key + this.country.key : "";
    if (key === this.lifeKey) return;
    this.life?.dispose(); this.life = null; this.lifeKey = key; if (!key) return;
    const { built } = planOf(site!.base), stacks = built.flatMap((b) => (this.made.get(`${b.type}:${b.level}`)?.steam ?? []).map((x) => ({ type: b.type, at: x.at })));
    this.life = new Life(built, this.country!.land, this.look(site!), site!.base.plotId, stacks); s!.group.add(this.life.group); const o = this.life.group; o.visible = false; this.prepare(o, () => { o.visible = true; });
  }
  private readonly haze = { value: 0 };
  private readonly things = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0, transparent: true });
  /** Stones and trees nearer to the camera than this (building units) are left out, so none stands in the picture. */
  readonly clear = { value: 0 };
  /** The land round the settlement that is being looked at: its height is needed by whatever drives or walks on it. */
  get land(): Land | null { return this.country?.land ?? null; }
  get neighbours(): readonly Spot[] { return this.country?.near ?? []; }
  /** Lays out the country round a settlement. `others` are all other settlements; only the near ones count. */
  settle(site: CloseSite | undefined, others: readonly MapBase[] = [], divided = false) {
    const { mesh } = this.ground, on = !!site?.ground && !!site.biome && this.isUp(site.key);
    mesh.visible = on && this.groundReady === "yes"; if (!on) return;
    const at = standing(site!.base.lat, site!.base.lng), back = new THREE.Matrix4().compose(at.position, at.quaternion, new THREE.Vector3().setScalar(PER_UNIT)).invert();
    const near: Spot[] = others.filter((b) => b.parcelId !== site!.base.parcelId).map((b) => standing(b.lat, b.lng).position.applyMatrix4(back)).filter((p) => p.y > -120 && Math.hypot(p.x, p.z) < 470).map((p) => ({ x: p.x, z: p.z }));
    const key = [site!.base.parcelId, site!.biome, divided, ...near.map((p) => `${Math.round(p.x)},${Math.round(p.z)}`).sort()].join("|");
    if (this.country?.key === key) return;
    this.country?.dispose();
    const biome = site!.biome!, seed = site!.base.plotId, c = COUNTRY[biome], land = landOf(biome, seed, near, divided ? APRON : 0), things: THREE.Object3D[] = [];
    mesh.position.copy(at.position); mesh.quaternion.copy(at.quaternion); mesh.geometry.dispose(); mesh.geometry = groundMesh(land, seed, this.fine);
    const add = (g: THREE.BufferGeometry, stands: Stand[], sink: number, casts: boolean) => {
      if (!stands.length) { g.dispose(); return; }
      const m = new THREE.InstancedMesh(g, this.things, stands.length), o = new THREE.Object3D(), t = new THREE.Color();
      stands.forEach((s, i) => { o.position.set(s.x, s.y - sink * s.size, s.z); o.rotation.y = s.turn; o.scale.setScalar(s.size); o.updateMatrix(); m.setMatrixAt(i, o.matrix); m.setColorAt(i, t.setScalar(s.tone)); });
      m.renderOrder = BASE_RENDER_ORDER; m.castShadow = casts; m.receiveShadow = true; m.raycast = () => {}; m.computeBoundingSphere(); mesh.add(m); things.push(m);
    };
    const k = this.fine ? 1 : 0.55, road = new THREE.Mesh(roadMesh(land), this.ground.mesh.material); road.renderOrder = BASE_RENDER_ORDER + 0.4; road.receiveShadow = true; road.raycast = () => {}; mesh.add(road); things.push(road);
    for (let i = 0; i < 3; i++) add(stone(seed + i, c.rock), scatter(land, seed * 7 + i, Math.round((c.stones * k) / 3), { from: 26, to: 170, clump: 0.3, size: [0.25, i ? 1.4 : 3.8], steep: 1 }), 0.3, true);
    add(plantOf(c.plant, c.leaf), scatter(land, seed * 11 + 5, Math.round(c.trees * k), { from: 28, to: 165, clump: 0.5, size: [0.9, 2.3], steep: 0.55 }), 0.06, true);
    add(tuft(c.leaf), scatter(land, seed * 13 + 9, Math.round(c.grass * k), { from: 26, to: 105, clump: 0.38, size: [0.7, 1.7], steep: 1.2 }), 0.02, false);
    if (this.groundReady === "no") { this.groundReady = "soon"; this.prepare(mesh, () => { this.groundReady = "yes"; this.shadowsStale = true; }); mesh.visible = this.groundReady === ("yes" as string); }
    this.country = { key, near, land, things, dispose() { for (const t of things) { mesh.remove(t); (t as THREE.Mesh).geometry.dispose(); (t as THREE.InstancedMesh).dispose?.(); } } };
    this.shadowsStale = true;
  }
  /** 0: the view from space; 1: standing on the ground. */
  setSky(k: number) { this.haze.value = k * k * k; this.ground.sky.visible = k > 0.01; this.ground.sky.material.uniforms.k.value = k; }
  /** Makes one missing piece. False when nothing was waiting. */
  work(): boolean { const key = this.queue.shift(); if (!key) return false; if (!this.made.has(key)) this.made.set(key, this.make(key)); return true; }

  step(dt: number, now: number, moving: ReadonlySet<string> | "all", still: boolean) {
    if (!still) { this.time += dt; this.life?.step(this.time); }
    for (const s of this.standing.values()) {
      if (!still && (moving === "all" || moving.has(s.site.base.parcelId))) for (const m of s.movers) m.move(m.o, this.time, dt);
      if (s.rising) { const r = s.rising, y = r.height * riseAt(r.plan, now), up = new THREE.Vector3(0, 1, 0).transformDirection(r.seat); r.plane.setFromNormalAndCoplanarPoint(up.negate(), new THREE.Vector3(0, y, 0).applyMatrix4(r.seat)); }
    }
  }
  setEnvironment(texture: THREE.Texture) {
    for (const set of [this.mats as unknown as Record<string, THREE.Material>, ...this.styles.values(), { land: this.ground.mesh.material, things: this.things }]) for (const m of Object.values(set)) if (m instanceof THREE.MeshStandardMaterial) { m.envMap = texture; m.needsUpdate = true; }
  }
  /** Turns the light from all around so that its sky is above the settlement. */
  turnEnvironment(e: THREE.Euler) {
    for (const set of [this.mats as unknown as Record<string, THREE.Material>, ...this.styles.values(), { land: this.ground.mesh.material, things: this.things }]) for (const m of Object.values(set)) if (m instanceof THREE.MeshStandardMaterial) m.envMapRotation.copy(e);
    for (const s of this.standing.values()) s.rising?.clones.forEach((m) => (m as THREE.MeshStandardMaterial).envMapRotation.copy(e));
  }
  get waiting() { return this.queue.length; }
  get close() { return this.standing.size; }
  dispose() {
    this.belt?.own.forEach((m) => m.dispose()); this.belt = null;
    for (const key of [...this.standing.keys()]) this.drop(key);
    for (const m of this.made.values()) { m.still.forEach((g) => g.dispose()); m.movers.forEach((x) => x.pieces.forEach((g) => g.dispose())); }
    for (const set of this.styles.values()) for (const m of ["hull", "paint", "glow", "concrete", "rock"] as const) set[m].dispose();
    this.ground.sky.geometry.dispose(); this.ground.sky.material.dispose(); this.life?.dispose(); this.country?.dispose(); this.things.dispose(); this.ground.mesh.geometry.dispose(); this.ground.mesh.material.dispose(); Object.values(this.ground.maps).forEach((t) => t.dispose());
    this.made.clear(); this.styles.clear(); this.mats.dispose();
  }
}
