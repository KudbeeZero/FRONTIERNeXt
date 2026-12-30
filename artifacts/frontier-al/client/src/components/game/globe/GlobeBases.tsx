/**
 * What has been built, drawn on the planet. Each settlement has a pad in its
 * faction's colour, a soft light that carries it at long range, one model per
 * building, and a scaffold that fills in while something is under construction.
 * One instanced draw per building type, however many settlements there are.
 */
import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import * as THREE from "three";
import { BUILDING_TYPES, type BuildingType, type MapBase } from "@shared/territory";
import { latLngToVec3 } from "@/lib/globe/globeUtils";
import { BASE_RENDER_ORDER, GLOBE_RADIUS } from "@/lib/globe/globeConstants";
import { SPOTS, buildingGeometries, levelScale } from "@/lib/globe/buildingModels";
import { detailAt, ramp } from "@/lib/globe/lod";
import { useVisualPrefs } from "@/hooks/useVisualPrefs";
import { useTerritory } from "@/hooks/useTerritory";
import { fullStores } from "@/lib/globe/settlementLife";
import { SettlementLife } from "./SettlementLife";
import { serverNow } from "@/lib/serverClock";
import { useGraphics } from "@/lib/globe/graphics";

/** Half the width of a plot. */
const UNIT = GLOBE_RADIUS * 0.013;
const UP = new THREE.Vector3(0, 1, 0);

export interface Site {
  base: MapBase;
  mine: boolean;
  colour: THREE.Color;
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
}

const matrix = new THREE.Matrix4();
const local = new THREE.Matrix4();
const still = new THREE.Quaternion();
const size = new THREE.Vector3();
const offset = new THREE.Vector3();

/** site × (offset on the plot) × (own size), in plot units scaled by `scale`. */
export function place(site: Site, scale: number, x: number, y: number, z: number, sx: number, sy: number, sz: number) {
  matrix.compose(site.position, site.quaternion, size.setScalar(UNIT * scale));
  return matrix.multiply(local.compose(offset.set(x, y, z), still, size.set(sx, sy, sz)));
}

/** A round, soft-edged light, made once. */
function glowTexture(): THREE.DataTexture {
  const n = 64;
  const data = new Uint8Array(n * n * 4);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const d = Math.hypot(i + 0.5 - n / 2, j + 0.5 - n / 2) / (n / 2);
      data.set([255, 255, 255, Math.round(255 * Math.max(0, 1 - d) ** 2)], (j * n + i) * 4);
    }
  }
  const texture = new THREE.DataTexture(data, n, n);
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

const flat = (geometry: THREE.BufferGeometry) => geometry.rotateX(-Math.PI / 2);

export interface Item {
  site: Site;
  matrix: (scale: number) => THREE.Matrix4;
  colour?: THREE.Color;
}

/** One instanced mesh whose instances follow the settlement size for the camera distance. */
export function Layer({ items, geometry, material, scale, onSelect }: {
  items: Item[];
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  scale: React.MutableRefObject<number>;
  onSelect?: (parcelId: string) => void;
}) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const drawn = useRef(0);
  const capacity = Math.max(16, 2 ** Math.ceil(Math.log2(items.length || 1)));

  const write = () => {
    const mesh = ref.current;
    if (!mesh) return;
    drawn.current = scale.current;
    items.forEach((item, i) => {
      mesh.setMatrixAt(i, item.matrix(scale.current));
      if (item.colour) mesh.setColorAt(i, item.colour);
    });
    mesh.count = items.length;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  };
  useLayoutEffect(write, [items, capacity]);
  useFrame(() => {
    if (Math.abs(scale.current - drawn.current) > 0.02) write();
  });

  return (
    <instancedMesh
      key={capacity}
      ref={ref}
      args={[geometry, material, capacity]}
      renderOrder={BASE_RENDER_ORDER}
      raycast={onSelect ? THREE.InstancedMesh.prototype.raycast : () => null}
      onClick={onSelect && ((e: ThreeEvent<MouseEvent>) => {
        const item = items[e.instanceId ?? -1];
        if (!item || e.delta > 6) return;
        e.stopPropagation();
        onSelect(item.site.base.parcelId);
      })}
    />
  );
}

/** The building going up: it rises with progress inside a scaffold, over a turning ring. */
export function Construction({ site, scale, assets, spots = SPOTS, seated = false }: {
  site: Site; scale: React.MutableRefObject<number>; assets: Pick<Assets, "amber" | "ring" | "ring3d" | "scaffold" | "model"> & { buildings: Partial<Record<BuildingType, THREE.BufferGeometry>> };
  spots?: Record<BuildingType, [number, number]>;
  /** The model already stands in its place on the plot and has its own height for every level. */
  seated?: boolean;
}) {
  const model = useRef<THREE.Mesh>(null);
  const scaffold = useRef<THREE.LineSegments>(null);
  const ring = useRef<THREE.Mesh>(null);
  const type = site.base.constructing!;
  const [x, z] = spots[type];

  useFrame(({ clock }) => {
    const c = site.base.construction;
    const progress = c ? Math.min(1, Math.max(0, (serverNow() - c.startedAt) / (c.completesAt - c.startedAt))) : 0.5;
    const [sx, sy, sz] = seated ? [1, 1, 1] : levelScale(c?.level ?? 1);
    const rise = 0.15 + 0.85 * progress;
    const unit = scale.current;
    if (model.current) {
      model.current.matrix.copy(seated ? place(site, unit, 0, 0, 0, 1, rise, 1) : place(site, unit, x, 0.06, z, sx, sy * rise, sz));
    }
    if (scaffold.current) {
      const top = type === "headquarters" ? 1.6 * sy : 0.62 * sy;
      scaffold.current.matrix.copy(place(site, unit, x, 0.06 + (top * rise) / 2, z, 0.74 * sx, top * rise, 0.74 * sz));
    }
    if (ring.current) {
      const pulse = (seated ? 0.52 : 1) + (seated ? 0.02 : 0.1) * Math.sin(clock.elapsedTime * (seated ? 2 : 4));
      ring.current.matrix.copy(place(site, unit, x, 0.09, z, pulse, 1, pulse));
      ring.current.matrix.multiply(local.makeRotationY(clock.elapsedTime * 1.4));
    }
  });

  return (
    <>
      <mesh ref={model} matrixAutoUpdate={false} geometry={assets.buildings[type]} material={assets.model} renderOrder={BASE_RENDER_ORDER} />
      {!seated && <lineSegments ref={scaffold} matrixAutoUpdate={false} geometry={assets.scaffold} material={assets.amber} renderOrder={BASE_RENDER_ORDER} />}
      <mesh ref={ring} matrixAutoUpdate={false} geometry={assets.ring} material={assets.ring3d} renderOrder={BASE_RENDER_ORDER} />
    </>
  );
}

export function makeAssets() {
  const glow = glowTexture();
  return {
    buildings: buildingGeometries(),
    pad: flat(new THREE.CircleGeometry(1.12, 6)),
    disc: flat(new THREE.PlaneGeometry(2, 2)),
    beacon: new THREE.OctahedronGeometry(0.42).translate(0, 3.6, 0),
    stem: new THREE.CylinderGeometry(0.035, 0.035, 1.5, 5).translate(0, 2.4, 0),
    scaffold: new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1, 2, 2, 2)),
    ring: flat(new THREE.RingGeometry(0.42, 0.54, 24, 1, 0, Math.PI * 1.6)),
    model: new THREE.MeshLambertMaterial({ vertexColors: true, emissive: "#1c2230", transparent: true }),
    ground: new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.55, depthWrite: false, toneMapped: false }),
    light: new THREE.MeshBasicMaterial({ map: glow, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }),
    marker: new THREE.MeshBasicMaterial({ color: "#22d3ee", transparent: true, toneMapped: false }),
    full: new THREE.MeshBasicMaterial({ color: "#fbbf24", toneMapped: false }),
    amber: new THREE.LineBasicMaterial({ color: "#fbbf24", transparent: true, toneMapped: false }),
    ring3d: new THREE.MeshBasicMaterial({ color: "#fbbf24", transparent: true, side: THREE.DoubleSide, toneMapped: false }),
    glow,
  };
}
type Assets = ReturnType<typeof makeAssets>;

export function GlobeBases({ bases, currentPlayerId, colourOf, onSelect }: {
  bases: MapBase[];
  currentPlayerId: string | null;
  /** The owner's faction or player colour. */
  colourOf: (parcelId: string) => THREE.Color;
  onSelect: (parcelId: string) => void;
}) {
  const assets = useMemo(makeAssets, []);
  useEffect(() => () => {
    Object.values(assets.buildings).forEach((g) => g.dispose());
    Object.values(assets).forEach((a) => (a as { dispose?: () => void }).dispose?.());
  }, [assets]);
  const scale = useRef(1);
  const calm = useVisualPrefs().calmMap, { life } = useGraphics();
  // The player's own stores, already loaded for the base window; the map asks for nothing more.
  const fullKey = fullStores(useTerritory(currentPlayerId ?? undefined).data).join();
  const full = useMemo(() => (fullKey ? fullKey.split(",") : []), [fullKey]);
  const waiting = useRef<THREE.Group>(null);

  const sites: Site[] = useMemo(() => bases.map((base) => {
    const position = latLngToVec3(base.lat, base.lng, GLOBE_RADIUS * 1.011);
    return {
      base,
      mine: base.ownerId === currentPlayerId,
      colour: colourOf(base.parcelId),
      position,
      quaternion: new THREE.Quaternion().setFromUnitVectors(UP, position.clone().normalize()),
    };
  }), [bases, currentPlayerId, colourOf]);

  const layers = useMemo(() => {
    const built = Object.fromEntries(BUILDING_TYPES.map((type) => {
      const [x, z] = SPOTS[type];
      const items: Item[] = sites
        // The level being built is drawn by the scaffold instead.
        .filter((s) => (s.base.buildings[type] ?? 0) > 0 && s.base.constructing !== type)
        .map((site) => {
          const [sx, sy, sz] = levelScale(site.base.buildings[type]!);
          return { site, matrix: (u: number) => place(site, u, x, 0.06, z, sx, sy, sz) };
        });
      return [type, items];
    })) as Record<BuildingType, Item[]>;
    const spread = (s: Site) => 1.9 + 0.09 * Object.values(s.base.buildings).reduce((n, l) => n + (l ?? 0), 0);
    return {
      built,
      pads: sites.map((site): Item => ({ site, colour: site.colour, matrix: (u) => place(site, u, 0, 0.02, 0, 1, 1, 1) })),
      lights: sites.map((site): Item => ({ site, colour: site.colour, matrix: (u) => place(site, u, 0, 0.03, 0, spread(site), 1, spread(site)) })),
      // Higher than the beacon, so the two are told apart by place and size as well as by colour.
      waiting: sites.filter((s) => s.mine && full.includes(s.base.parcelId)).map((site): Item => ({ site, matrix: (u) => place(site, u, 0, 1.1, 0, 0.8, 0.8, 0.8) })),
      beacons: sites.filter((s) => s.mine).map((site): Item => ({ site, matrix: (u) => place(site, u, 0, 0, 0, 1, 1, 1) })),
    };
  }, [sites, full]);

  const own = useMemo(() => sites.filter((s) => s.mine), [sites]);
  const beacons = useRef<THREE.Group>(null);
  useFrame(({ camera }) => {
    const distance = camera.position.length();
    const detail = detailAt(distance);
    scale.current = detail.buildingScale;
    assets.light.opacity = detail.settlementGlow;
    assets.ground.opacity = detail.pad;
    // Beacons help find your land from orbit; up close they would be in the way.
    const beacon = ramp(1.8, 2.4, distance / GLOBE_RADIUS);
    assets.marker.opacity = beacon;
    if (beacons.current) beacons.current.visible = beacon > 0.01;
    if (waiting.current) waiting.current.visible = distance < GLOBE_RADIUS * 2.4;
  });

  return (
    <group>
      <Layer items={layers.pads} geometry={assets.pad} material={assets.ground} scale={scale} onSelect={onSelect} />
      <Layer items={layers.lights} geometry={assets.disc} material={assets.light} scale={scale} />
      {BUILDING_TYPES.map((type) => (
        <Layer key={type} items={layers.built[type]} geometry={assets.buildings[type]} material={assets.model} scale={scale} onSelect={onSelect} />
      ))}
      <group ref={beacons}>
        <Layer items={layers.beacons} geometry={assets.beacon} material={assets.marker} scale={scale} />
        <Layer items={layers.beacons} geometry={assets.stem} material={assets.marker} scale={scale} />
      </group>
      {sites.filter((s) => s.base.constructing).map((site) => (
        <Construction key={site.base.parcelId} site={site} scale={scale} assets={assets} />
      ))}
      {!calm && full.length > 0 && (
        <group ref={waiting}><Layer items={layers.waiting} geometry={assets.beacon} material={assets.full} scale={scale} onSelect={onSelect} /></group>
      )}
      {!calm && life && <SettlementLife sites={own} />}
    </group>
  );
}
