/**
 * Protection for human players against AI attacks: ONE source of truth (AI-02 step 1, decision 10, 2026-12-25).
 *
 * Off unless AI_HUMAN_PROTECTION=true. When on, the AI engine's decision on a human-owned target is the constitution's:
 * `authorizeAttack` in shared/aiGovernance.ts, restricted to its human-protection rules (below). This module holds no
 * thresholds and no rules of its own; it only selects that subset. The input is built by the same builder the AI
 * governance shadow uses (`buildAttackInput`), with human protection on and the Officer rule off.
 *
 * Enforced here, and nothing else:
 *
 * | Rule              | Refuses an AI attack on a human when…                                               |
 * |-------------------|--------------------------------------------------------------------------------------|
 * | AFFILIATED_TARGET | the human has joined the attacking faction (membership read at the time)             |
 * | LAST_PLOT         | the human holds one plot that is not already under attack                            |
 * | HUMAN_COOLDOWN    | any AI faction attacked the human within 30 min (a pending AI battle counts as now)   |
 * | LOSS_RECOVERY     | the human lost a defence (to anyone) within 60 min                                   |
 * | NEW_PLAYER_SHIELD | the human's first recorded activity is under 48 h old                                |
 * | OFFLINE_TARGET    | the human has no game activity in the last 10 min                                    |
 * | PILE_ON           | another AI faction attacked the human within 60 min, or its battle is pending        |
 *
 * Not enforced here (other units): ATTACKER_COOLDOWN, the in-flight caps, CANNOT_AFFORD, OFFICER_UNAVAILABLE,
 * DUPLICATE_ACTION (AI-01, AI-03). The engine has no subplot path, so SUBPLOT_TARGET never arises.
 *
 * Retired with the old engine-only rules: the retaliation exception and the AI_HUMAN_COOLDOWN_MIN,
 * AI_HUMAN_LOSS_RECOVERY_MIN, AI_HUMAN_NEWCOMER_HOURS and AI_HUMAN_RETALIATION_HOURS settings (see the session note).
 */
import { authorizeAttack, type AttackInput, type AttackRule } from "@shared/aiGovernance";

export function humanProtectionEnabled(env: Record<string, string | undefined> = process.env): boolean {
  return env.AI_HUMAN_PROTECTION === "true";
}

/** The constitution's human-protection rules, in its verdict order. */
export const HUMAN_PROTECTION_RULES: readonly AttackRule[] = [
  "AFFILIATED_TARGET", "LAST_PLOT", "HUMAN_COOLDOWN", "LOSS_RECOVERY", "NEW_PLAYER_SHIELD", "OFFLINE_TARGET", "PILE_ON",
];

export type HumanVerdict = { ok: true } | { ok: false; reason: AttackRule; allFailures: AttackRule[] };

/** The constitution's verdict on a human target, keeping only its human-protection rules. */
export function judgeHumanTarget(input: AttackInput): HumanVerdict {
  const v = authorizeAttack(input);
  if (v.ok) return { ok: true };
  const human = v.allFailures.filter((r) => HUMAN_PROTECTION_RULES.includes(r));
  return human.length ? { ok: false, reason: human[0], allFailures: human } : { ok: true };
}
