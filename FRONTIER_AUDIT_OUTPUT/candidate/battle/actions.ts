/**
 * Offensive and defensive actions — CANDIDATE, SIMULATION ONLY (Claude). Nothing here is active in the live game and no number
 * here is balanced: every figure is a proposal sized against today's costs (attack 30 iron + 20 fuel, upgrades 50–150 iron) and must
 * pass a balance run before the owner activates it.
 *
 * Every action has: requirements, resource cost, cooldown, duration, countermeasure, strategic effect, failure behaviour and
 * recovery behaviour. Countermeasures are RULES enforced by `interpret`, not prose (see actions.test.mts).
 */
import type { TacticalMod, TimedEffectLite } from "./calc.ts";
import type { Resource } from "./ledger.ts";

export type Phase = "PLANNING" | "MOBILIZING" | "IN_TRANSIT" | "DETECTED" | "ENGAGEMENT" | "TACTICAL_RESPONSE" | "RESOLVING" | "COMPLETED" | "WITHDRAWN" | "CANCELLED";
export type Side = "attacker" | "defender";
export type OffenseId = "recon" | "resource_raid" | "precision_strike" | "full_assault" | "sabotage" | "siege" | "blockade" | "temporary_occupation";
export type DefenseId = "reinforcement" | "fortification" | "shield_activation" | "counterattack" | "resource_evacuation" | "emergency_repair" | "decoys" | "allied_assistance";
export type ActionId = OffenseId | DefenseId;
export type Cost = Partial<Record<Resource | "troops", number>>;

export interface Params { troops?: number; allyId?: string }
export interface Decision { side: Side; actionId: ActionId; params: Params; by: string; seq: number }
/** What an action may need to know when it takes effect. */
export interface FxCtx { params: Params; biomeMod: number; allyTroops?: number }

export interface Flags {
  pillageRate?: number; noPillage?: boolean; noDefenceDamage?: boolean; reveal?: boolean; structureDamage?: boolean;
  troopLossOnDefeat?: number;           // fraction of committed troops lost when this side loses
  extraMoraleOnDefeat?: boolean;
  sabotage?: boolean; siege?: boolean; blockade?: boolean; occupy?: boolean; garrison?: number;
  evacuate?: number; clearEffects?: boolean; decoy?: boolean; bypassShield?: boolean;
}
export interface Fx { mods: TacticalMod[]; flags: Flags }

export interface ActionDef {
  id: ActionId; side: "offense" | "defense"; name: string; phases: Phase[];
  requirements: string[]; cost: Cost; cooldownMs: number; durationMs: number;
  /** ids of the OTHER side's actions that counter this one (enforced in `interpret`). */
  countermeasures: ActionId[];
  strategicEffect: string; failure: string; recovery: string; simulationOnly: true;
  /** Programmatic refusal reasons beyond the text requirements. */
  check?: (c: { has: (t: string) => boolean; troops: number; params: Params; isAlly?: boolean }) => string | null;
  effect: (c: FxCtx) => Fx;
}

const MIN = 60_000;
const A = (id: string, label: string, op: "add" | "mul", value: number): TacticalMod => ({ id: `attack:${id}`, label, side: "attack", op, value });
const D = (id: string, label: string, op: "add" | "mul", value: number, pre = false): TacticalMod => ({ id: `${pre ? "pre:" : ""}defence:${id}`, label, side: "defence", op, value });

export const ACTIONS: Record<ActionId, ActionDef> = {
  // ───────────────────────────────────────────────── OFFENSE
  recon: {
    id: "recon", side: "offense", name: "Reconnaissance", phases: ["PLANNING", "IN_TRANSIT"],
    requirements: ["A Commander is equipped", "Target is within sensor range"], cost: { fuel: 10 }, cooldownMs: 5 * MIN, durationMs: 0,
    countermeasures: ["decoys"], strategicEffect: "Reveals the target's exact defence calculation (every step) and forecast before committing forces; no power change.",
    failure: "A target with radar detects the probe: the battle is marked DETECTED and the defender is warned. Decoys make the report wrong (defence shown 20 % low).",
    recovery: "None needed; the fuel is spent. The report stays valid until the target changes.", simulationOnly: true,
    effect: () => ({ mods: [], flags: { reveal: true } }),
  },
  resource_raid: {
    id: "resource_raid", side: "offense", name: "Resource raid", phases: ["PLANNING"],
    requirements: ["At least 1 troop", "Target has stored resources"], cost: { iron: 20, troops: 1 }, cooldownMs: 10 * MIN, durationMs: 0,
    countermeasures: ["resource_evacuation"], strategicEffect: "Light force (attack ×0.7) that takes 45 % of stored resources on a win instead of 30 %, with no defence damage and no occupation.",
    failure: "On defeat the raid force is lost and nothing is taken.", recovery: "None: a raid leaves no lasting effect on the plot.", simulationOnly: true,
    effect: () => ({ mods: [A("resource_raid", "Raid force ×0.7", "mul", 0.7)], flags: { pillageRate: 0.45, noDefenceDamage: true } }),
  },
  precision_strike: {
    id: "precision_strike", side: "offense", name: "Precision strike", phases: ["PLANNING", "ENGAGEMENT"],
    requirements: ["At least 5 troops", "10 crystal for targeting"], cost: { fuel: 15, crystal: 10 }, cooldownMs: 20 * MIN, durationMs: 0,
    countermeasures: ["decoys"], strategicEffect: "Attack ×1.1, ignores the target's terrain bonus and bypasses its shield; on a win damages one structure level instead of the whole plot.",
    failure: "On defeat the crystal is lost.", recovery: "Structure damage is a timed effect that expires (it never alters base levels).", simulationOnly: true,
    effect: (c) => ({ mods: [A("precision_strike", "Precision ×1.1", "mul", 1.1), ...(c.biomeMod > 1 ? [D("precision_strike", `Terrain ignored (÷${c.biomeMod})`, "mul", 1 / c.biomeMod)] : [])], flags: { structureDamage: true, bypassShield: true } }),
    check: (c) => (c.troops >= 5 ? null : "needs at least 5 troops"),
  },
  full_assault: {
    id: "full_assault", side: "offense", name: "Full assault", phases: ["PLANNING", "ENGAGEMENT"],
    requirements: ["At least 10 troops"], cost: { iron: 40, fuel: 30 }, cooldownMs: 15 * MIN, durationMs: 0,
    countermeasures: ["fortification", "counterattack"], strategicEffect: "Attack ×1.25: the strongest single blow, at the price of heavy losses.",
    failure: "On defeat 100 % of the committed troops are lost (50 % for other objectives) and the attacker's morale suffers double.",
    recovery: "Morale debuff expires on its normal timer; troops are not recoverable.", simulationOnly: true,
    effect: () => ({ mods: [A("full_assault", "Full assault ×1.25", "mul", 1.25)], flags: { troopLossOnDefeat: 1, extraMoraleOnDefeat: true } }),
    check: (c) => (c.troops >= 10 ? null : "needs at least 10 troops"),
  },
  sabotage: {
    id: "sabotage", side: "offense", name: "Sabotage", phases: ["PLANNING"],
    requirements: ["At least 2 troops", "Not usable if the target is already warned (DETECTED)"], cost: { iron: 20, crystal: 8 }, cooldownMs: 30 * MIN, durationMs: 30 * MIN,
    countermeasures: ["emergency_repair", "decoys"], strategicEffect: "Covert strike team (attack ×0.6). On a win the target's mining yield is halved for 30 minutes (a timed effect that refreshes, never stacks, never alters the stored multiplier).",
    failure: "If the strike is DETECTED it is aborted: the cost is lost and nothing happens.", recovery: "Expires after 30 minutes; emergency repair clears it immediately.", simulationOnly: true,
    effect: () => ({ mods: [A("sabotage", "Covert team ×0.6", "mul", 0.6)], flags: { sabotage: true, noPillage: true, noDefenceDamage: true } }),
  },
  siege: {
    id: "siege", side: "offense", name: "Siege", phases: ["PLANNING"],
    requirements: ["At least 2 troops", "A friendly plot within 0.11 rad"], cost: { iron: 50, fuel: 40 }, cooldownMs: 60 * MIN, durationMs: 60 * MIN,
    countermeasures: ["fortification", "allied_assistance"], strategicEffect: "Attack ×0.9 now, but the target's defence is ×0.9 for 60 minutes and up to 3 nearest enemy plots lose 1 defence level for 60 minutes (nearest-first by real distance).",
    failure: "A defeated siege still applies its pressure unless an ally is assisting.", recovery: "All siege effects are timed and expire; no base level is ever reduced.", simulationOnly: true,
    effect: () => ({ mods: [A("siege", "Siege train ×0.9", "mul", 0.9)], flags: { siege: true, noPillage: true } }),
  },
  blockade: {
    id: "blockade", side: "offense", name: "Blockade", phases: ["PLANNING"],
    requirements: ["At least 3 troops", "A friendly plot within 0.11 rad"], cost: { iron: 30, fuel: 30 }, cooldownMs: 45 * MIN, durationMs: 120 * MIN,
    countermeasures: ["allied_assistance", "counterattack"], strategicEffect: "Attack ×0.8. On a win the target's collection is halved for 2 hours while the blockader pays 5 fuel per 10 minutes.",
    failure: "If the upkeep cannot be paid the blockade lapses at once.", recovery: "Ends at 2 hours, on lapse, or when an ally relieves the plot.", simulationOnly: true,
    effect: () => ({ mods: [A("blockade", "Blockading force ×0.8", "mul", 0.8)], flags: { blockade: true, noPillage: true, noDefenceDamage: true } }),
  },
  temporary_occupation: {
    id: "temporary_occupation", side: "offense", name: "Temporary occupation", phases: ["PLANNING"],
    requirements: ["At least 5 troops (half stay as the garrison)", "Not against a protected or newly established plot"], cost: { iron: 40, fuel: 30 }, cooldownMs: 60 * MIN, durationMs: 24 * 60 * MIN,
    countermeasures: ["counterattack", "allied_assistance"], strategicEffect: "On a win the plot is OCCUPIED, not taken: the NFT owner never changes. The occupier receives 30 % of its production and pays upkeep (see occupation.ts).",
    failure: "On defeat the garrison troops are lost and there is no occupation.", recovery: "Ends after 24 hours, by liberation, or when the occupier cannot pay; the owner then holds a recovery shield.", simulationOnly: true,
    effect: () => ({ mods: [], flags: { occupy: true, garrison: 0.5, noPillage: true } }),
    check: (c) => (c.troops >= 5 ? null : "needs at least 5 troops"),
  },
  // ───────────────────────────────────────────────── DEFENSE
  reinforcement: {
    id: "reinforcement", side: "defense", name: "Reinforcement", phases: ["DETECTED", "ENGAGEMENT", "TACTICAL_RESPONSE"],
    requirements: ["Troops available at the defender's base", "1–20 troops"], cost: { iron: 2, troops: 1 /* per troop sent */ }, cooldownMs: 10 * MIN, durationMs: 0,
    countermeasures: [], strategicEffect: "Adds 10 defence power per troop (flat, after terrain), the same exchange rate attackers get.",
    failure: "If the defence loses, half the reinforcing troops are lost.", recovery: "Surviving troops return to the base when the battle ends.", simulationOnly: true,
    effect: (c) => ({ mods: [D("reinforcement", `Reinforcement ${c.params.troops ?? 0} troops ×10`, "add", (c.params.troops ?? 0) * 10)], flags: { troopLossOnDefeat: 0.5 } }),
    check: (c) => ((c.params.troops ?? 0) >= 1 && (c.params.troops ?? 0) <= 20 ? null : "troops must be 1–20"),
  },
  fortification: {
    id: "fortification", side: "defense", name: "Fortification", phases: ["DETECTED", "ENGAGEMENT", "TACTICAL_RESPONSE"],
    requirements: ["Iron and fuel in the base"], cost: { iron: 50, fuel: 20 }, cooldownMs: 30 * MIN, durationMs: 30 * MIN,
    countermeasures: ["siege"], strategicEffect: "+2 defence levels (scaled by terrain) for 30 minutes; against a siege it also cancels the siege's defence penalty.",
    failure: "None: the work is done even if the battle is lost.", recovery: "The extra levels expire after 30 minutes; the base level is untouched.", simulationOnly: true,
    effect: () => ({ mods: [D("fortification", "Fortification +2 levels", "add", 30, true)], flags: {} }),
  },
  shield_activation: {
    id: "shield_activation", side: "defense", name: "Shield activation", phases: ["DETECTED", "ENGAGEMENT", "TACTICAL_RESPONSE"],
    requirements: ["A Shield Generator on the plot"], cost: { fuel: 25, crystal: 5 }, cooldownMs: 30 * MIN, durationMs: 0,
    countermeasures: ["precision_strike"], strategicEffect: "Attacker power ×0.9 for this battle.",
    failure: "A precision strike bypasses the shield: the cost is lost and there is no effect.", recovery: "None needed.", simulationOnly: true,
    effect: () => ({ mods: [{ id: "defence:shield_activation", label: "Shield ×0.9 on attackers", side: "attack", op: "mul", value: 0.9 }], flags: {} }),
    check: (c) => (c.has("shield_gen") ? null : "needs a Shield Generator"),
  },
  counterattack: {
    id: "counterattack", side: "defense", name: "Counterattack", phases: ["ENGAGEMENT", "TACTICAL_RESPONSE"],
    requirements: ["At least 3 troops", "An equipped Commander"], cost: { iron: 20, fuel: 15, troops: 1 /* per troop */ }, cooldownMs: 20 * MIN, durationMs: 0,
    countermeasures: ["full_assault"], strategicEffect: "A sortie that inflicts 8 casualties-worth of attack power per troop on the attackers.",
    failure: "If the defence loses, all sortie troops are lost.", recovery: "Surviving sortie troops return after the battle.", simulationOnly: true,
    effect: (c) => ({ mods: [A("counterattack_losses", `Counterattack casualties (${c.params.troops ?? 0} troops × 8)`, "add", -(c.params.troops ?? 0) * 8)], flags: { troopLossOnDefeat: 1 } }),
    check: (c) => ((c.params.troops ?? 0) >= 3 ? null : "needs at least 3 troops"),
  },
  resource_evacuation: {
    id: "resource_evacuation", side: "defense", name: "Resource evacuation", phases: ["DETECTED", "ENGAGEMENT", "TACTICAL_RESPONSE"],
    requirements: ["Stored resources on the plot"], cost: { fuel: 15 }, cooldownMs: 20 * MIN, durationMs: 20 * MIN,
    countermeasures: [], strategicEffect: "80 % of stored resources are moved out of reach: they cannot be pillaged. They come back after 20 minutes.",
    failure: "No downside: the fuel is spent even if the battle is lost, and nothing else is risked.", recovery: "Evacuated resources return automatically (ledger entry) after 20 minutes.", simulationOnly: true,
    effect: () => ({ mods: [], flags: { evacuate: 0.8 } }),
  },
  emergency_repair: {
    id: "emergency_repair", side: "defense", name: "Emergency repair", phases: ["DETECTED", "ENGAGEMENT", "TACTICAL_RESPONSE"],
    requirements: ["An active EMP or sabotage effect on the plot"], cost: { iron: 40, crystal: 5 }, cooldownMs: 30 * MIN, durationMs: 0,
    countermeasures: [], strategicEffect: "Clears active EMP and sabotage effects now (defence level and yield are back at their base values).",
    failure: "Nothing to repair: the cost is not charged.", recovery: "Immediate.", simulationOnly: true,
    effect: () => ({ mods: [], flags: { clearEffects: true } }),
    check: (c) => (c.has("active_effect") ? null : "no EMP or sabotage to repair"),
  },
  decoys: {
    id: "decoys", side: "defense", name: "Decoys", phases: ["DETECTED", "ENGAGEMENT", "TACTICAL_RESPONSE"],
    requirements: ["10 crystal"], cost: { crystal: 10 }, cooldownMs: 30 * MIN, durationMs: 0,
    countermeasures: [], strategicEffect: "Misdirects the attack (×0.95), cancels a precision strike's terrain bonus, makes reconnaissance report false data and aborts sabotage.",
    failure: "Against a plain assault the only gain is the small misdirection.", recovery: "None needed.", simulationOnly: true,
    effect: () => ({ mods: [{ id: "defence:decoys", label: "Misdirected attack ×0.95", side: "attack", op: "mul", value: 0.95 }], flags: { decoy: true } }),
  },
  allied_assistance: {
    id: "allied_assistance", side: "defense", name: "Allied assistance", phases: ["DETECTED", "ENGAGEMENT", "TACTICAL_RESPONSE"],
    requirements: ["A consenting ally within range", "The ALLY pays the troops and iron from their own wallet"], cost: { iron: 2, troops: 1 /* per troop, paid by the ally */ }, cooldownMs: 15 * MIN, durationMs: 0,
    countermeasures: ["blockade"], strategicEffect: "Adds 10 defence power per allied troop; also lifts a blockade and a siege penalty on the plot.",
    failure: "If the defence loses, half the allied troops are lost (the ally's loss, not the owner's).", recovery: "Survivors return to the ally.", simulationOnly: true,
    effect: (c) => ({ mods: [D(`allied_assistance`, `Ally ${c.params.allyId} sends ${c.params.troops ?? 0} troops ×10`, "add", (c.params.troops ?? 0) * 10)], flags: { troopLossOnDefeat: 0.5 } }),
    check: (c) => (c.isAlly ? ((c.params.troops ?? 0) >= 1 ? null : "ally must send at least 1 troop") : "only a consenting ally can assist"),
  },
};

export const OFFENSE_IDS = (Object.keys(ACTIONS) as ActionId[]).filter((k) => ACTIONS[k].side === "offense") as OffenseId[];
export const DEFENSE_IDS = (Object.keys(ACTIONS) as ActionId[]).filter((k) => ACTIONS[k].side === "defense") as DefenseId[];

/** Total cost of an action for given params (per-troop costs scale). */
export function costOf(id: ActionId, params: Params): Required<Cost> {
  const base = ACTIONS[id].cost, t = params.troops ?? 0;
  const perTroop = id === "reinforcement" || id === "allied_assistance" || id === "counterattack";
  return { iron: (base.iron ?? 0) * (id === "reinforcement" || id === "allied_assistance" ? t : 1), fuel: base.fuel ?? 0, crystal: base.crystal ?? 0, troops: perTroop ? (base.troops ?? 0) * t : base.troops ?? 0 };
}

export interface Interpretation { mods: TacticalMod[]; flags: Flags & { shieldBypassed?: boolean; terrainRestored?: boolean; reconFalse?: boolean; sabotageAborted?: boolean; blockadeLifted?: boolean; siegePenaltyCancelled?: boolean }; notes: string[]; ignored: ActionId[] }

/**
 * Turn a battle's recorded decisions into modifiers + flags, enforcing the countermeasure rules. Deterministic; decision order does not matter.
 *  - one decision per action per side (the machine already refuses duplicates; a second would throw here too, via duplicate mod ids)
 *  - shield_activation is void against a precision strike
 *  - decoys cancel precision's terrain bonus, falsify recon, abort sabotage
 *  - allied_assistance lifts blockade; fortification cancels siege's defence penalty
 */
export function interpret(decisions: readonly Decision[], biomeMod: number, detected: boolean): Interpretation {
  const by = (id: ActionId) => decisions.find((d) => d.actionId === id);
  const fx = decisions.map((d) => ({ d, f: ACTIONS[d.actionId].effect({ params: d.params, biomeMod }) }));
  const ignored: ActionId[] = []; const notes: string[] = [];
  let mods = fx.flatMap((x) => x.f.mods.map((m) => ({ ...m, id: x.d.actionId === "allied_assistance" ? `${m.id}:${x.d.params.allyId}` : m.id })));
  const flags: Interpretation["flags"] = Object.assign({}, ...fx.map((x) => x.f.flags));
  const drop = (pred: (m: TacticalMod) => boolean, why: string, id?: ActionId) => { const before = mods.length; mods = mods.filter((m) => !pred(m)); if (mods.length < before) { notes.push(why); if (id) ignored.push(id); } };

  if (by("precision_strike") && by("shield_activation")) { drop((m) => m.id === "defence:shield_activation", "Shield bypassed by the precision strike", "shield_activation"); flags.shieldBypassed = true; }
  if (by("precision_strike") && by("decoys")) { drop((m) => m.id === "defence:precision_strike", "Decoys cancelled the precision strike's terrain bonus"); flags.terrainRestored = true; }
  if (by("recon") && by("decoys")) { flags.reconFalse = true; notes.push("Decoys: the reconnaissance report is false"); }
  if (by("sabotage") && (by("decoys") || detected)) { flags.sabotage = false; flags.sabotageAborted = true; notes.push(detected ? "Sabotage aborted: the strike was detected" : "Sabotage aborted by decoys"); }
  if (by("blockade") && by("allied_assistance")) { flags.blockade = false; flags.blockadeLifted = true; notes.push("Blockade lifted by allied assistance"); }
  if (by("siege") && (by("fortification") || by("allied_assistance"))) { flags.siege = false; flags.siegePenaltyCancelled = true; notes.push("Siege defence penalty cancelled"); }
  if (by("resource_raid") && flags.evacuate) notes.push(`Evacuation: ${Math.round(flags.evacuate * 100)} % of the stored resources are out of reach`);
  return { mods, flags, notes, ignored };
}

/** Markdown table of the catalog (used by the integration contract). */
export function catalogMarkdown(): string {
  const row = (a: ActionDef) => `| **${a.name}** (\`${a.id}\`) | ${a.requirements.join("; ")} | ${Object.entries(a.cost).map(([k, v]) => `${v} ${k}`).join(", ") || "—"} | ${a.cooldownMs / MIN} min | ${a.durationMs ? a.durationMs / MIN + " min" : "instant"} | ${a.countermeasures.join(", ") || "—"} | ${a.strategicEffect} | ${a.failure} | ${a.recovery} |`;
  const head = "| Action | Requirements | Cost | Cooldown | Duration | Countered by / counters | Strategic effect | Failure | Recovery |\n|---|---|---|---|---|---|---|---|---|";
  return `### Offense\n${head}\n${OFFENSE_IDS.map((i) => row(ACTIONS[i])).join("\n")}\n\n### Defense\n${head}\n${DEFENSE_IDS.map((i) => row(ACTIONS[i])).join("\n")}`;
}
export type { TimedEffectLite };
