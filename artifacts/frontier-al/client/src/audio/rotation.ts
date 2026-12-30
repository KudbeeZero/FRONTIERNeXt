/**
 * Which piece comes next in a room that has several. Pure: what was heard lately is never chosen again at once,
 * and the rest are drawn by weight, so a long stay does not settle into one order.
 */
export function nextPiece(tracks: readonly string[], heard: readonly string[], weights: Readonly<Record<string, number>> = {}, random: () => number = Math.random): string {
  if (tracks.length < 2) return tracks[0];
  // Half the list, rounded up, sits out: with five pieces at least three others pass before one returns.
  const rest = Math.min(tracks.length - 1, Math.ceil(tracks.length / 2));
  const recent: string[] = [];
  for (let i = heard.length - 1; i >= 0 && recent.length < rest; i--) if (tracks.includes(heard[i]) && !recent.includes(heard[i])) recent.push(heard[i]);
  const pool = tracks.filter((t) => !recent.includes(t));
  const weight = (t: string) => weights[t] ?? 1;
  let at = random() * pool.reduce((sum, t) => sum + weight(t), 0);
  return pool.find((t) => (at -= weight(t)) < 0) ?? pool[pool.length - 1];
}

/** Attenuation that brings a louder recording down to the room's level. A quiet one is never turned up. */
export function trim(lufs: number | null | undefined, target: number): number {
  return typeof lufs === "number" && lufs > target ? 10 ** ((target - lufs) / 20) : 1;
}
