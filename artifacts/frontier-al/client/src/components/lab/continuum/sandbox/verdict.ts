import type { ShadowVerdict, ShadowView } from "@shared/continuumShadow";

export const isFixture = (v: ShadowView) => v.sessionId.startsWith("fixture:");

/** Green needs more than equal numbers: a connected engine and every check passing. */
export const shownVerdict = (v: ShadowView): ShadowVerdict => {
  if (!v.engine.connected || isFixture(v)) return "missing";
  if (v.checks.some((c) => !c.ok) || v.ledger.some((l) => !l.holds)) return "different";
  return v.verdict;
};
