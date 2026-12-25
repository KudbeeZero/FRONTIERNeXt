/**
 * The limits the pinned engine DECLARES (docs/continuum-lab/CONTRACT_HANDOFF.md). Declared, not probed: this decides
 * what may be sent to it. It produces no result and no timing.
 */
import type { TerritoryCase } from "./workload";

const HOUR = 3_600_000;

export function declaredEngineSupport(c: TerritoryCase): { supported: boolean; reasons: string[] } {
  const reasons: string[] = [];
  const window = c.targetMs - c.t0Ms;
  if (window <= 0 || window % HOUR !== 0) reasons.push("window is not a whole number of hours above zero");
  if (c.events.length > 0) reasons.push("player events inside the window");
  const b = c.start.construction;
  if (b && b.completesAt <= c.targetMs && (b.completesAt - c.t0Ms) % HOUR !== 0) reasons.push("construction completes off the hour grid");
  return { supported: reasons.length === 0, reasons };
}
