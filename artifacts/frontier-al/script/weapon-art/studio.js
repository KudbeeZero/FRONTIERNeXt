// The render studio for the Armory pictures: light, floor, camera, and many samples averaged for soft shadows.
import * as THREE from "three";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";

let seed = 1;
export const srand = (n) => { seed = n * 7919 + 17; };
export const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

export function canvasTexture(w, h, draw, { srgb = true, repeat } = {}) {
  const c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c); t.anisotropy = 16; if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; if (repeat) t.repeat.set(...repeat); return t;
}
export function speckle(g, w, h, n, colors, min, max, alpha) {
  for (let i = 0; i < n; i++) { g.globalAlpha = alpha * rnd(); g.fillStyle = colors[Math.floor(rnd() * colors.length)]; const r = min + rnd() * (max - min), x = rnd() * w, y = rnd() * h; for (const dx of [-w, 0, w]) { g.beginPath(); g.ellipse(x + dx, y, r, r * (0.5 + rnd()), rnd() * 3, 0, 7); g.fill(); } } g.globalAlpha = 1;
}

const W = 1280, H = 960, SAMPLES = 80;
const renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true, powerPreference: "high-performance" });
renderer.setSize(W, H); document.body.appendChild(renderer.domElement);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.toneMapping = THREE.NoToneMapping;

/** Softboxes in a dark room: what the metal reflects. */
function environment(tint) {
  const s = new THREE.Scene(); s.background = new THREE.Color(0x05070b);
  const panel = (x, y, z, w, h, color, power) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m); };
  panel(0, 9, 2, 14, 3, 0xffffff, 9); panel(-10, 3, 5, 3, 8, 0xfff1dd, 5); panel(10, 4, -3, 2.5, 9, tint, 9); panel(-6, 3, -10, 8, 1.6, tint, 5); panel(3, 1, 12, 10, 1, 0xdfe8ff, 1.6); panel(0, -8, 0, 30, 30, 0x1a1712, 1);
  const p = new THREE.PMREMGenerator(renderer), t = p.fromScene(s, 0.02).texture; p.dispose(); return t;
}

const accumulate = new FullScreenQuad(new THREE.ShaderMaterial({ uniforms: { t: { value: null }, k: { value: 1 } }, vertexShader: "varying vec2 v;void main(){v=uv;gl_Position=vec4(position,1.);}", fragmentShader: "varying vec2 v;uniform sampler2D t;uniform float k;void main(){gl_FragColor=vec4(min(texture2D(t,v).rgb,vec3(40.))*k,1.);}", blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, depthTest: false, depthWrite: false }));
const develop = new FullScreenQuad(new THREE.ShaderMaterial({ uniforms: { t: { value: null }, px: { value: new THREE.Vector2(1 / W, 1 / H) } }, vertexShader: "varying vec2 v;void main(){v=uv;gl_Position=vec4(position,1.);}", depthTest: false, fragmentShader: `
  varying vec2 v;uniform sampler2D t;uniform vec2 px;
  vec3 aces(vec3 x){return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.);}
  void main(){vec3 c=texture2D(t,v).rgb;vec3 glow=vec3(0.);float n=0.;
    for(int i=0;i<40;i++){float a=float(i)*2.39996,r=sqrt(float(i)+.5)*6.;vec3 s=texture2D(t,v+vec2(cos(a),sin(a))*r*px).rgb;glow+=max(s-vec3(1.1),0.)*exp(-r*.05);n+=1.;}
    c+=glow/n*.9;vec2 d=v-.5;c*=1.-dot(d,d)*.75;c=aces(c*1.02);c=pow(c,vec3(1./2.2));c=mix(vec3(dot(c,vec3(.3,.59,.11))),c,1.06);gl_FragColor=vec4(c,1.);}` }));

/** One picture. `build(root)` adds the model; what is returned says how to look at it. */
export async function shoot(build, { tint = 0xff9a4d, dir = [1, 0.42, 1.25], fov = 26, floor = "concrete", margin = 1.08, back = 0x141a24, lift = 0, only = null } = {}) {
  const scene = new THREE.Scene(), root = new THREE.Group(); scene.add(root); await build(root); root.updateMatrixWorld(true);
  const around = (o, keep) => { const b = new THREE.Box3(); o.traverse((m) => { if (m.isMesh && keep(m)) b.expandByObject(m); }); return b; };
  const box = around((only && root.getObjectByName(only)) || root, (m) => !m.userData.noFrame), ground0 = around(root, (m) => !m.userData.noShadow).min.y, c = box.getCenter(new THREE.Vector3()), R = box.getSize(new THREE.Vector3()).length() / 2;
  root.traverse((m) => { if (m.isMesh && !m.userData.noShadow) { m.castShadow = true; m.receiveShadow = true; } });
  const base = new THREE.Color(back), accent = new THREE.Color(tint);
  scene.environment = environment(tint); scene.environmentIntensity = floor === "none" ? 0.75 : 0.62;
  // The room behind: dark, with a pool of the kind's colour low on the wall.
  const wall = new THREE.Mesh(new THREE.SphereGeometry(R * 30, 48, 32), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: { a: { value: base }, b: { value: accent }, view: { value: new THREE.Vector3(-dir[0], 0, -dir[2]).normalize() }, space: { value: floor === "none" ? 1 : 0 } }, vertexShader: "varying vec3 d;void main(){d=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}", fragmentShader: `varying vec3 d;uniform vec3 a,b,view;uniform float space;float h(vec3 p){return fract(sin(dot(floor(p),vec3(127.1,311.7,74.7)))*43758.5);}
    void main(){vec3 n=normalize(d);float f=max(dot(normalize(vec3(n.x,0.,n.z)),view),0.);float low=exp(-abs(n.y-.02)*5.5);vec3 c=a*(.22+.55*low)+b*pow(f,14.)*low*.11;if(space>.5){c=a*.12;float s=h(n*420.);c+=vec3(step(.9988,s))*(.4+s*.5);}gl_FragColor=vec4(c,1.);}` })); wall.userData.noShadow = true; scene.add(wall); wall.position.copy(c);
  if (floor !== "none") {
    const sea = floor === "sea", y = floor === "air" ? box.min.y - R * 0.55 : ground0 - lift;
    const map = canvasTexture(2048, 2048, (g, w, h) => { g.fillStyle = sea ? "#0c2a36" : "#2b2e33"; g.fillRect(0, 0, w, h); speckle(g, w, h, 900, sea ? ["#123c4b", "#071a22"] : ["#1d1f22", "#4a4c50", "#26282b"], 8, 130, 0.16); speckle(g, w, h, 9000, sea ? ["#1c5264"] : ["#5a5c60", "#101113"], 0.6, 2.6, 0.5); if (!sea) { g.strokeStyle = "rgba(8,9,10,.85)"; g.lineWidth = 5; for (let i = 0; i <= 4; i++) { g.beginPath(); g.moveTo(i * 512, 0); g.lineTo(i * 512, h); g.moveTo(0, i * 512); g.lineTo(w, i * 512); g.stroke(); } } });
    const rough = canvasTexture(1024, 1024, (g, w, h) => { g.fillStyle = sea ? "#383838" : "#8d8d8d"; g.fillRect(0, 0, w, h); speckle(g, w, h, 260, ["#6a6a6a", "#c8c8c8"], 10, 110, 0.25); }, { srgb: false });
    const plane = new THREE.PlaneGeometry(R * 24, R * 24, sea ? 420 : 1, sea ? 420 : 1); if (sea) { const p = plane.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i) / R, z = p.getY(i) / R; p.setZ(i, R * 0.012 * (Math.sin(x * 9 + z * 4) + Math.sin(z * 13 - x * 5) * 0.7 + Math.sin(x * 23 + z * 19) * 0.35 + Math.sin(z * 41 - x * 31) * 0.18)); } plane.computeVertexNormals(); }
    map.repeat.set(7, 7); rough.repeat.set(5, 5);
    const ground = new THREE.Mesh(plane, new THREE.MeshPhysicalMaterial({ map, roughnessMap: rough, roughness: sea ? 0.5 : 0.8, metalness: sea ? 0.1 : 0, bumpMap: map, bumpScale: sea ? 0 : 1.2, envMapIntensity: sea ? 0.8 : 0.22 })); ground.rotation.x = -Math.PI / 2; ground.position.set(c.x, y, c.z); ground.receiveShadow = true; scene.add(ground); scene.fog = new THREE.FogExp2(base.clone().multiplyScalar(0.42).lerp(accent, 0.025), 0.1 / R);
    wall.material.fog = false;
  }
  const key = new THREE.DirectionalLight(0xfff2e2, 3.4), rim = new THREE.DirectionalLight(tint, 1.7), dome = new THREE.DirectionalLight(0xc9d6f2, 1.5);
  for (const l of [key, rim, dome]) { l.castShadow = true; l.shadow.mapSize.set(1024, 1024); const s = l.shadow.camera; s.left = s.bottom = -R * 1.15; s.right = s.top = R * 1.15; s.near = 0.01; s.far = R * 8; l.shadow.bias = -0.0004; l.shadow.normalBias = R * 0.0022; l.target.position.copy(c); scene.add(l, l.target); }
  // Frame the model exactly: every corner inside the picture.
  const cam = new THREE.PerspectiveCamera(fov, W / H, R * 0.02, R * 80), look = new THREE.Vector3(...dir).normalize(); let dist = R / Math.sin((fov * Math.PI) / 360);
  const corners = []; root.traverse((m) => { if (!m.isMesh || m.userData.noFrame) return; const b = new THREE.Box3().setFromObject(m); if (only && !box.intersectsBox(b)) return; for (let i = 0; i < 8; i++) corners.push(new THREE.Vector3(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z)); });
  const at = c.clone(); for (let k = 0; k < 10; k++) { cam.position.copy(at).addScaledVector(look, dist); cam.lookAt(at); cam.updateMatrixWorld(true); cam.updateProjectionMatrix(); let x0 = 9, x1 = -9, y0 = 9, y1 = -9; for (const p of corners) { const q = p.clone().project(cam); x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y); } const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0), up = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1), hh = Math.tan((fov * Math.PI) / 360) * dist; at.addScaledVector(right, ((x0 + x1) / 2) * hh * (W / H)).addScaledVector(up, ((y0 + y1) / 2) * hh); dist *= Math.max((x1 - x0) / 2, (y1 - y0) / 2) * margin; }
  const one = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: 4 }), sum = new THREE.WebGLRenderTarget(W, H, { type: THREE.FloatType });
  renderer.setRenderTarget(sum); renderer.setClearColor(0, 0); renderer.clear(); renderer.autoClear = true; const f = new THREE.Vector3(...dir).setY(0).normalize(), side = new THREE.Vector3(f.z, 0, -f.x);
  const halton = (i, b) => { let r = 0, k = 1; while (i > 0) { k /= b; r += k * (i % b); i = Math.floor(i / b); } return r; };
  for (let i = 1; i <= SAMPLES; i++) {
    const u = halton(i, 2), v = halton(i, 3), w = halton(i, 5), q = halton(i, 7);
    key.position.copy(c).addScaledVector(f, R * (1.4 + u * 0.8)).addScaledVector(side, -R * (1.5 + v * 0.9)).add(new THREE.Vector3(0, R * (2.4 + w * 0.7), 0));
    rim.position.copy(c).addScaledVector(f, -R * (2 + v * 0.6)).addScaledVector(side, R * (1.3 + u)).add(new THREE.Vector3(0, R * (0.9 + q * 0.8), 0));
    const el = Math.asin(Math.sqrt(u * 0.96 + 0.03)), az = v * Math.PI * 2; dome.position.copy(c).add(new THREE.Vector3(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el)).multiplyScalar(R * 3));
    cam.setViewOffset(W, H, w - 0.5, q - 0.5, W, H); renderer.setRenderTarget(one); renderer.render(scene, cam);
    renderer.autoClear = false; accumulate.material.uniforms.t.value = one.texture; accumulate.material.uniforms.k.value = 1 / SAMPLES; renderer.setRenderTarget(sum); accumulate.render(renderer); renderer.autoClear = true;
  }
  renderer.setRenderTarget(null); develop.material.uniforms.t.value = sum.texture; develop.render(renderer);
  const small = document.createElement("canvas"); small.width = 800; small.height = 600; const g = small.getContext("2d"); g.imageSmoothingQuality = "high"; g.drawImage(renderer.domElement, 0, 0, 800, 600);
  one.dispose(); sum.dispose(); scene.traverse((m) => { m.geometry?.dispose(); for (const x of [m.material].flat()) { for (const k of ["map", "bumpMap", "roughnessMap"]) x?.[k]?.dispose(); x?.dispose?.(); } }); scene.environment.dispose();
  return small.toDataURL("image/webp", 0.86);
}
