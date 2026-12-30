import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { BUILDING_TYPES, type MapBase } from "@shared/territory";
import { generateFibonacciSphere } from "../../../../server/sphereUtils";
import { GLOBE_RADIUS } from "@/lib/globe/globeConstants";
import type { Materials } from "./kit";
import { crest, farBuilding, FIT, modelOf, PER_UNIT, planOf, plate, PLATE, riseAt, RISE_LIMIT, SEAT, standing, STYLES, type StyleId, yard } from "./settlement";
import { LivingStage, siteKey, type CloseSite } from "./stage";
import type { Level } from "./buildings";

const base = (o: Partial<MapBase> = {}): MapBase => ({ parcelId: "p1", plotId: 1, lat: 10, lng: 20, ownerId: "a", buildings: { headquarters: 1 }, constructing: null, construction: null, ...o });
const levels = [1, 2, 3] as const;
const reach = (lists: Map<string, THREE.BufferGeometry[]>, m = new THREE.Matrix4()) => { let far = 0, low = 9, high = -9, n = 0; for (const list of lists.values()) for (const g of list) { const p = g.attributes.position; n += p.count; for (let i = 0; i < p.count; i++) { const v = new THREE.Vector3().fromBufferAttribute(p as THREE.BufferAttribute, i).applyMatrix4(m); far = Math.max(far, Math.hypot(v.x, v.z)); low = Math.min(low, v.y); high = Math.max(high, v.y); } } return { far, low, high, n }; };
const seated = (t: (typeof BUILDING_TYPES)[number]) => new THREE.Matrix4().compose(new THREE.Vector3(SEAT[t].x, 0.15, SEAT[t].z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), SEAT[t].turn), new THREE.Vector3().setScalar(FIT));
const plain = () => Object.assign(Object.fromEntries(["hull", "dark", "metal", "paint", "concrete", "rock", "glass", "window", "glow", "hot", "plant", "lamp"].map((m) => [m, new THREE.MeshStandardMaterial()])), { setNight() {}, setFaction() {}, dispose() {} }) as unknown as Materials;

describe("a settlement on the planet", () => {
  it("never reaches into a neighbour's plot, anywhere", () => {
    const all = generateFibonacciSphere(21_000).map((p) => standing(p.lat, p.lng).position);
    let nearest = 9;
    all.forEach((a, i) => { for (let j = i + 1; j < Math.min(all.length, i + 700); j++) nearest = Math.min(nearest, a.distanceTo(all[j])); });
    expect(PLATE * PER_UNIT * 2).toBeLessThan(nearest);
    expect(reach(plate().lists).far).toBeLessThanOrEqual(PLATE + 0.01);
  });
  it.each(BUILDING_TYPES.flatMap((t) => levels.map((l) => [t, l] as const)))("keeps %s %i on the plate, on the ground", (type, level) => {
    const r = reach(modelOf(type, level).still.lists, seated(type));
    expect(r.far).toBeLessThanOrEqual(PLATE);
    expect(r.low).toBeGreaterThan(-0.05); expect(r.low).toBeLessThanOrEqual(0.2);
  });
  it("gives every building its own ground", () => {
    for (const a of BUILDING_TYPES) for (const b of BUILDING_TYPES) if (a < b) expect(Math.hypot(SEAT[a].x - SEAT[b].x, SEAT[a].z - SEAT[b].z)).toBeGreaterThan(17);
  });
  it("adds something real with every level", () => {
    for (const t of BUILDING_TYPES) { const [a, b, c] = levels.map((l) => { const m = modelOf(t, l); return reach(m.still.lists).n + m.movers.reduce((s, x) => s + reach(x.parts.lists).n, 0); }); expect(b).toBeGreaterThan(a * 1.15); expect(c).toBeGreaterThan(b * 1.05); }
  });
  it.each([[0, 0], [74.9, 120], [-74.9, -60], [45, 179.9], [-10, -179.9]])("stands upright at %f, %f with its gate to the south", (lat, lng) => {
    const { position, quaternion } = standing(lat, lng), up = new THREE.Vector3(0, 1, 0).applyQuaternion(quaternion), gate = new THREE.Vector3(0, 0, 1).applyQuaternion(quaternion);
    expect(position.length()).toBeCloseTo(GLOBE_RADIUS, 9);
    expect(up.distanceTo(position.clone().normalize())).toBeLessThan(1e-9);
    expect(gate.y).toBeLessThan(0);
    expect(Math.abs(gate.dot(up))).toBeLessThan(1e-9);
  });
  it("is much lighter from far away and keeps its height", () => {
    for (const t of BUILDING_TYPES) { const m = modelOf(t, 3), full = reach(m.still.lists), all = full.n + m.movers.reduce((s, x) => s + reach(x.parts.lists).n, 0), g = farBuilding(t, 3); g.computeBoundingBox(); expect(g.attributes.position.count).toBeLessThan(all / 2); expect(g.boundingBox!.max.y * 30).toBeGreaterThan(full.high * FIT * 0.6); }
  });
  it("has a crest for each faction that stays between the headquarters and the road", () => {
    for (const s of Object.keys(STYLES) as StyleId[]) for (const l of levels) { const r = reach(crest(s, l).lists); if (s === "FRONTIER") expect(r.n).toBe(0); else { expect(r.n).toBeGreaterThan(100); expect(r.far * FIT).toBeLessThan(9.05); } }
  });
});

describe("what is drawn follows the server", () => {
  it("draws finished levels only, and nothing that was not built", () => {
    expect(planOf(base({ buildings: { headquarters: 2, mine: 1, farm: 0 } }))).toEqual({ built: [{ type: "headquarters", level: 2 }, { type: "mine", level: 1 }], rising: null });
    expect(planOf(base({ buildings: { headquarters: 1 }, constructing: "headquarters", construction: { level: 2, startedAt: 1, completesAt: 2 } }))).toMatchObject({ built: [{ type: "headquarters", level: 1 }], rising: { from: 1, to: 2 } });
  });
  it("never shows a building finished before the server says so, however late it is", () => {
    const r = { startedAt: 1_000, completesAt: 2_000 };
    expect(riseAt(r, 1_500)).toBeCloseTo(RISE_LIMIT / 2); expect(riseAt(r, 2_000)).toBe(RISE_LIMIT); expect(riseAt(r, 9_999_999)).toBe(RISE_LIMIT); expect(riseAt(r, 0)).toBeGreaterThan(0);
  });
  it("raises the subplots beside their settlement, once, and takes them away again", () => {
    const stage = new LivingStage(8, false, plain), site: CloseSite = { base: base(), style: "FRONTIER", paint: new THREE.Color("#fff"), ground: "#8f9a4e", biome: "plains", key: siteKey(base(), "FRONTIER", "") };
    const lots = [{ index: 0, ownerId: "a", use: "fortress", tier: 2 }, { index: 1, ownerId: "b", use: null, tier: 1 }, { index: 2, ownerId: null, use: null, tier: 1 }] as const, tone = (o: string) => (o === "a" ? null : "#3f7fb0");
    const settle = () => { while (stage.work()) { /* pieces arrive */ } stage.show([site]); stage.settle(site, [], true); }, size = () => { let n = 0; stage.group.traverse(() => n++); return n; };
    stage.show([site]); settle(); const bare = size();
    stage.district(site, lots, tone); expect(size()).toBe(bare);
    settle(); stage.district(site, lots, tone); const full = size(); expect(full).toBeGreaterThan(bare + 12);
    stage.district(site, lots, tone); expect(size()).toBe(full);
    stage.district(site, [], tone); expect(size()).toBe(bare); stage.dispose();
  });
  it("shows a settlement only when all of it is ready, makes one piece at a time, and swaps forms without a gap", () => {
    const stage = new LivingStage(8, false, plain), site = (b: MapBase): CloseSite => ({ base: b, style: "KRONOS", paint: new THREE.Color("#fff"), ground: "#8f9a4e", key: siteKey(b, "KRONOS", "") });
    const first = site(base());
    expect(stage.show([first])).toEqual([]);
    let turns = 0; while (stage.work()) turns++;
    expect(turns).toBe(4); // plate, headquarters, yard, crest
    expect(stage.show([first])).toEqual(["p1"]);
    const next = site(base({ buildings: { headquarters: 1 }, constructing: "mine", construction: { level: 1, startedAt: 0, completesAt: 1_000 } }));
    expect(next.key).not.toBe(first.key);
    expect(stage.show([next])).toEqual(["p1"]); expect(stage.close).toBe(1);
    while (stage.work() || !stage.show([next]) || stage.waiting) { /* pieces arrive */ }
    expect(stage.show([next])).toEqual(["p1"]); expect(stage.close).toBe(1);
    stage.step(0.1, 500, "all", false);
    expect(stage.show([])).toEqual([]); expect(stage.close).toBe(0); expect(stage.group.children.filter((c) => c.visible)).toHaveLength(0);
    stage.dispose();
  });
  it("can build the wall and the yard at every level, inside the plot and at a modest cost", () => {
    const size = (p: ReturnType<typeof yard>) => { let far = 0, n = 0; p.bake().forEach((g) => { const a = g.attributes.position; n += (g.index?.count ?? a.count) / 3; for (let i = 0; i < a.count; i++) far = Math.max(far, Math.hypot(a.getX(i), a.getZ(i))); }); return { far, n }; };
    for (const level of [1, 2, 3] as const) { const y = size(yard(level)); expect(y.far).toBeLessThan(PLATE); expect(y.n).toBeLessThan(9000); }
    const w = size(plate()); expect(w.far).toBeLessThanOrEqual(PLATE + 0.01); expect(w.n).toBeLessThan(30000); console.log(size(yard(3)).n, w.n);
  });
});
