import type { Battle } from "@shared/schema";

/** The battles that ended last, newest first. The server sends battles in no particular order. */
export function recentBattles(battles: readonly Battle[], count: number): Battle[] {
  return battles.filter((b) => b.status === "resolved").sort((a, b) => b.resolveTs - a.resolveTs).slice(0, count);
}
