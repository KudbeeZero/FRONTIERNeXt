/**
 * What the replay SHOWS for a moment of the clock. Pure: the same moment always gives the same picture, forwards or backwards.
 * The engine settles a battle in one step and knows no flights, shots or hits. Everything here is staging, invented to accompany the recorded lines;
 * it may only use what this viewer was given, and may never contradict the recorded outcome.
 */
import type { ReplayArchive, ReplayClock, ReplayRole } from "@shared/battleReplay";

export type View = Omit<ReplayArchive, "integrity" | "seed"> & { role: ReplayRole };
export interface Staged {
  /** 0 far away, 1 above the settlement, and beyond 1 on the way home. */ approach: number;
  ships: number;
  /** 0 to 1. */ shield: number; hazard: number; fire: number; smoke: number;
  /** The shield breaks only if the attacker won. */ broken: boolean;
  cargo: number;
  caption: string;
}
const ease = (t: number) => { const x = Math.min(1, Math.max(0, t)); return x * x * (3 - 2 * x); };

export function stageAt(v: View, clock: ReplayClock): Staged {
  const kinds = v.events.map((e) => e.kind), start = (k: string) => { const i = kinds.indexOf(k as never); return i < 0 ? null : clock.scenes[i].at; }, len = clock.scenes[1] ? clock.scenes[1].at - clock.scenes[0].at : clock.end;
  const outcome = start("outcome") ?? clock.end, won = v.outcome === "attacker_wins", t = clock.at, into = (k: string, over = len) => { const s = start(k); return s === null ? 0 : ease((t - s) / over); };
  // The wing takes the whole time until fortune is drawn to arrive, so it is never "there" before the battle is decided.
  const arrive = Math.max(len, start("chance") ?? outcome), after = ease((t - outcome - len * 0.7) / (len * 0.9));
  const works = v.events.filter((e, i) => (e.kind === "defence" || e.kind === "terrain") && clock.scenes[i].at <= t).length, allWorks = v.events.filter((e) => e.kind === "defence" || e.kind === "terrain").length;
  const strike = Math.max(0, Math.min(1, (t - outcome) / (len * 0.8))), broken = won && t >= outcome + len * 0.45;
  const shield = broken ? 0 : allWorks ? 0.25 + 0.75 * (works / allWorks) : ease(t / arrive) * 0.7;
  return {
    approach: ease(t / arrive) + after, ships: v.sent ? Math.min(9, Math.max(3, Math.round(Math.sqrt(v.sent.troops)))) : 5,
    shield, hazard: into("hazard") * (1 - after), fire: strike > 0 && strike < 1 ? Math.sin(strike * Math.PI) : 0, smoke: won ? into("outcome", len * 1.2) : 0, broken,
    cargo: won ? into("spoils") : 0,
    caption: t < arrive * 0.98 ? "The attacking wing is on its way" : t < outcome ? "Fortune is drawn" : won ? "The defence gives way" : "The defence holds, the wing turns back",
  };
}

/** Worked out from the recorded strengths by the rules; not a record itself. */
export function reading(v: View) {
  const counted = v.attacker.power * (1 + v.chance / 100), margin = counted - v.defender.power, evenly = v.attacker.power > v.defender.power, won = v.outcome === "attacker_wins";
  return { counted, margin, byFortune: evenly !== won, needed: v.attacker.power > 0 ? (v.defender.power / v.attacker.power - 1) * 100 : null };
}
