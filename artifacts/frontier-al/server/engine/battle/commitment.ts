/**
 * Attack commitment rule shared by every human attack entry point.
 *
 * Each troop costs ATTACK_BASE_COST (30 iron + 20 fuel), and a player may field
 * at most MAX_TROOPS_PER_ATTACK troops. The client already enforces both; the
 * server did not, so a direct API call could commit many troops for no iron or
 * fuel. Every route that launches or forecasts a human attack checks this.
 */
import { ATTACK_BASE_COST } from "@shared/schema";

export const MAX_TROOPS_PER_ATTACK = 10;

export type CommitmentError =
  | "troops_not_integer"
  | "troops_out_of_range"
  | "iron_below_troop_cost"
  | "fuel_below_troop_cost";

export interface Commitment {
  troops: number;
  iron: number;
  fuel: number;
}

export function validateCommitment(c: Commitment): CommitmentError | null {
  if (!Number.isInteger(c.troops)) return "troops_not_integer";
  if (c.troops < 1 || c.troops > MAX_TROOPS_PER_ATTACK) return "troops_out_of_range";
  if (c.iron < c.troops * ATTACK_BASE_COST.iron) return "iron_below_troop_cost";
  if (c.fuel < c.troops * ATTACK_BASE_COST.fuel) return "fuel_below_troop_cost";
  return null;
}

export function commitmentMessage(e: CommitmentError): string {
  switch (e) {
    case "troops_not_integer": return "Troops must be a whole number";
    case "troops_out_of_range": return `Troops must be between 1 and ${MAX_TROOPS_PER_ATTACK}`;
    case "iron_below_troop_cost": return `Each troop needs ${ATTACK_BASE_COST.iron} iron`;
    case "fuel_below_troop_cost": return `Each troop needs ${ATTACK_BASE_COST.fuel} fuel`;
  }
}
