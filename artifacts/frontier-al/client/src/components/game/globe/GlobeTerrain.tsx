import * as THREE from "three";
import { useEffect, useMemo } from "react";
import { useFrame, useLoader, useThree } from "@react-three/fiber";
import { GLOBE_RADIUS } from "@/lib/globe/globeConstants";
import { ramp } from "@/lib/globe/lod";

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
// always lit while the far limb falls into shade. Relief comes from the painted
// map's own light and dark; fine grain fades in where the map runs out of pixels.
const fragment = `
  uniform sampler2D albedoMap;
  uniform float uClose;
  varying vec2 vUv;
  varying vec3 vPos;
  varying vec3 vNormal;
  varying vec3 vEast;
  varying vec3 vNorth;
  varying vec3 vView;

  float hash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
  }
  float noise(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
               mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }
  float lum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
  // The painted map's left and right edges do not match, so near that meridian
  // cross-fade to the middle of the map, which is continuous there.
  vec3 surface(vec2 uv) {
    float seam = 1.0 - smoothstep(0.0, 0.06, min(uv.x, 1.0 - uv.x));
    return mix(texture2D(albedoMap, uv).rgb, texture2D(albedoMap, uv + vec2(0.5, 0.0)).rgb, seam);
  }

  void main() {
    vec3 colour = surface(vUv);
    float height = lum(colour);
    float east = lum(surface(vUv + vec2(1.0 / 1536.0, 0.0))) - height;
    float north = lum(surface(vUv + vec2(0.0, 1.0 / 1024.0))) - height;

    if (uClose > 0.001) {
      float grain = noise(vPos * 90.0) * 0.65 + noise(vPos * 240.0) * 0.35;
      colour *= 1.0 + (grain - 0.5) * 0.55 * uClose;
    }

    vec3 n = normalize(vNormal - (vEast * east + vNorth * north) * 2.2);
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
  const gl = useThree((s) => s.gl);

  useEffect(() => {
    if (!albedoTex) return;
    albedoTex.colorSpace = THREE.SRGBColorSpace;
    albedoTex.wrapS = THREE.RepeatWrapping;
    albedoTex.anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy());
    albedoTex.needsUpdate = true;
  }, [albedoTex, gl]);

  const uniforms = useMemo(() => ({
    albedoMap: { value: albedoTex },
    uClose: { value: 0 },
  }), [albedoTex]);

  useFrame(({ camera }) => {
    uniforms.uClose.value = ramp(2.4, 1.45, camera.position.length() / GLOBE_RADIUS);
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
