/**
 * FRONTIER authoritative modifier engine — CANDIDATE (Claude, 2026-12-22). Not application source.
 * Integration target: artifacts/frontier-al/shared/modifiers.ts, called by server (db.ts AND mem.ts),
 * client previews, Commander intelligence and War Room.
 *
 * Pure and deterministic: no clock, randomness or I/O. Time is passed in as `now`.
 * Stored state holds FACTS (what is built, timers, base levels). Every number players see is derived here.
 * Temporary effects are TimedEffects evaluated at `now`; nothing here ever edits a stored stat.
 *
 * Two rule sets:
 *  - CURRENT_RULES reproduces main c1dae3d exactly (for parity tests and migration).
 *  - PROPOSED_RULES encodes the owner's 2026-12-22 decisions.
 */

// ── Constants copied from main c1dae3d ─────────────────────────────────────────────
export const BASE_YIELD = { iron: 20, fuel: 12, crystal: 4 } as const; // shared/schema.ts:623
export const BIOME_YIELD: Record<string, { iron: number; fuel: number; crystal: number }> = { // shared/schema.ts:126-133
  volcanic: { iron: 1.8, fuel: 0.6, crystal: 2.5 }, mountain: { iron: 2.0, fuel: 0.4, crystal: 0.5 },
  desert: { iron: 0.6, fuel: 2.5, crystal: 0.3 }, forest: { iron: 1.2, fuel: 1.0, crystal: 1.5 },
  plains: { iron: 1.0, fuel: 1.0, crystal: 1.0 }, tundra: { iron: 0.8, fuel: 1.8, crystal: 0.8 },
  swamp: { iron: 0.7, fuel: 0.9, crystal: 2.0 }, water: { iron: 0.3, fuel: 0.3, crystal: 3.0 },
};
/** Battle biome table — owner decision: authoritative baseline. server/engine/battle/tuning.ts:32-41 */
export const BIOME_DEFENCE: Record<string, number> = { mountain: 1.4, volcanic: 1.3, tundra: 1.2, forest: 1.1, swamp: 1.1, plains: 1.0, desert: 0.9, water: 0.5 };
export const SATELLITE_YIELD_BONUS = 0.25;              // schema.ts:793
export const MINE_COOLDOWN_MS = 5 * 60_000;             // schema.ts:621
export const AI_LAB_COOLDOWN_STEP_MS = 30_000;          // db.ts:806-808
export const MIN_COOLDOWN_MS = 60_000;
export const POWER = { troops: 10, iron: 0.5, fuel: 0.8, crystal: 1.2 } as const; // tuning.ts:11-17,71
export const BASE_DEFENCE_POWER = 15;                   // tuning.ts:20
export const IMPROVEMENT_DEFENCE_PER_LEVEL = 5;         // tuning.ts:23
export const STRUCTURE_DEFENCE_LEVELS: Record<string, number> = { turret: 3, shield_gen: 5, fortress: 8 }; // db.ts:1372-1374, per build/level
export const RADAR_FACTOR = 0.9;                        // profileAdapter.ts
export const MORALE_ATTACK_PENALTY = 0.15;              // schema.ts:792
export const RAND_FACTOR_MAX = 10;                      // tuning.ts:49
export const BASE_STORAGE_CAPACITY = 800;               // schema.ts:624

// ── Types ───────────────────────────────────────────────────────────────────────────
export type Resource = "iron" | "fuel" | "crystal";
export type EffectKind = "sabotage" | "emp" | "orbital_burst" | "orbital_hazard";
export interface TimedEffect { kind: EffectKind; startsAt: number; expiresAt: number; sourceId?: string }
export interface Improvement { type: string; level: number }

export interface PlotFacts {
  biome: string;
  richness: number;            // 0-100
  influence?: number;          // 0-100, default 100
  yieldUpgrades: number;       // purchased +20% upgrades (facts, not a multiplier)
  /** Investment above the new cap that existed before the cap: preserved, never silently destroyed. */
  grandfatheredInvestment?: number;
  baseDefenceLevel: number;    // level bought with defence upgrades and left after permanent battle damage, EXCLUDING structures and debuffs
  baseStorageCapacity?: number;
  improvements: Improvement[];
  effects: TimedEffect[];
  subplot?: { archetype: string | null; powered: boolean; extractionBranches?: Partial<Record<Resource, number>> };
}
export interface PlayerFacts {
  factionId?: string | null;
  satelliteExpiresAt?: number[];
  commander?: { attackBonus: number; defenseBonus: number } | null;
}
export interface Rules {
  name: string;
  yieldUpgradeStep: number;
  maxYieldUpgrades: number;          // Infinity = uncapped
  investmentCap: number;             // Infinity = uncapped
  combinedCap: number;               // Infinity = uncapped
  dataCentre: "current-level" | "as-built-cumulative";
  structureDefence: "levels-only" | "levels-and-power"; // "levels-and-power" = current double count
  sabotage: { factor: number; stacking: "refresh" | "compound" };
  emp: { levels: number; floor: number; stacking: "refresh" | "compound" };
  enabled: { orbital: boolean; factionArchetype: boolean; powerPenalty: boolean; extractionBranches: boolean; commanderDefence: boolean };
  factionArchetypeBonus: Record<string, Record<string, number>>; // archetype -> faction -> bonus
  unpoweredFactor: number;
  orbitalBurst: number; orbitalHazard: number;
}

export const CURRENT_RULES: Rules = {
  name: "current (main c1dae3d)",
  yieldUpgradeStep: 0.2, maxYieldUpgrades: Infinity, investmentCap: Infinity, combinedCap: Infinity,
  dataCentre: "as-built-cumulative", structureDefence: "levels-and-power",
  sabotage: { factor: 0.5, stacking: "compound" }, emp: { levels: 2, floor: 1, stacking: "compound" },
  enabled: { orbital: false, factionArchetype: false, powerPenalty: false, extractionBranches: false, commanderDefence: false },
  factionArchetypeBonus: { resource: { SPECTRE: 0.15 } }, unpoweredFactor: 1, orbitalBurst: 0.5, orbitalHazard: -0.4,
};
export const PROPOSED_RULES: Rules = {
  name: "proposed (owner decisions 2026-12-22)",
  yieldUpgradeStep: 0.2, maxYieldUpgrades: 5, investmentCap: 2.5, combinedCap: 4,
  dataCentre: "current-level", structureDefence: "levels-only",
  sabotage: { factor: 0.5, stacking: "refresh" }, emp: { levels: 2, floor: 1, stacking: "refresh" },
  // Activation of dormant mechanics stays OFF until each passes its balance simulation.
  enabled: { orbital: false, factionArchetype: false, powerPenalty: false, extractionBranches: false, commanderDefence: false },
  factionArchetypeBonus: { resource: { SPECTRE: 0.15 } }, unpoweredFactor: 0.75, orbitalBurst: 0.5, orbitalHazard: -0.4,
};

export interface Step { id: string; label: string; op: "base" | "mul" | "add" | "cap" | "round"; value: number; after: number }
export interface Breakdown { total: number; steps: Step[] }

// ── Helpers ─────────────────────────────────────────────────────────────────────────
const levelOf = (imps: Improvement[], type: string) => imps.find((i) => i.type === type)?.level ?? 0;
const active = (effects: TimedEffect[], kind: EffectKind, now: number) => effects.filter((e) => e.kind === kind && e.startsAt <= now && now < e.expiresAt);
const pct = (f: number) => `${f >= 1 ? "+" : "−"}${Math.round(Math.abs(f - 1) * 100)}%`;
const minutesLeft = (until: number, now: number) => `${Math.max(1, Math.ceil((until - now) / 60_000))} min left`;

class Builder {
  steps: Step[] = []; v: number;
  constructor(id: string, label: string, value: number) { this.v = value; this.steps.push({ id, label, op: "base", value, after: value }); }
  mul(id: string, label: string, f: number) { if (f === 1) return this; this.v *= f; this.steps.push({ id, label, op: "mul", value: f, after: this.v }); return this; }
  add(id: string, label: string, a: number) { if (a === 0) return this; this.v += a; this.steps.push({ id, label, op: "add", value: a, after: this.v }); return this; }
  cap(id: string, label: string, max: number) { if (this.v > max) { this.v = max; this.steps.push({ id, label, op: "cap", value: max, after: max }); } return this; }
  floor() { const f = Math.floor(this.v + 1e-9); this.steps.push({ id: "round", label: "Rounded down", op: "round", value: f, after: f }); this.v = f; return { total: f, steps: this.steps }; }
  done() { return { total: this.v, steps: this.steps }; }
}

/** Data Centre contribution. current-level: 0.05×level (+15% at L3). as-built: 0.05×(1+…+L) (+30% at L3, today's behaviour). */
export function dataCentreContribution(level: number, mode: Rules["dataCentre"]): number {
  return mode === "current-level" ? 0.05 * level : 0.05 * (level * (level + 1)) / 2;
}

/** Permanent investment multiplier (stage 2). */
export function investmentMultiplier(plot: PlotFacts, rules: Rules): Breakdown {
  const b = new Builder("investment", "Base investment", 1);
  const upgrades = Math.min(plot.yieldUpgrades, rules.maxYieldUpgrades);
  b.add("yield_upgrades", `${upgrades} yield upgrade${upgrades === 1 ? "" : "s"} (+${Math.round(rules.yieldUpgradeStep * 100)}% each)`, upgrades * rules.yieldUpgradeStep);
  const dc = levelOf(plot.improvements, "data_centre");
  b.add("data_centre", `Data Centre L${dc}`, dataCentreContribution(dc, rules.dataCentre));
  b.cap("investment_cap", `Investment cap ×${rules.investmentCap}`, rules.investmentCap);
  if (plot.grandfatheredInvestment && plot.grandfatheredInvestment > b.v) {
    b.v = plot.grandfatheredInvestment;
    b.steps.push({ id: "grandfathered", label: "Existing investment preserved above the cap", op: "cap", value: b.v, after: b.v });
  }
  return b.done();
}

/** Mining yield per action, one breakdown per resource. Floors once, at the end. */
export function miningYield(plot: PlotFacts, player: PlayerFacts, now: number, rules: Rules): Record<Resource, Breakdown> {
  const inv = investmentMultiplier(plot, rules).total;
  const out = {} as Record<Resource, Breakdown>;
  for (const r of ["iron", "fuel", "crystal"] as Resource[]) {
    const biome = BIOME_YIELD[plot.biome] ?? BIOME_YIELD.plains;
    const b = new Builder("base", `Base ${r}`, BASE_YIELD[r]);
    b.mul("biome", `${plot.biome} ${pct(biome[r])}`, biome[r]);
    b.mul("richness", `Richness ${plot.richness}`, plot.richness / 100);
    const start = b.v;
    b.mul("investment", `Investment ×${inv.toFixed(2)}`, inv);
    // Stage 3: ownership / structure
    if (plot.subplot && rules.enabled.factionArchetype && plot.subplot.archetype) {
      const bonus = rules.factionArchetypeBonus[plot.subplot.archetype]?.[player.factionId ?? ""] ?? 0;
      b.mul("faction_archetype", `${player.factionId} ${plot.subplot.archetype} bonus`, 1 + bonus);
    }
    if (plot.subplot && rules.enabled.extractionBranches) {
      const lvl = plot.subplot.extractionBranches?.[r] ?? 0;
      b.mul("extraction_branch", `Extraction Complex ${r} L${lvl}`, 1 + 0.1 * lvl);
    }
    if (plot.subplot && rules.enabled.powerPenalty && !plot.subplot.powered) b.mul("unpowered", "Unpowered (no energy subplot)", rules.unpoweredFactor);
    // Stage 4: temporary world effects
    const sats = (player.satelliteExpiresAt ?? []).filter((t) => t > now);
    if (sats.length) b.mul("satellite", `Satellite (${minutesLeft(Math.max(...sats), now)})`, 1 + SATELLITE_YIELD_BONUS);
    if (rules.enabled.orbital) {
      const burst = active(plot.effects, "orbital_burst", now);
      if (burst.length) b.mul("orbital_burst", `Orbital resource burst (${minutesLeft(Math.max(...burst.map((e) => e.expiresAt)), now)})`, 1 + rules.orbitalBurst);
      const haz = active(plot.effects, "orbital_hazard", now);
      if (haz.length) b.mul("orbital_hazard", `EMP storm (${minutesLeft(Math.max(...haz.map((e) => e.expiresAt)), now)})`, 1 + rules.orbitalHazard);
    }
    // Stage 5: hostile effects and influence
    const sab = active(plot.effects, "sabotage", now);
    if (sab.length) {
      const f = rules.sabotage.stacking === "compound" ? Math.pow(rules.sabotage.factor, sab.length) : rules.sabotage.factor;
      b.mul("sabotage", `Sabotaged (${minutesLeft(Math.max(...sab.map((e) => e.expiresAt)), now)})`, f);
    }
    b.mul("influence", `Influence ${plot.influence ?? 100}`, (plot.influence ?? 100) / 100);
    // Stage 6: combined cap relative to the unmodified (biome × richness) yield, then one rounding step
    if (Number.isFinite(rules.combinedCap)) b.cap("combined_cap", `Combined bonus cap ×${rules.combinedCap}`, start * rules.combinedCap);
    out[r] = b.floor();
  }
  return out;
}

export function mineCooldownMs(plot: PlotFacts): Breakdown {
  const b = new Builder("base", "Mine cooldown", MINE_COOLDOWN_MS);
  b.add("ai_lab", `AI Lab L${levelOf(plot.improvements, "ai_lab")}`, -AI_LAB_COOLDOWN_STEP_MS * levelOf(plot.improvements, "ai_lab"));
  if (b.v < MIN_COOLDOWN_MS) { b.v = MIN_COOLDOWN_MS; b.steps.push({ id: "floor", label: "Minimum 1 min", op: "cap", value: MIN_COOLDOWN_MS, after: MIN_COOLDOWN_MS }); }
  return b.done();
}

export function storageCapacity(plot: PlotFacts): Breakdown {
  const b = new Builder("base", "Base storage", plot.baseStorageCapacity ?? BASE_STORAGE_CAPACITY);
  b.add("storage_depot", `Storage Depot L${levelOf(plot.improvements, "storage_depot")}`, 200 * levelOf(plot.improvements, "storage_depot"));
  b.add("fortress", "Fortress", 50 * Math.min(1, levelOf(plot.improvements, "fortress")));
  return b.done();
}

/** Effective defence LEVEL (structures and EMP applied at calculation time). */
export function defenceLevel(plot: PlotFacts, now: number, rules: Rules): Breakdown {
  const b = new Builder("base", "Base defence level", plot.baseDefenceLevel);
  for (const [type, perLevel] of Object.entries(STRUCTURE_DEFENCE_LEVELS)) {
    const lvl = levelOf(plot.improvements, type);
    b.add(type, `${type} L${lvl} (+${perLevel}/level)`, perLevel * lvl);
  }
  // No cap here: today's server lets structures lift defence above the upgrade cap of 10 (db.ts:1372-1374).
  const emps = active(plot.effects, "emp", now);
  if (emps.length) {
    const drop = rules.emp.levels * (rules.emp.stacking === "compound" ? emps.length : 1);
    const after = Math.max(rules.emp.floor, b.v - drop);
    b.add("emp", `EMP (${minutesLeft(Math.max(...emps.map((e) => e.expiresAt)), now)})`, after - b.v);
  }
  return b.done();
}

export interface AttackFacts { troops: number; iron: number; fuel: number; crystal: number; commanderAttackBonus: number; moraleDebuffActive: boolean }
export interface TargetFacts { plot: PlotFacts; defenderCommanderDefence?: number; orbitalHazardActive?: boolean }

/** Pre-random attacker and final defender power, matching resolve.ts + profileAdapter.ts under CURRENT_RULES. */
export function battlePowers(atk: AttackFacts, target: TargetFacts, now: number, rules: Rules): { attack: Breakdown; defence: Breakdown } {
  const radar = levelOf(target.plot.improvements, "radar") > 0;
  const a = new Builder("troops", `${atk.troops} troops ×${POWER.troops}`, atk.troops * POWER.troops);
  a.add("iron", `${atk.iron} iron ×${POWER.iron}`, atk.iron * POWER.iron);
  a.add("fuel", `${atk.fuel} fuel ×${POWER.fuel}`, atk.fuel * POWER.fuel);
  a.add("crystal", `${atk.crystal} crystal ×${POWER.crystal}`, atk.crystal * POWER.crystal);
  a.add("commander", "Commander attack bonus", atk.commanderAttackBonus);
  if (radar) a.mul("radar", "Target radar −10%", RADAR_FACTOR);
  if (atk.moraleDebuffActive) a.mul("morale", "Low morale −15%", 1 - MORALE_ATTACK_PENALTY);

  const lvl = defenceLevel(target.plot, now, rules).total;
  const d = new Builder("defence_level", `Defence level ${lvl} ×${BASE_DEFENCE_POWER}`, lvl * BASE_DEFENCE_POWER);
  if (rules.structureDefence === "levels-and-power") {
    const extra = target.plot.improvements.filter((i) => i.type in STRUCTURE_DEFENCE_LEVELS).reduce((s, i) => s + i.level * IMPROVEMENT_DEFENCE_PER_LEVEL, 0);
    d.add("structures_again", "Turrets/shields/fortress (counted a second time)", extra);
  }
  if (rules.enabled.commanderDefence && target.defenderCommanderDefence) d.add("commander_defence", "Defending Commander", target.defenderCommanderDefence * BASE_DEFENCE_POWER);
  const bm = BIOME_DEFENCE[target.plot.biome] ?? 1;
  d.mul("biome", `${target.plot.biome} terrain ×${bm}`, bm);
  if (target.orbitalHazardActive) d.mul("orbital_hazard", "Orbital hazard −20%", 0.8);
  return { attack: a.done(), defence: d.done() };
}

/** Exact server win probability: randFactor is a uniform integer in [−10, 10]; attacker wins if attack×(1+r/100) > defence. */
export function winProbability(attackPower: number, defencePower: number): number {
  let wins = 0;
  for (let r = -RAND_FACTOR_MAX; r <= RAND_FACTOR_MAX; r++) if (attackPower * (1 + r / 100) > defencePower) wins++;
  return wins / (2 * RAND_FACTOR_MAX + 1);
}

/** Apply a new timed effect. Reapplication under "refresh" extends the timer; it never stacks magnitude. */
export function applyEffect(effects: TimedEffect[], e: TimedEffect, now: number, stacking: "refresh" | "compound"): TimedEffect[] {
  const live = effects.filter((x) => x.expiresAt > now);
  if (stacking === "compound") return [...live, e];
  const same = live.find((x) => x.kind === e.kind);
  if (!same) return [...live, e];
  return live.map((x) => (x === same ? { ...x, expiresAt: Math.max(x.expiresAt, e.expiresAt) } : x));
}

/** Render a breakdown for players. */
export function explain(b: Breakdown, unit = ""): string {
  return b.steps.map((s) => (s.op === "base" ? `${s.label}: ${round2(s.value)}${unit}` : `  ${s.op === "mul" ? "×" + round2(s.value) : s.op === "add" ? (s.value >= 0 ? "+" : "") + round2(s.value) : "→"} ${s.label} → ${round2(s.after)}`)).join("\n") + `\n  = ${round2(b.total)}${unit}`;
}
const round2 = (n: number) => Math.round(n * 100) / 100;

// ── Evidence-based repair of legacy plots (owner: no silent destruction) ─────────────────
export interface LegacyParcel {
  yieldMultiplier: number; defenseLevel: number; storageCapacity: number; improvements: Improvement[];
  sabotageDebuffUntil?: number | null; empDebuffUntil?: number | null;
}
export interface RepairReport { facts: Pick<PlotFacts, "yieldUpgrades" | "grandfatheredInvestment" | "baseDefenceLevel" | "baseStorageCapacity">; effects: TimedEffect[]; notes: string[]; needsReview: boolean }

/**
 * Derive facts from a legacy row using only what the row proves.
 * Today's code wrote: yieldMultiplier = 1 + 0.2×upgrades + DataCentre(as built) [×0.5 while sabotaged];
 * defenseLevel = base + 3/5/8 per structure level [−2 while EMP'd, floored at 1]; capacity = base + 200/depot level + 50 fortress.
 */
export function deriveFactsFromLegacy(p: LegacyParcel, now: number): RepairReport {
  const notes: string[] = []; let needsReview = false; const effects: TimedEffect[] = [];
  let ym = p.yieldMultiplier;
  if (p.sabotageDebuffUntil && p.sabotageDebuffUntil > now) {
    ym *= 2; effects.push({ kind: "sabotage", startsAt: now, expiresAt: p.sabotageDebuffUntil });
    notes.push("Active sabotage: stored multiplier was halved; restored ×2 and kept as a timed effect.");
  }
  const dc = dataCentreContribution(levelOf(p.improvements, "data_centre"), "as-built-cumulative");
  const upgradesExact = (ym - 1 - dc) / 0.2;
  const upgrades = Math.max(0, Math.round(upgradesExact));
  if (Math.abs(upgradesExact - upgrades) > 1e-6) { needsReview = true; notes.push(`Multiplier ${p.yieldMultiplier} does not decompose into whole upgrades (${upgradesExact.toFixed(3)}): likely earlier sabotage-restore damage; needs history evidence.`); }
  const proposedInvestment = Math.min(2.5, 1 + 0.2 * Math.min(upgrades, 5) + dataCentreContribution(levelOf(p.improvements, "data_centre"), "current-level"));
  const legacyInvestment = ym;
  const grandfathered = legacyInvestment > proposedInvestment + 1e-9 ? legacyInvestment : undefined;
  if (grandfathered) notes.push(`Existing investment ×${legacyInvestment.toFixed(2)} exceeds the new rules (×${proposedInvestment.toFixed(2)}): preserved as grandfathered.`);

  let def = p.defenseLevel;
  if (p.empDebuffUntil && p.empDebuffUntil > now) {
    effects.push({ kind: "emp", startsAt: now, expiresAt: p.empDebuffUntil });
    if (def <= 1) { needsReview = true; notes.push("Active EMP on a defence-1 plot: the floor hid how much was removed; base level needs evidence."); }
    def += 2; notes.push("Active EMP: +2 restored to the base; EMP kept as a timed effect.");
  }
  const structures = Object.entries(STRUCTURE_DEFENCE_LEVELS).reduce((s, [t, per]) => s + per * levelOf(p.improvements, t), 0);
  let baseDef = def - structures;
  if (baseDef < 1) { needsReview = true; notes.push(`Stored defence ${p.defenseLevel} is below what its structures alone grant (${structures}); capped/damaged history; base set to 1.`); baseDef = 1; }
  const baseCap = p.storageCapacity - 200 * levelOf(p.improvements, "storage_depot") - 50 * Math.min(1, levelOf(p.improvements, "fortress"));
  return { facts: { yieldUpgrades: upgrades, grandfatheredInvestment: grandfathered, baseDefenceLevel: baseDef, baseStorageCapacity: baseCap }, effects, notes, needsReview };
}
