/**
 * Tells the attack planner, at the Commander step, that no Commander can lead an attack yet
 * because every one is regrouping after a battle, and when the first one returns.
 * Busy ("maxed") Commanders have no fixed return time, so they never produce a notice.
 */
export type CommanderRestInput = { state: "available" | "locked" | "maxed" | string; lockRemainingMs: number };

export function commanderRestNotice(
  officers: readonly CommanderRestInput[],
  personalLead: CommanderRestInput | null,
): { readyInMs: number } | null {
  const all = personalLead ? [...officers, personalLead] : [...officers];
  if (all.length === 0) return null;
  if (all.some((c) => c.state === "available")) return null;
  const resting = all.filter((c) => c.state === "locked" && c.lockRemainingMs > 0);
  if (resting.length === 0) return null;
  return { readyInMs: Math.min(...resting.map((c) => c.lockRemainingMs)) };
}
