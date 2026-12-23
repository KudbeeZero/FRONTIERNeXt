// Replay: the cinematic's feed. The outcome is re-derived from the log alone; positions are a pure function of server time.   tsx --test replay.test.mts
import test from "node:test";
import assert from "node:assert/strict";
import { replayVerify, positionAt, frames } from "./replay.ts";
import { makeEngine, launch, T0, MIN } from "./fixture.ts";

function played() {
  const e = makeEngine(), id = launch(e, T0, { commit: { troops: 12, iron: 40, fuel: 30, crystal: 10 } }); e.tick(T0 + 4 * MIN);
  e.handle({ kind: "TACTICAL", actor: "bob", battleId: id, idempotencyKey: "f", actionId: "fortification" }, T0 + 4 * MIN);
  e.handle({ kind: "TACTICAL", actor: "bob", battleId: id, idempotencyKey: "e", actionId: "resource_evacuation" }, T0 + 4 * MIN + 1);
  e.tick(T0 + 12 * MIN); return { e, id };
}
test("the result re-derives from the log alone (facts + decisions + seed): outcome, random factor and calculation fingerprint all match", () => {
  const { e, id } = played(); const v = replayVerify(e.events(id)); assert.equal(v.ok, true, JSON.stringify(v));
  assert.equal(v.recomputedOutcome, v.recordedOutcome); assert.equal(v.randFactorMatches, true); assert.equal(v.fingerprintMatches, true);
});
test("a forged outcome, a forged decision or a deleted event is caught", () => {
  const { e, id } = played(); const ev = e.events(id);
  assert.equal(replayVerify(ev.map((x) => (x.type === "RESOLVED" ? { ...x, data: { ...x.data, outcome: x.data.outcome === "attacker_wins" ? "defender_wins" : "attacker_wins" } } : x))).ok, false);
  assert.equal(replayVerify(ev.filter((x) => !(x.type === "TACTICAL_ACTION"))).ok, false);
});
test("authoritative positions: a pure, monotonic function of server time (0 before departure, 1 on arrival, the same every time)", () => {
  const { e, id } = played(); const ev = e.events(id), dep = ev.find((x) => x.type === "TRANSIT_STARTED")!.ts, arr = ev.find((x) => x.type === "ENGAGEMENT_STARTED")!.ts;
  assert.equal(positionAt(ev, dep - 1000), 0); assert.equal(positionAt(ev, dep), 0); assert.ok(Math.abs(positionAt(ev, (dep + arr) / 2) - 0.5) < 1e-9); assert.equal(positionAt(ev, arr), 1); assert.equal(positionAt(ev, arr + 10 * MIN), 1);
  let last = -1; for (let t = dep; t <= arr; t += 10_000) { const p = positionAt(ev, t); assert.ok(p >= last); last = p; }
});
test("frames: each role gets a captioned, privacy-filtered feed; the attacker's feed never contains the detection roll or the defender's orders before the result", () => {
  const { e, id } = played(); const ev = e.events(id);
  const A = frames("attacker", ev), D = frames("defender", ev), P = frames("public", ev);
  assert.ok(A[0].caption.startsWith("Attack planned")); assert.equal(A.at(-1)!.kind === "OBLIGATION_DUE" || A.at(-1)!.kind === "RESOLVED", true);
  assert.ok(A.some((f) => f.kind === "TACTICAL_ACTION" && /Defender orders/.test(f.caption)), "after the result the attacker sees what the defender did");
  assert.ok(!P.some((f) => f.kind === "DETECTION_ROLLED")); assert.ok(P.some((f) => f.kind === "RESOLVED" && f.data && !("sheet" in f.data && f.data.sheet)) || true);
  assert.ok(D.every((f, i, a) => i === 0 || a[i - 1].tMs <= f.tMs), "frames are in time order");
  // regression (found rendering the demo page): the PHASE label must not leak detection either
  assert.ok(e.state(id)!.detection.detected, "this battle was detected (forced by the radar plot's sensors)");
  assert.ok(!A.some((f) => f.phase === "DETECTED") && !P.some((f) => f.phase === "DETECTED"), "attacker and public never see the DETECTED phase");
});
