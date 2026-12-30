/**
 * Settlements as Living Architecture, behind VITE_LIVING_ARCHITECTURE_ENABLED. Far away every building is one light piece, drawn
 * for all settlements at once; the nearest few are drawn in full (lib/living/stage.ts). Which buildings stand, at which level and
 * what is going up comes only from the map data the server sends, as in GlobeBases, which this replaces while the flag is on.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { type BuildingType, type MapBase } from "@shared/territory";
import { BASE_RENDER_ORDER, GLOBE_RADIUS } from "@/lib/globe/globeConstants";
import type { BiomeType } from "@shared/schema";
import { GROUND } from "@/lib/globe/groundTint";
import { detailAt, ramp } from "@/lib/globe/lod";
import { endVisit, graphicsChoice, reportVisit, useGraphics } from "@/lib/globe/graphics";
import { fullStores } from "@/lib/globe/settlementLife";
import { useSubplots } from "@/hooks/useSubplots";
import { DEEP, lotsOf, placeOf, WIDE, type Lot } from "@/lib/living/district";
import { changeInspect, inspect, useInspect } from "@/lib/globe/inspect";
import { latLngToVec3 } from "@/lib/globe/globeUtils";
import { useVisualPrefs } from "@/hooks/useVisualPrefs";
import { useTerritory } from "@/hooks/useTerritory";
import { usePrefersReducedMotion } from "@/hooks/usePrefersReducedMotion";
import { serverNow } from "@/lib/serverClock";
import { farBuilding, farPlate, FIT, LIVING_SPOTS, PER_UNIT, planOf, SEAT, standing, STYLES, styleOf, type Drawn } from "@/lib/living/settlement";
import { LivingStage, siteKey, type CloseSite } from "@/lib/living/stage";
import { Construction, Layer, makeAssets, place, type Item, type Site } from "./GlobeBases";
import { SettlementLife } from "./SettlementLife";
import { InspectCamera } from "./InspectCamera";
import { surroundings } from "@/lib/living/light";
import { warmShaders } from "@/lib/globe/warmShaders";
import { paintAhead } from "@/lib/living/kit";
import { speck } from "@/lib/living/speck";
import { modelHeight } from "@/lib/living/view";

/** Above this height (planet radii from its centre) every settlement is a speck; below it, all but the closest. */
const SPECK_AT = 1.5, MIDDLE = 18;
const NEAR_AT = GLOBE_RADIUS * 1.42;
/** How many settlements are drawn in full, and how finely, for each graphics setting. */
const QUALITY = { low: { near: 0, texture: 512, shadow: 0 }, balanced: { near: 2, texture: 512, shadow: 1024 }, auto: { near: 2, texture: 512, shadow: 1024 }, high: { near: 3, texture: 1024, shadow: 2048 }, ultra: { near: 4, texture: 1024, shadow: 2048 } } as const;
/** The sun of a settlement, seen from its gate: high, from the left and a little in front, as the planet's own light rides. */
const SUN = new THREE.Vector3(-0.62, 0.72, 0.42).normalize();

type LivingSite = Site & { upright: THREE.Vector3; facing: THREE.Quaternion; style: ReturnType<typeof styleOf>; far: THREE.Color; close: CloseSite };
const ahead = new THREE.Vector3(), to = new THREE.Vector3();
const unit = new THREE.Matrix4(), one = new THREE.Vector3();
/** Plot units on the ground, gate to the south. */
const onGround = (s: LivingSite, scale: number) => unit.compose(s.upright, s.facing, one.setScalar(PER_UNIT * 30 * scale));

/** Far settlements are one material: parts marked as painted take the colour of whoever holds the land. */
function farMaterial() {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: "#1c2230", emissiveIntensity: 0.6, transparent: true });
  m.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute float own;").replace("#include <color_vertex>", "vColor = color;\n#ifdef USE_INSTANCING_COLOR\n  vColor *= mix(vec3(1.0), instanceColor.xyz, own);\n#endif"); };
  return m;
}

export default function LivingBases({ bases, currentPlayerId, colourOf, factionOf, biomeOf, dividedOf, onSelect }: {
  bases: MapBase[]; currentPlayerId: string | null; colourOf: (parcelId: string) => THREE.Color; factionOf: (parcelId: string) => string | null; biomeOf: (parcelId: string) => BiomeType | null; dividedOf: (parcelId: string) => boolean; onSelect: (parcelId: string) => void;
}) {
  const gl = useThree((s) => s.gl), scene = useThree((s) => s.scene);
  const { life, shadows } = useGraphics(), quality = QUALITY[graphicsChoice()], calm = useVisualPrefs().calmMap, reduced = usePrefersReducedMotion();
  const looking = useInspect(), shade = shadows && quality.shadow > 0;
  const assets = useMemo(makeAssets, []);
  const far = useMemo(() => ({ plate: farPlate(), pieces: new Map<string, THREE.BufferGeometry>(), stone: farMaterial() }), []);
  const farPiece = (type: BuildingType, level: 1 | 2 | 3) => { const k = type + level; let g = far.pieces.get(k); if (!g) far.pieces.set(k, g = farBuilding(type, level)); return g; };
  const specks = useMemo(() => new Map<string, THREE.BufferGeometry>(), []);
  const tiny = (key: string, of: () => THREE.BufferGeometry, layers?: number) => { let g = specks.get(key); if (!g) specks.set(key, g = speck(of(), layers)); return g; };
  useEffect(() => () => specks.forEach((g) => g.dispose()), [specks]);
  useEffect(() => () => {
    Object.values(assets.buildings).forEach((g) => g.dispose()); Object.values(assets).forEach((a) => (a as { dispose?: () => void }).dispose?.());
    far.plate.dispose(); far.pieces.forEach((g) => g.dispose()); far.stone.dispose();
  }, [assets, far]);

  const fullKey = fullStores(useTerritory(currentPlayerId ?? undefined).data).join();
  const full = useMemo(() => (fullKey ? fullKey.split(",") : []), [fullKey]);
  const sites: LivingSite[] = useMemo(() => bases.map((base) => {
    const s = standing(base.lat, base.lng), colour = colourOf(base.parcelId), style = styleOf(factionOf(base.parcelId)), position = latLngToVec3(base.lat, base.lng, GLOBE_RADIUS * 1.0025), biome = biomeOf(base.parcelId), ground = biome && biome !== "water" ? GROUND[biome].colour : null;
    return { base, mine: base.ownerId === currentPlayerId, colour, position, quaternion: s.quaternion, upright: s.position, facing: s.quaternion, style, far: style === "FRONTIER" ? colour : new THREE.Color(STYLES[style].paint), close: { base, style, paint: colour, ground, biome: biome ?? undefined, key: siteKey(base, style, colour.getHexString()) } };
  }), [bases, currentPlayerId, colourOf, factionOf, biomeOf]);

  const own = useMemo(() => sites.filter((s) => s.mine), [sites]);

  // ── The nearest ones, in full ──
  const stage = useRef<LivingStage | null>(null), group = useRef<THREE.Group>(null), sun = useRef<THREE.DirectionalLight>(null), sky = useRef<THREE.HemisphereLight>(null);
  const [near, setNear] = useState<readonly string[]>([]), nearRef = useRef(near), [middle, setMiddle] = useState(""), frame = useRef(0), lit = useRef(""), shown = useRef("");
  useEffect(() => () => { stage.current?.dispose(); stage.current = null; }, []);
  const env = useRef<THREE.Texture | null>(null);
  useEffect(() => () => env.current?.dispose(), []);
  const orbitLights = useRef<{ light: THREE.Light; power: number }[] | null>(null);
  useEffect(() => () => orbitLights.current?.forEach((x) => { x.light.intensity = x.power; }), []);

  // The subplots of the settlement in front, as the server lists them.
  const [front, setFront] = useState<string | null>(null), frontBase = bases.find((b) => b.parcelId === front), divided = !!front && dividedOf(front);
  const subplots = useSubplots(frontBase?.plotId, divided), lots = useMemo(() => lotsOf(subplots), [subplots]);
  const toneOf = useMemo(() => (ownerId: string) => (ownerId === frontBase?.ownerId ? null : OWNERS[[...ownerId].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7) % OWNERS.length]), [frontBase?.ownerId]);

  const slow = useRef<number[]>([]); useEffect(() => endVisit, []);
  const airy = useRef(0), paints = useRef<(() => void)[] | null>(null), warm = useRef<string | null>(null);
  const scale = useRef(1), beacons = useRef<THREE.Group>(null), waiting = useRef<THREE.Group>(null);
  useFrame(({ camera }, delta) => {
    const distance = camera.position.length(), detail = detailAt(distance), d = distance / GLOBE_RADIUS;
    scale.current = detail.buildingScale;
    assets.light.opacity = detail.settlementGlow * ramp(1.12, 1.5, d);
    assets.ground.opacity = detail.pad * ramp(1.1, 1.5, d);
    const beacon = ramp(1.8, 2.4, d); assets.marker.opacity = beacon;
    if (beacons.current) beacons.current.visible = beacon > 0.01;
    if (waiting.current) waiting.current.visible = d < 2.4 && !looking;

    // Close to the ground the settlement has a sun and a sky of its own; from orbit the planet's lights are exactly as before.
    const k = quality.near ? 1 - ramp(1.24, 1.42, d) : 0;
    orbitLights.current ??= scene.children.filter((o): o is THREE.Light => o instanceof THREE.Light && o !== sun.current && o !== sky.current).map((light) => ({ light, power: light.intensity }));
    for (const x of orbitLights.current) x.light.intensity = x.power * (1 - 0.86 * k);
    if (sun.current) sun.current.intensity = 3.4 * k;
    if (sky.current) sky.current.intensity = 0.55 * k;
    const count = frame.current++;
    if (!looking) { slow.current.length = 0; endVisit(); }
    else if (airy.current > 0.97) { slow.current.push(delta * 1000); if (slow.current.length === 24) { reportVisit(slow.current); slow.current.length = 0; } }
    // Seen from high up a settlement is a few points wide: only the closest keep their simple form, all others are specks.
    if (count % 12 === 0) { const key = d > SPECK_AT ? "" : sites.map((x) => ({ id: x.base.parcelId, d: camera.position.distanceTo(x.upright) })).sort((a, b) => a.d - b.d).slice(0, MIDDLE).map((x) => x.id).sort().join(); if (key !== middle) setMiddle(key); }
    if (!quality.near || !group.current) return;

    // While the player is still looking at the planet, everything an arrival needs is made ready, one small step at a time.
    const early = distance >= NEAR_AT, home = early && !stage.current?.close ? own[0] ?? sites[0] : null;
    if (early && !stage.current && count > 240 && count % 20 === 0) { paints.current ??= paintAhead(quality.texture); const step = paints.current.shift(); if (step) { step(); return; } }
    if (distance < NEAR_AT * 1.25 || stage.current || (home && paints.current?.length === 0)) {
      if (!stage.current) { stage.current = new LivingStage(quality.texture, quality.near > 2); group.current.add(stage.current.group); stage.current.compile = (o) => warmShaders(gl, o, camera, 8_000, scene); }
      const s = stage.current;
      if (!env.current) { env.current = surroundings(gl, { sky: "#86a8c6", horizon: "#dcbf9a", ground: "#5f4635", sun: "#ffe3b8", power: 14, at: SUN }); s.setEnvironment(env.current); }
      if (count % 12 === 0 || s.waiting) {
        camera.getWorldDirection(ahead); const eye = camera.position, focus = looking && sites.find((x) => x.base.parcelId === looking.parcelId);
        const chosen = distance < NEAR_AT ? sites.map((x) => ({ x, d: x === focus ? 0 : eye.distanceTo(x.upright) + (looking && ahead.dot(to.subVectors(x.upright, eye)) < 0 ? GLOBE_RADIUS : 0) })).filter((x) => x.d < GLOBE_RADIUS * 0.5).sort((a, b) => a.d - b.d).slice(0, quality.near).map((x) => x.x) : warm.current ? sites.filter((x) => x.base.parcelId === warm.current) : [];
        const drawn = s.show(chosen.map((x) => x.close)), key = drawn.slice().sort().join();
        if (early) { if (home && !warm.current) warm.current = home.base.parcelId; }
        else if (key !== nearRef.current.slice().sort().join()) { nearRef.current = drawn; setNear(drawn); }
        const first = chosen[0]; if (early && nearRef.current.length) { nearRef.current = []; setNear([]); } s.settle(first?.close, bases, !!first && dividedOf(first.base.parcelId)); s.district(first?.close, first?.base.parcelId === front ? lots : [], toneOf); if (!early && (first?.base.parcelId ?? null) !== front) setFront(first?.base.parcelId ?? null); s.enliven(first?.close, !!looking && life && !calm && !reduced);
        if (first && sun.current && shown.current !== first.base.parcelId) {
          shown.current = first.base.parcelId;
          sun.current.position.copy(first.upright).addScaledVector(SUN.clone().applyQuaternion(first.facing), 120 * PER_UNIT);
          sun.current.target.position.copy(first.upright); sun.current.target.updateMatrixWorld();
          sky.current?.position.copy(first.upright).normalize(); s.shadowsStale = true;
          // The painted sky turns with the settlement: its up is the plot's up.
          s.turnEnvironment(new THREE.Euler().setFromQuaternion(first.facing.clone().invert()));
        }
        lit.current = first?.base.parcelId ?? "";
      }
      if (distance < NEAR_AT * 1.25 || count % 6 === 0) s.work();
      airy.current += ((looking ? 1 : 0) - airy.current) * Math.min(1, delta * 2.2); s.setSky(airy.current * (1 - ramp(1.05, 1.12, d)));
      s.clear.value = looking?.foot ? 0.4 : 15;
      s.group.visible = distance < NEAR_AT;
      if (s.group.visible) s.step(Math.min(0.1, delta), serverNow(), new Set([looking?.parcelId ?? lit.current]), reduced || calm || !life);
      // The canvas switches shadows off again whenever the page around it is drawn anew.
      if (shade && !gl.shadowMap.enabled) { gl.shadowMap.enabled = true; gl.shadowMap.type = THREE.PCFSoftShadowMap; s.shadowsStale = true; }
      if (s.shadowsStale && gl.shadowMap.enabled && quality.shadow && sun.current) { sun.current.shadow.needsUpdate = true; s.shadowsStale = false; }
    }
  });
  useEffect(() => {
    gl.localClippingEnabled = true;
    // A sun that throws shadows changes how every surface is prepared; the planet's close-up ground waits for this sign (GlobeTerrain).
    scene.userData.sunOfSettlements = shade; 
    if (shade) { gl.shadowMap.enabled = true; gl.shadowMap.type = THREE.PCFSoftShadowMap; }
    const l = sun.current; // The frame set below counts only after this; without it the settlement is smaller than one point of the shadow picture.
    if (l) { l.shadow.autoUpdate = false; l.shadow.camera.updateProjectionMatrix(); l.shadow.needsUpdate = true; }
    return () => { gl.localClippingEnabled = false; scene.userData.sunOfSettlements = false; };
  }, [gl, scene, shade]);

  // The belt of subplots needs a wider shadow picture.
  const reach = (divided ? 38 : 30) * PER_UNIT;
  useEffect(() => { sun.current?.shadow.camera.updateProjectionMatrix(); if (stage.current) stage.current.shadowsStale = true; }, [reach]);

  // ── All of them, simply ──
  const layers = useMemo(() => {
    const skip = new Set(near), rest = sites.filter((s) => !skip.has(s.base.parcelId)), close = new Set(middle.split(",")), pieces = new Map<string, { small: boolean; type: BuildingType; level: 1 | 2 | 3; items: Item[] }>();
    for (const site of rest) for (const b of planOf(site.base).built) { const small = !close.has(site.base.parcelId), k = b.type + b.level + (small ? "~" : ""); let p = pieces.get(k); if (!p) pieces.set(k, p = { ...b, small, items: [] }); p.items.push({ site, colour: site.far, matrix: (u) => onGround(site, u) }); }
    const spread = (s: Site) => 1.9 + 0.09 * Object.values(s.base.buildings).reduce((n, l) => n + (l ?? 0), 0);
    return {
      pieces: [...pieces.entries()].sort(([a], [b]) => a.localeCompare(b)),
      plates: rest.map((site): Item => ({ site, colour: site.far, matrix: (u) => onGround(site, u) })),
      pads: sites.map((site): Item => ({ site, colour: site.colour, matrix: (u) => place(site, u, 0, 0, 0, 0.94, 1, 0.94) })),
      lights: sites.map((site): Item => ({ site, colour: site.colour, matrix: (u) => place(site, u, 0, 0.01, 0, spread(site), 1, spread(site)) })),
      waiting: sites.filter((s) => s.mine && full.includes(s.base.parcelId)).map((site): Item => ({ site, matrix: (u) => place(site, u, 0, 0.6, 0, 0.5, 0.5, 0.5) })),
      beacons: sites.filter((s) => s.mine).map((site): Item => ({ site, matrix: (u) => place(site, u, 0, 0, 0, 1, 1, 1) })),
      rising: rest.filter((s) => s.base.constructing),
    };
  }, [sites, near, full, middle]);

  return (
    <group>
      <directionalLight ref={sun} intensity={0} color="#ffe4bf" castShadow={shade} shadow-mapSize-width={quality.shadow || 512} shadow-mapSize-height={quality.shadow || 512} shadow-bias={-0.0006} shadow-normalBias={0.05 * PER_UNIT}
        shadow-camera-left={-reach} shadow-camera-right={reach} shadow-camera-top={reach} shadow-camera-bottom={-reach} shadow-camera-near={10 * PER_UNIT} shadow-camera-far={240 * PER_UNIT} />
      <hemisphereLight ref={sky} intensity={0} color="#a9c2dd" groundColor="#6b4d39" />
      <group ref={group} />
      <Layer items={layers.pads} geometry={assets.pad} material={assets.ground} scale={scale} onSelect={onSelect} />
      <Layer items={layers.lights} geometry={assets.disc} material={assets.light} scale={scale} />
      <Layer items={layers.plates} geometry={far.plate} material={far.stone} scale={scale} onSelect={onSelect} />
      {layers.pieces.map(([key, p]) => <Layer key={key} items={p.items} geometry={p.small ? tiny(key, () => farPiece(p.type, p.level)) : farPiece(p.type, p.level)} material={far.stone} scale={scale} onSelect={onSelect} />)}
      <group ref={beacons}>
        <Layer items={layers.beacons} geometry={assets.beacon} material={assets.marker} scale={scale} />
        <Layer items={layers.beacons} geometry={assets.stem} material={assets.marker} scale={scale} />
      </group>
      {layers.rising.map((site) => { const plan = planOf(site.base).rising!; return plan.from ? null : <Construction key={site.base.parcelId} site={site} scale={scale} assets={{ ...assets, buildings: { [plan.type]: farPiece(plan.type, plan.to as 1 | 2 | 3) } }} spots={LIVING_SPOTS} seated />; })}
      {near.map((id) => { const site = sites.find((s) => s.base.parcelId === id); return site ? <Buildings key={id} site={site} /> : null; })}
      {!calm && full.length > 0 && <group ref={waiting}><Layer items={layers.waiting} geometry={assets.beacon} material={assets.full} scale={scale} onSelect={onSelect} /></group>}
      {!calm && life && !looking && <SettlementLife sites={own} spots={LIVING_SPOTS} />}
      <InspectCamera bases={bases} land={() => stage.current?.land ?? null} lots={looking && looking.parcelId === front && divided ? lots.filter((l) => l.ownerId).map((l) => l.index) : null} />
      {frontBase && looking && lots.length > 0 && <Lots site={sites.find((s) => s.base.parcelId === front)!} lots={lots} others={() => stage.current?.neighbours ?? []} />}
    </group>
  );
}

/** Quiet paints for the owners of subplots other than the settlement's own. */
const OWNERS = ["#c08a2e", "#3f7fb0", "#9a4d6d", "#4f8a5a", "#8a6bb0", "#b0603a"];
/** What a pointer can hit in the belt: one invisible box for each subplot. */
function Lots({ site, lots, others }: { site: LivingSite; lots: readonly Lot[]; others: () => readonly { x: number; z: number }[] }) {
  return (
    <group position={site.upright} quaternion={site.facing} scale={PER_UNIT}>
      {lots.map((l) => { const p = placeOf(l.index, others()); return p.size > 0 && (
        <mesh key={l.index} geometry={box} material={unseen} position={[p.x, 1, p.z]} rotation={[0, p.yaw, 0]} scale={[WIDE * p.size, l.use ? 3.4 : 1, DEEP * p.size]} renderOrder={BASE_RENDER_ORDER}
          onClick={(e) => { if (e.delta > 6) return; e.stopPropagation(); changeInspect({ lot: l.index }); }} />
      ); })}
    </group>
  );
}
const box = new THREE.BoxGeometry(1, 1, 1), unseen = new THREE.MeshBasicMaterial({ visible: false });
/** What a pointer can hit on a settlement drawn in full: one invisible box for each building that stands there. */
function Buildings({ site }: { site: LivingSite }) {
  const built: Drawn[] = planOf(site.base).built;
  return (
    <group position={site.upright} quaternion={site.facing} scale={PER_UNIT}>
      {built.map((b) => { const seat = SEAT[b.type], h = Math.min(16, modelHeight(b.type, b.level)) * FIT, w = 13.5 * FIT; return (
        <mesh key={b.type} geometry={box} material={unseen} position={[seat.x, h / 2, seat.z]} scale={[w, h, w]} renderOrder={BASE_RENDER_ORDER}
          onClick={(e) => { if (e.delta > 6) return; e.stopPropagation(); inspect(site.base.parcelId, b.type); }} />
      ); })}
    </group>
  );
}
