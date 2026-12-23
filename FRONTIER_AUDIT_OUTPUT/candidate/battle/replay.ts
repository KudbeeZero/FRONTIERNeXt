/**
 * Replay, verification and presentation feed — CANDIDATE (Claude).
 *
 * The cinematic (Kilo's Battle Command) renders what these functions return. It never computes an outcome: `replayVerify` re-derives
 * the result from the log alone and proves it equals the recorded one; `positionAt` gives the authoritative fraction of the journey
 * completed at any server time; `frames` turns a role's view of the log into captioned frames.
 */
import { battleCalc, fold, verifyChain, viewFor, type BattleEvent, type Role } from "./machine.ts";
import * as K from "./calc.ts";

export interface Verification { chainOk: boolean; chainError: string | null; recomputedOutcome?: string; recordedOutcome?: string; randFactorMatches?: boolean; fingerprintMatches?: boolean; ok: boolean }
/** Re-derive a COMPLETED battle's result from the log alone (facts + decisions + seed) and compare with what the server recorded. */
export function replayVerify(events: readonly BattleEvent[]): Verification {
  const chainError = verifyChain(events), s = fold(events);
  if (chainError || !s) return { chainOk: !chainError, chainError, ok: false };
  const resolved = events.find((e) => e.type === "RESOLVED");
  if (!resolved || !s.facts) return { chainOk: true, chainError: null, ok: true }; // nothing to re-derive yet (battle not resolved)
  const f = s.facts, { calc } = battleCalc(s, f.attacker, f.defender, f.garrison, s.decisions, resolved.ts);
  const res = K.resolveFromPowers(calc.attack.total, calc.defence.total, s.seed);
  const v: Verification = { chainOk: true, chainError: null, recomputedOutcome: res.outcome, recordedOutcome: resolved.data.outcome, randFactorMatches: res.randFactor === resolved.data.randFactor, fingerprintMatches: K.calcFingerprint(calc) === resolved.data.fingerprint, ok: false };
  v.ok = v.recomputedOutcome === v.recordedOutcome && v.randFactorMatches === true && v.fingerprintMatches === true; return v;
}

/** Fraction of the journey completed at server time `ts` (0 before departure, 1 on arrival). Pure function of the log. */
export function positionAt(events: readonly BattleEvent[], ts: number): number {
  const s = fold(events.filter((e) => e.ts <= ts)); if (!s || s.transitStartTs === undefined) return 0;
  return Math.max(0, Math.min(1, (ts - s.transitStartTs) / (s.arrivalTs! - s.transitStartTs)));
}

export interface Frame { tMs: number; ts: number; phase: string; kind: string; caption: string; data?: any }
const CAP: Record<string, (e: BattleEvent) => string> = {
  PLANNED: (e) => `Attack planned: ${e.data.objective ?? "objective"} on plot #${e.data.plotId}`,
  COMMITTED: () => "Forces committed; mobilizing",
  TRANSIT_STARTED: () => "Forces depart",
  DETECTION_ROLLED: () => "The defender's sensors have detected the approach",
  ENGAGEMENT_STARTED: () => "Forces arrive; engagement begins",
  RESPONSE_OPENED: (e) => `Tactical response window opens (${Math.round((e.data.windowMs ?? 0) / 1000)} s)`,
  TACTICAL_ACTION: (e) => `${e.data.side === "attacker" ? "Attacker" : "Defender"} orders: ${(e.data.actionId ?? "").replace(/_/g, " ")}${e.data.params?.troops ? ` (${e.data.params.troops} troops)` : ""}${e.data.via ? ` [standing orders: ${e.data.via}]` : ""}`,
  SIDE_LOCKED: (e) => `${e.data.side} locks its decisions`,
  RESOLUTION_STARTED: () => "Resolving",
  RESOLVED: (e) => e.data.outcome === "attacker_wins" ? "ATTACKER WINS" : e.data.outcome === "defender_wins" ? "DEFENDER HOLDS" : "Resolved",
  OBLIGATION_DUE: () => "Deferred settlement (e.g. evacuated resources return)",
  WITHDRAWN: () => "Attacker withdraws", CANCELLED: () => "Operation cancelled",
};
/** What the cinematic shows for one role: privacy-filtered, captioned, in order, with times relative to the commit. */
export function frames(role: Role, events: readonly BattleEvent[]): Frame[] {
  const s = fold(events)!; const t0 = events.find((e) => e.type === "COMMITTED")?.ts ?? events[0].ts;
  return viewFor(role, events, s).map((e) => ({ tMs: e.ts - t0, ts: e.ts, phase: roleSafePhase(role, phaseAfter(events, e.seq)), kind: e.type, caption: (CAP[e.type] ?? (() => e.type))(e), data: e.type === "RESOLVED" ? { outcome: e.data.outcome, fingerprint: e.data.fingerprint, sheet: e.data.sheet } : undefined }));
}
/** DETECTED means the defender's sensors fired: only the defender may know. Everyone else keeps seeing IN_TRANSIT until arrival. */
const roleSafePhase = (role: Role, phase: string) => (role !== "defender" && phase === "DETECTED" ? "IN_TRANSIT" : phase);
const phaseAfter = (events: readonly BattleEvent[], seq: number) => fold(events.filter((e) => e.seq <= seq))!.phase;
