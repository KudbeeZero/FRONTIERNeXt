import * as THREE from "three";
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { useFrame, useLoader, useThree } from "@react-three/fiber";
import { GLOBE_RADIUS } from "@/lib/globe/globeConstants";
import { GROUND, nearestSite, type GroundSite } from "@/lib/globe/groundTint";
import { inspecting } from "@/lib/globe/inspect";
import { groundDetailAt, regionDetailAt, terrainDetailAt } from "@/lib/globe/lod";
import { terrainFragment, terrainVertex } from "@/lib/globe/terrainShader";
import { warmShaders } from "@/lib/globe/warmShaders";
import { FIRST_PLANET, smallPlanetFirst, useGraphics } from "@/lib/globe/graphics";

const NO_SITES: readonly GroundSite[] = [];

/** Planet surface. `sites`: settlements whose real terrain shows up close. */
export function GlobeTerrain({ sites = NO_SITES }: { sites?: readonly GroundSite[] }) {
  const { planet, anisotropy } = useGraphics();
  // The picture on screen stays until the next one has arrived, so the planet is never blank in between.
  const [first, setFirst] = useState(smallPlanetFirst);
  useEffect(() => setFirst(false), []);
  const shown = useDeferredValue(first ? FIRST_PLANET : planet);
  const albedoTex = useLoader(THREE.TextureLoader, shown);
  const detailTex = useLoader(THREE.TextureLoader, "/textures/planets/ascendancy/ground_detail.svg");
  const gl = useThree((s) => s.gl), scene = useThree((s) => s.scene), camera = useThree((s) => s.camera);
  const mesh = useRef<THREE.Mesh>(null);

  useEffect(() => {
    if (!albedoTex) return;
    albedoTex.colorSpace = THREE.SRGBColorSpace;
    albedoTex.wrapS = THREE.RepeatWrapping;
    albedoTex.anisotropy = Math.min(anisotropy, gl.capabilities.getMaxAnisotropy());
    albedoTex.needsUpdate = true;
    detailTex.colorSpace = THREE.NoColorSpace;
    detailTex.minFilter = THREE.LinearMipmapLinearFilter;
    detailTex.magFilter = THREE.LinearFilter;
    detailTex.anisotropy = Math.min(anisotropy, gl.capabilities.getMaxAnisotropy());
    detailTex.needsUpdate = true;
  }, [albedoTex, detailTex, gl, anisotropy]);

  // Made once: a new picture is put into the same surface, which would otherwise have to be prepared again.
  const uniforms = useMemo(() => ({
    albedoMap: { value: albedoTex },
    detailMap: { value: detailTex },
    uClose: { value: 0 },
    uGround: { value: 0 },
    uRegion: { value: 0 },
    uSite: { value: new THREE.Vector3(0, 1, 0) },
    uSiteColour: { value: new THREE.Color() },
    uSiteLand: { value: 1 },
    uSiteOn: { value: 0 },
  }), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { uniforms.albedoMap.value = albedoTex; uniforms.detailMap.value = detailTex; }, [uniforms, albedoTex, detailTex]);

  /** One surface for orbit, ready at once, and one with the close-up ground, prepared while the first is on screen. */
  const surface = useMemo(() => {
    const make = (closeUp: boolean) => new THREE.ShaderMaterial({ uniforms, vertexShader: terrainVertex, fragmentShader: terrainFragment(closeUp), polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    return { orbit: make(false), close: make(true), asked: "", ready: false };
  }, [uniforms]);
  useEffect(() => () => { surface.orbit.dispose(); surface.close.dispose(); }, [surface]);

  useFrame(({ camera: eye }) => {
    const light = scene.userData.sunOfSettlements && gl.shadowMap.enabled ? "with shadows" : "plain";
    if (surface.asked !== light) {
      surface.asked = light; surface.ready = false;
      const sample = new THREE.Mesh(mesh.current!.geometry, surface.close);
      void warmShaders(gl, sample, camera, 30_000, scene).then(() => { if (surface.asked === light) surface.ready = true; });
    }

    uniforms.uClose.value = terrainDetailAt(eye.position.length() / GLOBE_RADIUS);
    uniforms.uGround.value = groundDetailAt(eye.position.length() / GLOBE_RADIUS);
    uniforms.uRegion.value = regionDetailAt(eye.position.length() / GLOBE_RADIUS);
    // Exactly the same picture while no close-up detail shows, so the change of surface cannot be seen.
    mesh.current!.material = surface.ready && uniforms.uClose.value > 0 ? surface.close : surface.orbit;
    const site = uniforms.uGround.value > 0 ? nearestSite(sites, eye.position, inspecting()?.parcelId) : null;
    uniforms.uSiteOn.value = site ? 1 : 0;
    if (site) {
      uniforms.uSite.value.copy(site.direction);
      uniforms.uSiteColour.value.set(GROUND[site.biome].colour);
      uniforms.uSiteLand.value = GROUND[site.biome].land;
    }
  });

  return (
    <mesh ref={mesh} renderOrder={0} material={surface.orbit}>
      <sphereGeometry args={[GLOBE_RADIUS, 128, 64]} />
    </mesh>
  );
}
