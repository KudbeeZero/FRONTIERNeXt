/**
 * Recon drone regression tests (failing-first). IMPL=current runs a TRANSCRIPTION of main c1dae3d
 * (server/storage/db.ts:1824-1870 deployDrone; nothing else on the server changes a drone),
 * IMPL=candidate runs candidate/drones.ts. Run: IMPL=current|candidate tsx --test drones.regression.test.mts
 */
import test from "node:test";
import assert from "node:assert/strict";
import * as D from "./drones.ts";

const IMPL = process.env.IMPL === "current" ? "current" : "candidate";
const T0 = 1_800_000_000_000, MIN = 60_000;
const target: D.TargetSnapshot = { parcelId: "p1", plotId: 1211, ownerName: "RAVEN", biome: "mountain", defenceLevel: 4, structures: ["turret L2"], stores: { iron: 120, fuel: 40, crystal: 9 } };

interface Sim { deploy(targetId: string | null, now: number): { charged: number; error?: string }; read(now: number): { status: string; resourcesShown: { iron: number; fuel: number; crystal: number } | null }[] }

function currentSim(): Sim {
  const drones: any[] = []; // transcribed: db.ts:1831-1866
  return {
    deploy(targetId, now) {
      if (drones.length >= 5) return { charged: 0, error: "Maximum 5 drones allowed" };
      const bonus = 0.5; // Math.random() in the original
      drones.push({ deployedAt: now, status: targetId ? "scouting" : "idle", discoveredResources: targetId ? { iron: Math.floor(5 + bonus * 15), fuel: Math.floor(3 + bonus * 10), crystal: Math.floor(bonus * 5) } : { iron: 0, fuel: 0, crystal: 0 } });
      return { charged: 20 };
    },
    read: () => drones.map((d) => ({ status: d.status, resourcesShown: d.discoveredResources })),
  };
}
function candidateSim(): Sim {
  let drones: D.Drone[] = []; let n = 0;
  return {
    deploy(targetId, now) {
      drones = D.completeDrones(drones, now, () => target);
      const plan = D.planDeployment(drones, targetId, 1000, now);
      if (!plan.ok) return { charged: 0, error: plan.reason };
      drones.push({ id: `d${n++}`, deployedAt: now, targetParcelId: plan.targetParcelId, status: "scouting" });
      return { charged: plan.chargeAscend };
    },
    read(now) { drones = D.completeDrones(drones, now, () => target); return drones.map((d) => ({ status: d.status, resourcesShown: d.report?.stores ?? null })); },
  };
}
const sim = () => (IMPL === "current" ? currentSim() : candidateSim());

test("no target → no charge", () => {
  assert.equal(sim().deploy(null, T0).charged, 0);
});
test("a drone returns with a report after 15 minutes", () => {
  const s = sim(); s.deploy("p1", T0);
  assert.equal(s.read(T0 + 16 * MIN)[0].status, "returned");
});
test("the report shows the target's real stores, not invented numbers", () => {
  const s = sim(); s.deploy("p1", T0);
  assert.deepEqual(s.read(T0 + 16 * MIN)[0].resourcesShown, target.stores);
});
test("returned drones do not block new launches (6th drone after the first 5 returned)", () => {
  const s = sim(); for (let i = 0; i < 5; i++) s.deploy("p1", T0 + i * MIN);
  const sixth = s.deploy("p1", T0 + 60 * MIN);
  assert.equal(sixth.error, undefined, sixth.error); assert.equal(sixth.charged, 20);
});
test("a refused launch never charges", () => {
  const s = sim(); for (let i = 0; i < 5; i++) s.deploy("p1", T0);
  const r = s.deploy("p1", T0 + MIN); // 5 still in flight
  assert.ok(r.error); assert.equal(r.charged, 0);
});
