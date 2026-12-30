export const terrainVertex = `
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
  uniform float uGround;
  uniform float uRegion;
  uniform vec3 uSite;
  uniform vec3 uSiteColour;
  uniform float uSiteLand;
  uniform float uSiteOn;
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
#ifdef CLOSE_UP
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

  // Standing over a settlement the painted map has run out of detail (one texel is wider than a building), so fine
  // ground is made here. Fixed to the planet, so it does not swim.
  float hash(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.zyx + 31.32);
    return fract((p.x + p.y) * p.z);
  }
  float grain(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
      mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
  // Hills, rubble and grit: each size only just resolved at the closest camera stop.
  float ground(vec3 p) {
    return grain(p * 210.0) * 0.4 + grain(p * 620.0) * 0.32 + grain(p * 1700.0) * 0.28;
  }

  // Seen from Region height: ridges, hills and woods, each large enough to be drawn crisply at that distance.
  float land3(vec3 p) {
    return grain(p * 55.0) * 0.5 + grain(p * 150.0 + 3.0) * 0.3 + grain(p * 420.0 + 9.0) * 0.2;
  }

#endif

  void main() {
    vec3 colour = surface(vUv);
    float height = lum(colour);
    float east = lum(surface(vUv + vec2(1.0 / 1536.0, 0.0))) - height;
    float north = lum(surface(vUv + vec2(0.0, 1.0 / 1024.0))) - height;
    vec3 detailNormal = vec3(0.0);
    vec3 slope = vec3(0.0);

#ifdef CLOSE_UP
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
      colour *= 1.0 + relief * 0.9 * uClose * (1.0 - 0.7 * uGround);
      detailNormal = (vEast * dFdx(relief) + vNorth * dFdy(relief)) * 2.0;

      if (uGround > 0.001) {
        vec3 q = p + 2.0;
        // The painted map is only a colour guide here: its regional average, without the smeared brush marks.
        vec3 region = texture2D(albedoMap, vUv, 4.0).rgb;
        colour = mix(colour, region * (0.8 + 0.45 * height / max(lum(region), 0.02)), 0.8 * uGround);
        // Round a settlement the plot's own terrain wins over the painting, with a ragged edge where the two meet.
        float here = uSiteOn * uGround * (1.0 - smoothstep(0.07, 0.17, distance(p, uSite) + (grain(q * 60.0) - 0.5) * 0.06));
        colour = mix(colour, uSiteColour * (0.74 + 0.28 * grain(q * 45.0)), here * 0.9);
        land = mix(land, uSiteLand, here);
        float strength = uGround * mix(0.25, 1.0, land); // water keeps only a faint ripple
        float g = ground(q);
        colour *= 1.0 + (g - 0.5) * 1.5 * strength;
        // Bare earth in the hollows, and ground cover in clumps where the map is green.
        colour = mix(colour, colour * vec3(1.3, 1.04, 0.74), smoothstep(0.52, 0.72, grain(q * 95.0)) * 0.6 * strength * land);
        float cover = smoothstep(0.5, 0.62, grain(q * 150.0 + 7.0)) * smoothstep(0.3, 0.75, grain(q * 1500.0)) * land * (1.0 - sand);
        colour = mix(colour, colour * vec3(0.42, 0.62, 0.4), cover * 0.6 * strength);
        // The slope is worked out from neighbouring points, not neighbouring pixels, so the light on it stays smooth.
        vec3 e = normalize(cross(vec3(0.0, 1.0, 0.0), p) + vec3(1e-5, 0.0, 0.0));
        vec3 o = cross(p, e);
        slope = (vEast * (ground(q + e * 0.0003) - g) + vNorth * (ground(q + o * 0.0003) - g)) * 5.0 * strength;
      }
    }

    if (uRegion > 0.001) {
      vec3 p = normalize(vPos);
      vec3 q = p + 2.0;
      // Only the painting's colour is kept, read a little off the straight line so its borders are not square.
      // Its brush strokes, twenty pixels wide on screen, give way to terrain drawn for this height.
      vec2 bend = (vec2(grain(q * 110.0), grain(q * 110.0 + 17.0)) - 0.5) * vec2(4.0 / 1536.0, 4.0 / 1024.0);
      vec3 tone = mix(surface(vUv + bend), texture2D(albedoMap, vUv + bend, 1.0).rgb, 0.45);
      float water = smoothstep(0.025, 0.18, tone.b - max(tone.r, tone.g));
      float dry = 1.0 - water;
      float h = land3(q);
      vec3 made = clamp((tone - 0.18) * 1.18 + 0.18, 0.0, 1.0) * (0.7 + 0.6 * h);
      // Ridge lines, stands of woodland, open ground and fine grit, each with a definite edge.
      float ridge = smoothstep(0.86, 0.98, 1.0 - abs(2.0 * grain(q * 95.0 + 4.0) - 1.0)) * dry;
      made = mix(made, made * vec3(1.7, 1.55, 1.34) + 0.035, ridge * smoothstep(0.35, 0.65, grain(q * 40.0)));
      float wood = smoothstep(0.54, 0.58, grain(q * 170.0 + 5.0)) * smoothstep(0.42, 0.56, grain(q * 620.0)) * dry;
      made = mix(made, made * vec3(0.34, 0.52, 0.34), wood * 0.9);
      float bare = smoothstep(0.6, 0.66, grain(q * 210.0 + 11.0)) * (1.0 - wood) * dry;
      made = mix(made, made * vec3(1.24, 1.1, 0.86), bare * 0.6);
      made *= 1.0 + ((grain(q * 900.0) - 0.5) * 0.4 + (grain(q * 330.0 + 2.0) - 0.5) * 0.4) * mix(0.35, 1.0, dry);
      colour = mix(colour, made, 0.85 * uRegion);
      height = mix(height, lum(made), uRegion);
      east *= 1.0 - uRegion;
      north *= 1.0 - uRegion;
      vec3 e = normalize(cross(vec3(0.0, 1.0, 0.0), p) + vec3(1e-5, 0.0, 0.0));
      vec3 o = cross(p, e);
      slope += (vEast * (land3(q + e * 0.0016) - h) + vNorth * (land3(q + o * 0.0016) - h)) * 7.5 * uRegion * dry;
    }
#else
    // Shown up close only until the surface above is ready: soft colour instead of the painting's square dots.
    colour = mix(colour, texture2D(albedoMap, vUv, 1.5).rgb, 0.7 * uRegion);
    east *= 1.0 - uRegion;
    north *= 1.0 - uRegion;
#endif

    vec3 n = normalize(vNormal - (vEast * east + vNorth * north) * 2.2 * (1.0 - 0.8 * uGround) - detailNormal * uClose * (1.0 - uGround) - slope);
    float sun = max(dot(n, normalize(vec3(-0.5, 0.45, 0.74))), 0.0);
    colour = mix(vec3(lum(colour)), colour, 1.12) * (0.34 + 0.92 * sun);

    float limb = pow(1.0 - max(dot(normalize(vNormal), normalize(vView)), 0.0), 3.0);
    colour = mix(colour, vec3(0.16, 0.42, 0.95), limb * mix(0.75, 0.12, uGround));

    gl_FragColor = vec4(colour, 1.0);
    // The sampler returns linear colour (the texture is sRGB), so it has to be
    // converted back on output or the painted art renders far too dark.
    #include <colorspace_fragment>
  }
`;

/**
 * The surface as seen from orbit, or with everything that only shows closer in. The close-up part is long, and a
 * browser that has never prepared it needs seconds for it; from orbit it adds nothing to the picture.
 */
export const terrainFragment = (closeUp: boolean) => (closeUp ? "#define CLOSE_UP\n" : "") + fragment;
