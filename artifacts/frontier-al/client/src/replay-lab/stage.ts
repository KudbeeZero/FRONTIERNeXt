/** Draws a staged moment in the settlement of the architecture showcase. Holds no story of its own: every picture follows from stageAt(). */
import * as THREE from "three";
import { Parts, materials } from "@/lib/living/kit";
import { ship } from "@/lib/living/buildings";
import type { Staged } from "./staging";

const MAX = 9;
export function replayStage(scene: THREE.Scene, now: () => Staged) {
  const group = new THREE.Group(); scene.add(group);
  const parts = new Parts(91), mats = materials(256); ship(parts); mats.setNight(0.6); mats.setFaction("#b3222e");
  const wing = [...parts.bake()].map(([m, g]) => { const im = new THREE.InstancedMesh(g, mats[m], MAX); im.frustumCulled = false; group.add(im); return im; });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(47, 64, 32, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { power: { value: 0 }, hit: { value: 0 }, t: { value: 0 } },
    vertexShader: "varying vec3 n; varying vec3 v; varying vec3 p; void main(){ p = position; vec4 w = modelMatrix*vec4(position,1.); n = normalize(mat3(modelMatrix)*normal); v = normalize(cameraPosition-w.xyz); gl_Position = projectionMatrix*viewMatrix*w; }",
    fragmentShader: "varying vec3 n; varying vec3 v; varying vec3 p; uniform float power,hit,t; void main(){ float rim = pow(clamp(1.-abs(dot(n,v)),0.,1.),2.4); vec2 g = vec2(atan(p.z,p.x)*14.,p.y*.42); vec2 q = abs(fract(g+vec2(floor(g.y)*.5,0.))-.5); float net = smoothstep(.44,.5,max(q.x,q.y)); float wave = pow(clamp(.5+.5*sin(p.y*.5-t*2.),0.,1.),8.); vec3 c = mix(vec3(.25,.75,1.),vec3(1.,.5,.2),hit); gl_FragColor = vec4(c*(rim*.42+net*(.07+wave*.09)+hit*(.05+net*.1))*power,1.);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n }",
  })); dome.scale.y = 0.62; group.add(dome); const dm = dome.material as THREE.ShaderMaterial;
  const beamAt = new Float32Array(MAX * 2 * 2 * 3), bg = new THREE.BufferGeometry(); bg.setAttribute("position", new THREE.BufferAttribute(beamAt, 3)); const beams = new THREE.LineSegments(bg, new THREE.LineBasicMaterial({ color: new THREE.Color("#ff9a50").multiplyScalar(5), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false })); beams.frustumCulled = false; group.add(beams);
  const flash = new THREE.PointLight("#ff8a3c", 0, 90, 1.6); flash.position.set(10, 14, 10); group.add(flash);
  const rocks = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.5, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color("#ffb070").multiplyScalar(2.5) }), 26); rocks.frustumCulled = false; group.add(rocks);
  const smoke = new THREE.Points(new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(new Float32Array(90 * 3), 3)), new THREE.PointsMaterial({ size: 7, color: "#3a2c26", transparent: true, opacity: 0, depthWrite: false })); smoke.frustumCulled = false; group.add(smoke);
  { const c = document.createElement("canvas"); c.width = c.height = 64; const x = c.getContext("2d")!, g = x.createRadialGradient(32, 32, 2, 32, 32, 32); g.addColorStop(0, "#fff"); g.addColorStop(1, "transparent"); x.fillStyle = g; x.fillRect(0, 0, 64, 64); (smoke.material as THREE.PointsMaterial).map = new THREE.CanvasTexture(c); }
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), one = new THREE.Vector3(), fract = (x: number) => x - Math.floor(x);
  /** Along the flight: in over the hills, around the settlement, and out again. */
  const flight = (i: number, of: number, a: number, out: THREE.Vector3) => { const lane = i - (of - 1) / 2, near = Math.min(1, a), turn = 1.7 + near * 1.5 + Math.max(0, a - 1) * 2.4, r = 250 - near * 215 + Math.max(0, a - 1) * 190; return out.set(Math.sin(turn + lane * 0.24) * (r + Math.abs(lane) * 5), 40 - near * 6 + Math.max(0, a - 1) * 30 + Math.abs(lane) * 1.5, Math.cos(turn + lane * 0.24) * (r + Math.abs(lane) * 5)); };
  const ahead = new THREE.Vector3();
  let calm = 0;
  return {
    /** Draws the moment. `at` is the replay's own time in ms, so standing still stands still. */
    draw(at: number) {
      const s = now(), t = at / 1000; calm = t;
      for (let i = 0; i < MAX; i++) { flight(i, s.ships, s.approach, p); flight(i, s.ships, s.approach + 0.02, ahead); e.set(0, Math.atan2(ahead.x - p.x, ahead.z - p.z), 0); one.setScalar(i < s.ships ? 2.1 : 0); m.compose(p, q.setFromEuler(e), one); for (const w of wing) w.setMatrixAt(i, m);
        for (let b = 0; b < 2; b++) { const o = (i * 2 + b) * 6, on = i < s.ships && s.fire > 0 && fract(t * 2.3 + i * 0.37 + b * 0.5) < 0.45, k = 0.62; beamAt.set(on ? [p.x, p.y, p.z, s.broken ? ((i * 7) % 5) * 9 - 18 : p.x * k, s.broken ? 2 : p.y * k + 2, s.broken ? ((i * 11) % 5) * 9 - 18 : p.z * k] : [0, -50, 0, 0, -50, 0], o); } }
      for (const w of wing) w.instanceMatrix.needsUpdate = true; bg.attributes.position.needsUpdate = true;
      dm.uniforms.power.value = s.shield; dm.uniforms.hit.value = s.fire * 0.8; dm.uniforms.t.value = t; dome.visible = s.shield > 0.01;
      flash.intensity = s.fire * 900 * (0.6 + 0.4 * Math.sin(t * 31));
      for (let i = 0; i < 26; i++) { const k = fract(t * 0.35 + i * 0.193); p.set(((i * 37) % 80) - 40 + (1 - k) * 30, (1 - k) * 90, ((i * 53) % 80) - 40); one.setScalar(s.hazard > 0.02 ? 0.5 + (i % 3) * 0.4 : 0); m.compose(p, q.identity(), one); rocks.setMatrixAt(i, m); } rocks.instanceMatrix.needsUpdate = true; rocks.visible = s.hazard > 0.02;
      const sp = smoke.geometry.attributes.position as THREE.BufferAttribute; for (let i = 0; i < 90; i++) { const k = fract(t * 0.12 + i / 90), c = i % 3; sp.setXYZ(i, [-20, 18, 3][c] + Math.sin(i * 7) * 2 + k * 9, 2 + k * 26, [18, -4, 20][c] + Math.cos(i * 5) * 2); } sp.needsUpdate = true; (smoke.material as THREE.PointsMaterial).opacity = s.smoke * 0.5; smoke.visible = s.smoke > 0.01;
    },
    get time() { return calm; },
  };
}
