/**
 * Authoritative battle calculation — CANDIDATE (Claude). ONE model for the server resolver, the player-facing forecast and the
 * replay. Pure and deterministic: no clock, no randomness except the seed handed in.
 *
 *  - legacy-v1        reproduces main (c1dae3d) bit-for-bit in outcome, INCLUDING its known flaws (structures counted twice,
 *                     no defender Commander, no weapon/tactical input). Stored on every historical battle so replays never change.
 *  - authoritative-v2 the corrected model: every modifier applies EXACTLY ONCE (structurally enforced: a duplicate modifier id
 *                     throws), the defender's equipped Commander counts, tactical actions enter as explicit modifiers, and the
 *                     forecast is the exact server probability (not A/(A+D)).
 *
 * Every number in a result carries a step-by-step breakdown, so a player, the War Room and a replay all show the same sums.
 */
import { createHash } from "node:crypto";

// ── Breakdown with an exactly-once guard ────────────────────────────────────────────────────────
export interface Step { id: string; label: string; op: "base" | "add" | "mul" | "cap" | "floor"; value: number; after: number }
export interface Breakdown { total: number; steps: Step[] }

class Calc {
  private ids = new Set<string>();
  steps: Step[] = [];
  v = 0;
  private claim(id: string) {
    if (this.ids.has(id)) throw new Error(`modifier "${id}" would be applied twice`); // the structural exactly-once guard
    this.ids.add(id);
  }
  base(id: string, label: string, value: number) { this.claim(id); this.v = value; this.steps.push({ id, label, op: "base", value, after: value }); return this; }
  add(id: string, label: string, amount: number) { this.claim(id); if (amount === 0) return this; this.v += amount; this.steps.push({ id, label, op: "add", value: amount, after: this.v }); return this; }
  mul(id: string, label: string, factor: number) { this.claim(id); if (factor === 1) return this; this.v *= factor; this.steps.push({ id, label, op: "mul", value: factor, after: this.v }); return this; }
  done(): Breakdown { return { total: this.v, steps: this.steps }; }
}

// ── Constants (shared/schema.ts + server/engine/battle/tuning.ts at c1dae3d) ─────────────────────
export const K = {
  troops: 10, iron: 0.5, fuel: 0.8, crystal: 1.2, baseDefence: 15, improvementPower: 5, randMax: 10, morale: 0.15, radar: 0.9,
  orbitalHazard: 0.2, pillageRate: 0.3, structureLevels: { turret: 3, shield_gen: 5, fortress: 8 } as Record<string, number>,
  biome: { mountain: 1.4, volcanic: 1.3, tundra: 1.2, forest: 1.1, swamp: 1.1, plains: 1.0, desert: 0.9, water: 0.5 } as Record<string, number>,
} as const;

export type RulesId = "legacy-v1" | "authoritative-v2";
export interface BattleRules {
  id: RulesId;
  /** v1: structures raise the defence LEVEL (+3/5/8 per level) AND add 5 power per level again. v2: levels only. */
  structures: "levels-and-power" | "levels-only";
  /** v1: the defender's Commander is ignored (no code reads defenseBonus). v2: flat power, same unit as attackBonus. */
  commanderDefence: boolean;
  /** v1: the server always passes false. v2 stays "ignored" until it passes its balance run (owner decision 2026-12-22). */
  orbitalHazard: "ignored" | "applied";
  /** EMP stacking: v1 compounds (and permanently damages), v2 refreshes a timed effect and never touches the base level. */
  empStacking: "compound" | "refresh";
  tacticalModifiers: boolean;
}
export const LEGACY_V1: BattleRules = { id: "legacy-v1", structures: "levels-and-power", commanderDefence: false, orbitalHazard: "ignored", empStacking: "compound", tacticalModifiers: false };
export const AUTHORITATIVE_V2: BattleRules = { id: "authoritative-v2", structures: "levels-only", commanderDefence: true, orbitalHazard: "ignored", empStacking: "refresh", tacticalModifiers: true };
export const RULESETS: Record<RulesId, BattleRules> = { "legacy-v1": LEGACY_V1, "authoritative-v2": AUTHORITATIVE_V2 };

// ── Inputs ────────────────────────────────────────────────────────────────────────────────────────
export interface CommanderRef { id: string; attackBonus: number; defenseBonus: number; /** Codex's Genesis profile (identity only; no gameplay effect) */ genesisProfileId?: string | null }
export interface Commit { troops: number; iron: number; fuel: number; crystal: number }
export interface Improvement { type: string; level: number }
/** Timed effects on a plot. They expire by themselves and NEVER change a stored base value. damage: defence level × magnitude (floor, min 1). siege: defence power ×0.9. */
export interface TimedEffectLite { kind: "emp" | "sabotage" | "damage" | "siege" | "blockade"; startsAt: number; expiresAt: number; magnitude?: number }
export interface AttackerFacts { playerId: string; commander: CommanderRef | null; commit: Commit; moraleDebuffActive: boolean }
export interface DefenderFacts {
  playerId: string | null; commander: CommanderRef | null;
  plot: { plotId: number; biome: string; baseDefenceLevel: number; improvements: Improvement[]; effects: TimedEffectLite[] };
  orbitalHazardActive?: boolean;
}
/** A tactical modifier produced by an action (actions.ts). The id is globally unique per battle: `${side}:${actionId}`. */
export interface TacticalMod { id: string; label: string; side: "attack" | "defence"; op: "add" | "mul"; value: number }

export interface Forecast {
  winProbability: number;                       // exact: k/21 over the server's integer random factor
  winningFactors: number;                       // k of 21
  table: { randFactor: number; adjustedAttack: number; wins: boolean }[];
  ratio: number;
}
export interface BattleCalc { rules: RulesId; attack: Breakdown; defence: Breakdown; defenceLevel: Breakdown; forecast: Forecast }

const levelOf = (imps: Improvement[], t: string) => imps.filter((i) => i.type === t).reduce((s, i) => s + i.level, 0);

/** Effective defence LEVEL: base + structures (+3/5/8 per level) − active EMP (floored at 1). */
export function defenceLevelOf(d: DefenderFacts, now: number, rules: BattleRules): Breakdown {
  const c = new Calc().base("level:base", "Base defence level", d.plot.baseDefenceLevel);
  for (const [type, per] of Object.entries(K.structureLevels)) { const l = levelOf(d.plot.improvements, type); if (l) c.add(`level:${type}`, `${type} L${l} (+${per}/level)`, per * l); }
  const emps = d.plot.effects.filter((e) => e.kind === "emp" && e.startsAt <= now && now < e.expiresAt);
  if (emps.length) {
    const drop = 2 * (rules.empStacking === "compound" ? emps.length : 1);
    c.add("level:emp", `EMP (${emps.length} active)`, Math.max(1, c.v - drop) - c.v);
  }
  const dmg = d.plot.effects.filter((e) => e.kind === "damage" && e.startsAt <= now && now < e.expiresAt);
  if (dmg.length) { const m = Math.min(...dmg.map((e) => e.magnitude ?? 0.5)); c.add("level:damage", `Battle damage (level ×${m}, timed)`, Math.max(1, Math.floor(c.v * m)) - c.v); }
  return c.done();
}

/** Exact server win probability. The server draws r uniformly from the 21 integers [−10, 10]; attacker wins iff A·(1+r/100) > D. */
export function forecastFromPowers(attackPower: number, defencePower: number): Forecast {
  const table: Forecast["table"] = [];
  let k = 0;
  for (let r = -K.randMax; r <= K.randMax; r++) { const adj = attackPower * (1 + r / 100); const wins = adj > defencePower; if (wins) k++; table.push({ randFactor: r, adjustedAttack: adj, wins }); }
  return { winProbability: k / (2 * K.randMax + 1), winningFactors: k, table, ratio: defencePower > 0 ? attackPower / defencePower : Infinity };
}

/** What the client shows today (CommanderPanel.tsx:243) — kept ONLY so tests can quantify how wrong it is. */
export const legacyClientWinChance = (a: number, d: number): number => (d > 0 ? Math.min(95, Math.max(5, (a / (a + d)) * 100)) : 95);

export function computeBattle(att: AttackerFacts, def: DefenderFacts, now: number, rules: BattleRules, tactical: TacticalMod[] = []): BattleCalc {
  if (tactical.length && !rules.tacticalModifiers) throw new Error(`${rules.id} has no tactical modifiers`);
  const radar = levelOf(def.plot.improvements, "radar") > 0;
  const tm = (side: "attack" | "defence", op: "add" | "mul") => tactical.filter((m) => m.side === side && m.op === op);

  // ── attacker: sum of inputs, then tactical adds, then multipliers (radar, morale, tactical)
  const a = new Calc().base("atk:troops", `${att.commit.troops} troops ×${K.troops}`, att.commit.troops * K.troops);
  a.add("atk:iron", `${att.commit.iron} iron ×${K.iron}`, att.commit.iron * K.iron);
  a.add("atk:fuel", `${att.commit.fuel} fuel ×${K.fuel}`, att.commit.fuel * K.fuel);
  a.add("atk:crystal", `${att.commit.crystal} crystal ×${K.crystal}`, att.commit.crystal * K.crystal);
  if (att.commander) a.add(`atk:commander:${att.commander.id}`, `Commander ${att.commander.id} attack bonus (flat power)`, att.commander.attackBonus);
  for (const m of tm("attack", "add")) a.add(m.id, m.label, m.value);
  if (radar) a.mul("atk:radar", "Target radar −10%", K.radar);
  if (att.moraleDebuffActive) a.mul("atk:morale", `Low morale −${K.morale * 100}%`, 1 - K.morale);
  for (const m of tm("attack", "mul")) a.mul(m.id, m.label, m.value);

  // ── defender: level×15 [+ structure power in v1 only], terrain, hazard, then the Commander (a person, not terrain), tactical
  const lvl = defenceLevelOf(def, now, rules);
  const d = new Calc().base("def:level", `Defence level ${lvl.total} ×${K.baseDefence}`, lvl.total * K.baseDefence);
  if (rules.structures === "levels-and-power") {
    const extra = def.plot.improvements.filter((i) => i.type in K.structureLevels).reduce((s, i) => s + i.level * K.improvementPower, 0);
    d.add("def:structures_again", "Turret/shield/fortress counted a second time (legacy)", extra);
  }
  for (const m of tm("defence", "add").filter((m) => m.id.startsWith("pre:"))) d.add(m.id, m.label, m.value);
  const bm = K.biome[def.plot.biome] ?? 1;
  d.mul("def:biome", `${def.plot.biome} terrain ×${bm}`, bm);
  if (def.orbitalHazardActive && rules.orbitalHazard === "applied") d.mul("def:orbital", `Orbital hazard −${K.orbitalHazard * 100}%`, 1 - K.orbitalHazard);
  if (def.plot.effects.some((e) => e.kind === "siege" && e.startsAt <= now && now < e.expiresAt)) d.mul("def:siege", "Siege pressure ×0.9 (timed)", 0.9);
  if (rules.commanderDefence && def.commander) d.add(`def:commander:${def.commander.id}`, `Commander ${def.commander.id} defence bonus (flat power)`, def.commander.defenseBonus);
  for (const m of tm("defence", "add").filter((m) => !m.id.startsWith("pre:"))) d.add(m.id, m.label, m.value);
  for (const m of tm("defence", "mul")) d.mul(m.id, m.label, m.value);

  const attack = a.done(), defence = d.done();
  return { rules: rules.id, attack, defence, defenceLevel: lvl, forecast: forecastFromPowers(attack.total, defence.total) };
}

// ── Deterministic resolution (identical algorithms to server/engine/battle/random.ts and resolve.ts) ──
export function mulberry32(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s |= 0; s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export function hashSeed(...parts: (string | number)[]): number {
  const combined = parts.map(String).join("|"); let h = 0;
  for (let i = 0; i < combined.length; i++) h = ((h << 5) - h + combined.charCodeAt(i)) | 0;
  return Math.abs(h);
}
export interface Resolution { randFactor: number; adjustedAttack: number; defence: number; outcome: "attacker_wins" | "defender_wins" }
export function resolveFromPowers(attackPower: number, defencePower: number, seed: number): Resolution {
  const rng = mulberry32(seed);
  const randFactor = Math.floor(rng() * (2 * K.randMax + 1)) + -K.randMax;
  const adjustedAttack = attackPower * (1 + randFactor / 100);
  return { randFactor, adjustedAttack, defence: defencePower, outcome: adjustedAttack > defencePower ? "attacker_wins" : "defender_wins" };
}

/** Pillage as the server does it: 30 % of what is stored, rounded down, only when the attacker wins. */
export const pillage = (stored: { iron: number; fuel: number; crystal: number }, rate = K.pillageRate) =>
  ({ iron: Math.floor(stored.iron * rate), fuel: Math.floor(stored.fuel * rate), crystal: Math.floor(stored.crystal * rate) });

/** Full calculation sheet for a player or the War Room: the same sums as the resolver, as text. */
export function explainBattle(c: BattleCalc, res?: Resolution): string {
  const f = (b: Breakdown, title: string) => `${title}\n` + b.steps.map((s) => (s.op === "base" ? `  ${s.label} = ${r2(s.value)}` : `  ${s.op === "mul" ? "×" + r2(s.value) : (s.value >= 0 ? "+" : "") + r2(s.value)}  ${s.label} → ${r2(s.after)}`)).join("\n") + `\n  = ${r2(b.total)}`;
  const fc = c.forecast;
  return [f(c.attack, "ATTACK POWER"), f(c.defence, "DEFENCE POWER"),
    `FORECAST (${c.rules}): attacker wins ${fc.winningFactors} of 21 random factors = ${(fc.winProbability * 100).toFixed(1)} %  (power ratio ${r2(fc.ratio)})`,
    res ? `RESOLUTION: random factor ${res.randFactor >= 0 ? "+" : ""}${res.randFactor} % → attack ${r2(res.adjustedAttack)} vs defence ${r2(res.defence)} → ${res.outcome}` : ""].filter(Boolean).join("\n");
}
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Stable fingerprint of a calculation (for replay verification). */
export const calcFingerprint = (c: BattleCalc): string => createHash("sha256").update(JSON.stringify({ r: c.rules, a: c.attack, d: c.defence })).digest("hex").slice(0, 16);
