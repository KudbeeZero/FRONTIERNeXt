import { factionColor } from "@/lib/battle/factionColor";

const ROSE = "#fb7185", AMBER = "#fbbf24";

/** Faction colours for attacker and defender, taken by faction name; the defender moves off the attacker's when they match. */
export function sideColors(attackerFaction: string | null | undefined, defenderFaction: string | null | undefined) {
  const attacker = factionColor(attackerFaction), defender = factionColor(defenderFaction);
  return { attacker, defender: attacker !== defender ? defender : attacker === ROSE ? AMBER : ROSE };
}
