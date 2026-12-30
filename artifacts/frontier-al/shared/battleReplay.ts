/**
 * A finished battle that can be watched again: what was sent, what counted, what was decided, what it cost. Pure and read only.
 *
 * The engine settles a battle in ONE step, from two strengths and one chance figure. It never simulates marches, single hits or losses.
 * So every event says what it rests on, and a player must show "staged" scenes (shared/battle-sequence.ts) as staging, not as fact.
 */
export const REPLAY_FORMAT = "frontier-replay/1";
/** The rules a battle was settled under. A change to strength, chance or raid rules needs a new name, and the old one stays readable. */
export const RULESET = "battle-rules/1";

/** launch: fixed when the attack left. rules: worked out by the rules from the launch. settled: decided at the end. recorded: something else that really happened meanwhile. */
export type Basis = "launch" | "rules" | "settled" | "recorded";
export type ReplayRole = "attacker" | "defender" | "spectator";
export type ReplayKind = "launched" | "strength" | "morale" | "defence" | "terrain" | "hazard" | "meanwhile" | "chance" | "outcome" | "spoils" | "influence";

export interface ReplayEvent {
  seq: number;
  /** Real milliseconds after the launch. */
  at: number;
  kind: ReplayKind;
  basis: Basis;
  side: "attacker" | "defender" | null;
  text: string;
  /** Strength this adds to its side, where it adds any. */
  power?: number;
}
export interface ReplayArchive {
  format: typeof REPLAY_FORMAT;
  ruleset: string;
  battleId: string;
  launchedAt: number;
  settledAt: number;
  place: { plotId: number; biome: string };
  attacker: { name: string; power: number };
  defender: { name: string; power: number };
  seed: number;
  chance: number;
  outcome: "attacker_wins" | "defender_wins";
  /** Left out for whoever may not know it. */
  sent?: { troops: number; iron: number; fuel: number; crystal: number; led: boolean };
  works?: { level: number; improvements: { type: string; level: number }[] };
  spoils?: { iron: number; fuel: number; crystal: number };
  events: ReplayEvent[];
  /** SHA-256 of everything else, in a fixed order of names. */
  integrity: string;
}

/** What this person may see. A spectator learns who, where, how strong and how it ended, but not what was sent, taken or built. */
export function replayFor(a: ReplayArchive, role: ReplayRole): Omit<ReplayArchive, "integrity" | "seed"> & { role: ReplayRole } {
  const { integrity: _i, seed: _s, ...open } = a;
  if (role !== "spectator") {
    // Both sides see the two forces, as in the battle report; what a side did meanwhile stays its own.
    const hidden = (e: ReplayEvent) => e.kind === "meanwhile" && e.side !== role;
    return { ...open, role, events: open.events.filter((e) => !hidden(e)) };
  }
  const { sent: _a, works: _w, spoils: _p, ...rest } = open;
  return { ...rest, role, events: open.events.filter((e) => ["launched", "chance", "outcome"].includes(e.kind)) };
}

// ── Playing it ────────────────────────────────────────────────────────────

export const SPEEDS = [0.25, 0.5, 1, 2, 4] as const;
export type Speed = (typeof SPEEDS)[number];
export interface Scene { at: number; seq: number }
export interface ReplayClock { at: number; end: number; playing: boolean; speed: Speed; scenes: Scene[] }
export type ReplayOrder =
  | { do: "play" | "pause" | "restart" | "next" | "previous" }
  | { do: "seek"; at: number } | { do: "speed"; speed: Speed } | { do: "goto"; seq: number } | { do: "tick"; ms: number };

const PER_EVENT = 2200;
/** Events are shown one after the other at a watchable pace; a ten-minute wait is not replayed as ten minutes. */
export function openReplay(events: ReplayEvent[]): ReplayClock {
  return { at: 0, end: Math.max(1, events.length) * PER_EVENT, playing: false, speed: 1, scenes: events.map((e, i) => ({ at: i * PER_EVENT, seq: e.seq })) };
}
export const currentScene = (c: ReplayClock): Scene | null => c.scenes.findLast((s) => s.at <= c.at) ?? null;

/** The only way a replay moves. It has no access to the game: watching can never settle, pay or change anything. */
export function steer(c: ReplayClock, o: ReplayOrder): ReplayClock {
  const to = (at: number, more: Partial<ReplayClock> = {}) => { const t = Math.min(c.end, Math.max(0, Number.isFinite(at) ? at : 0)); return { ...c, ...more, at: t }; };
  switch (o.do) {
    case "play": return c.at >= c.end ? to(0, { playing: true }) : { ...c, playing: true };
    case "pause": return { ...c, playing: false };
    case "restart": return to(0);
    case "seek": return to(o.at);
    case "speed": return { ...c, speed: o.speed };
    case "next": return to(c.scenes.find((s) => s.at > c.at)?.at ?? c.end, { playing: false });
    case "previous": return to(c.scenes.findLast((s) => s.at < (currentScene(c)?.at ?? 0))?.at ?? 0, { playing: false });
    case "goto": return to(c.scenes.find((s) => s.seq === o.seq)?.at ?? c.at);
    case "tick": { if (!c.playing) return c; const at = c.at + Math.max(0, o.ms) * c.speed; return to(at, { playing: at < c.end }); }
  }
}
