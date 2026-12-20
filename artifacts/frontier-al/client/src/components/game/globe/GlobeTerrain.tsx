import * as THREE from "three";
import { useEffect, useMemo } from "react";
import { useFrame, useLoader, useThree } from "@react-three/fiber";
import { GLOBE_RADIUS } from "@/lib/globe/globeConstants";
import { terrainDetailAt } from "@/lib/globe/lod";

const vertex = `
  varying vec2 vUv;
  varying vec3 vPos;
  varying vec3 vNormal;
  varying vec3 vEast;
  varying vec3 vNorth;
  varying vec3 vView;
  void main() {
    vUv = uv;
    vPos = position;
    vec3 n = normalize(position);
    vec3 east = normalize(cross(vec3(0.0, 1.0, 0.0), n) + vec3(1e-5, 0.0, 0.0));
    vNormal = normalize(normalMatrix * n);
    vEast = normalize(normalMatrix * east);
    vNorth = normalize(normalMatrix * cross(n, east));
    vec4 eye = modelViewMatrix * vec4(position, 1.0);
    vView = -eye.xyz;
    gl_Position = projectionMatrix * eye;
  }
`;

// The sun rides with the camera, up and to the left, so the side being played is
// always lit while the far limb falls into shade. Close material detail is
// anchored in 3D and follows the painted map's sand, vegetation, and stone hues.
const fragment = `
  uniform sampler2D albedoMap;
  uniform sampler2D detailMap;
  uniform float uClose;
  varying vec2 vUv;
  varying vec3 vPos;
  varying vec3 vNormal;
  varying vec3 vEast;
  varying vec3 vNorth;
  varying vec3 vView;

  float lum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
  // The painted map's left and right edges do not match, so near that meridian
  // cross-fade to the middle of the map, which is continuous there.
  vec3 surface(vec2 uv) {
    float seam = 1.0 - smoothstep(0.0, 0.06, min(uv.x, 1.0 - uv.x));
    return mix(texture2D(albedoMap, uv).rgb, texture2D(albedoMap, uv + vec2(0.5, 0.0)).rgb, seam);
  }
  float materialPattern(vec3 p, float band) {
    // Keep the authored motifs large enough to resolve at the closest camera
    // stop. Higher frequencies collapse into stipple on the source albedo.
    float scale = 28.0;
    vec3 weights = pow(abs(p), vec3(4.0));
    weights /= max(weights.x + weights.y + weights.z, 0.0001);
    float xRow = (band + 0.01 + fract(p.z * scale) * 0.98) / 3.0;
    float yRow = (band + 0.01 + fract(p.z * scale) * 0.98) / 3.0;
    float zRow = (band + 0.01 + fract(p.y * scale) * 0.98) / 3.0;
    float x = texture2D(detailMap, vec2(fract(p.y * scale), xRow)).r;
    float y = texture2D(detailMap, vec2(fract(p.x * scale), yRow)).r;
    float z = texture2D(detailMap, vec2(fract(p.x * scale), zRow)).r;
    return x * weights.x + y * weights.y + z * weights.z;
  }

  void main() {
    vec3 colour = surface(vUv);
    float height = lum(colour);
    float east = lum(surface(vUv + vec2(1.0 / 1536.0, 0.0))) - height;
    float north = lum(surface(vUv + vec2(0.0, 1.0 / 1024.0))) - height;
    vec3 detailNormal = vec3(0.0);

    if (uClose > 0.001) {
      vec3 p = normalize(vPos);
      float blueDominance = smoothstep(0.025, 0.18, colour.b - max(colour.r, colour.g));
      float land = 1.0 - blueDominance;
      float sand = smoothstep(0.045, 0.22, colour.r - colour.b) * land;
      float vegetation = smoothstep(0.025, 0.13, colour.g - colour.r) * (1.0 - sand) * land;
      float stone = max(0.0, land - sand - vegetation);

      // The authored atlas contains dunes, clustered ground cover, and fractured
      // stone. Triplanar sampling keeps each material continuous over the globe;
      // weighted transitions avoid sharp material changes at painted biome edges.
      float materialWeight = max(sand + vegetation + stone, 0.0001);
      float pattern = (
        materialPattern(p, 0.0) * sand
        + materialPattern(p, 1.0) * vegetation
        + materialPattern(p, 2.0) * stone
      ) / materialWeight;
      float relief = (pattern - 0.5) * land;
      colour *= 1.0 + relief * 0.9 * uClose;
      detailNormal = (vEast * dFdx(relief) + vNorth * dFdy(relief)) * 2.0;
    }

    vec3 n = normalize(vNormal - (vEast * east + vNorth * north) * 2.2 - detailNormal * uClose);
    float sun = max(dot(n, normalize(vec3(-0.5, 0.45, 0.74))), 0.0);
    colour = mix(vec3(lum(colour)), colour, 1.12) * (0.34 + 0.92 * sun);

    float limb = pow(1.0 - max(dot(normalize(vNormal), normalize(vView)), 0.0), 3.0);
    colour = mix(colour, vec3(0.16, 0.42, 0.95), limb * 0.75);

    gl_FragColor = vec4(colour, 1.0);
    // The sampler returns linear colour (the texture is sRGB), so it has to be
    // converted back on output or the painted art renders far too dark.
    #include <colorspace_fragment>
  }
`;

/** Planet surface. */
export function GlobeTerrain() {
  const albedoTex = useLoader(THREE.TextureLoader, "/textures/planets/ascendancy/planet_albedo.png");
  const detailTex = useLoader(THREE.TextureLoader, "/textures/planets/ascendancy/ground_detail.svg");
  const gl = useThree((s) => s.gl);

  useEffect(() => {
    if (!albedoTex) return;
    albedoTex.colorSpace = THREE.SRGBColorSpace;
    albedoTex.wrapS = THREE.RepeatWrapping;
    albedoTex.anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy());
    albedoTex.needsUpdate = true;
    detailTex.colorSpace = THREE.NoColorSpace;
    detailTex.minFilter = THREE.LinearMipmapLinearFilter;
    detailTex.magFilter = THREE.LinearFilter;
    detailTex.anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy());
    detailTex.needsUpdate = true;
  }, [albedoTex, detailTex, gl]);

  const uniforms = useMemo(() => ({
    albedoMap: { value: albedoTex },
    detailMap: { value: detailTex },
    uClose: { value: 0 },
  }), [albedoTex, detailTex]);

  useFrame(({ camera }) => {
    uniforms.uClose.value = terrainDetailAt(camera.position.length() / GLOBE_RADIUS);
  });

  return (
    <mesh renderOrder={0}>
      <sphereGeometry args={[GLOBE_RADIUS, 128, 64]} />
      <shaderMaterial
        uniforms={uniforms}
        vertexShader={vertex}
        fragmentShader={fragment}
        polygonOffset
        polygonOffsetFactor={1}
        polygonOffsetUnits={1}
      />
    </mesh>
  );
}
