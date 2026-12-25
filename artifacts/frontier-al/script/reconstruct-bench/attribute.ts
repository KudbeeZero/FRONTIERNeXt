/**
 * Why a candidate differs from Frontier's float64. No tolerance is chosen: representation means either the candidate's
 * nearest double IS Frontier's, or the candidate equals the exact oracle and Frontier is within the forward error bound
 * of its own float operations (operations x 2^-53 x the largest magnitude involved).
 */
import { R, abs, cmp, eq, exactOf, floorOf, mul, rat, sub, toNumber, toText } from "./exact";

export type Outcome = "EXACT" | "FLOAT_REPRESENTATION" | "RULE_DIVERGENCE" | "UNEXPLAINED";
export interface Attribution {
  outcome: Outcome;
  candidate: string | null; oracle: string | null; referenceExact: string; referenceDecimal: string; residual: string | null;
  sameFloat64: boolean | null;
  /** What a collection would move: the whole units of each side. A representation difference can still change it. */
  wholeUnits: { candidate: string; reference: string; differ: boolean } | null;
}

export function attribute(q: { candidate: R | null; reference: number; oracle: R | null; magnitude: number; operations: number }): Attribution {
  const reference = exactOf(q.reference);
  const record = {
    candidate: q.candidate && toText(q.candidate), oracle: q.oracle && toText(q.oracle), referenceExact: toText(reference), referenceDecimal: String(q.reference),
    residual: q.candidate && toText(sub(q.candidate, reference)),
    sameFloat64: q.candidate && toNumber(q.candidate) === q.reference,
    wholeUnits: q.candidate && { candidate: String(floorOf(q.candidate)), reference: String(floorOf(reference)), differ: floorOf(q.candidate) !== floorOf(reference) },
  };
  const as = (outcome: Outcome): Attribution => ({ outcome, ...record });
  if (!q.candidate) return as("UNEXPLAINED");
  if (eq(q.candidate, reference)) return as("EXACT");
  if (record.sameFloat64) return as("FLOAT_REPRESENTATION");
  if (!q.oracle) return as("UNEXPLAINED");
  const bound = mul(rat(BigInt(q.operations), 1n << 53n), exactOf(Math.max(1, Math.abs(q.magnitude))));
  const frontierFollowsRules = cmp(abs(sub(reference, q.oracle)), bound) <= 0;
  if (eq(q.candidate, q.oracle)) return as(frontierFollowsRules ? "FLOAT_REPRESENTATION" : "RULE_DIVERGENCE");
  return as(frontierFollowsRules ? "RULE_DIVERGENCE" : "UNEXPLAINED");
}
