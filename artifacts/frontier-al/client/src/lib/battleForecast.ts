/**
 * Client side of the exact battle forecast (POST /api/battle/forecast).
 *
 * The server builds the same launch profile deployAttack() uses and counts the
 * winning randFactor rolls, so the figure shown here is the live rule, not an
 * estimate. This module only shapes the request and formats the answer.
 */

export interface BattleForecast {
  wins: number;
  rolls: number;
  winChance: number;
  minWinningRoll: number | null;
  attackerPower: number;
  defenderPower: number;
  breakdown: {
    troops: number;
    iron: number;
    fuel: number;
    crystal: number;
    commanderBonus: number;
    moraleActive: boolean;
    moralePenalty: number;
    radarActive: boolean;
    biome: string;
    biomeMod: number;
    defenseLevel: number;
    improvementBonus: number;
  };
  blockers: string[];
  rule: string;
}

export interface ForecastRequestInput {
  attackerId: string;
  targetParcelId: string;
  troops: number;
  /** Totals as sent at launch: base cost + extras. */
  cost: { iron: number; fuel: number; crystal: number };
  commanderId?: string;
  sourceParcelId?: string;
}

export function buildForecastRequest(input: ForecastRequestInput) {
  return {
    attackerId: input.attackerId,
    targetParcelId: input.targetParcelId,
    troopsCommitted: input.troops,
    resourcesBurned: { iron: input.cost.iron, fuel: input.cost.fuel },
    crystalBurned: input.cost.crystal,
    ...(input.commanderId ? { commanderId: input.commanderId } : {}),
    ...(input.sourceParcelId ? { sourceParcelId: input.sourceParcelId } : {}),
  };
}

const BLOCKER_LABEL: Record<string, string> = {
  own_territory: "your own territory",
  target_engaged: "target already engaged",
  attack_cooldown: "attack cooldown",
  no_commander: "name your Commander first",
  commander_not_found: "commander not found",
  commander_locked: "commander deployed", commander_posted: "this officer is on a post or in training; relieve them in Headquarters first",
  insufficient_resources: "not enough iron/fuel",
  insufficient_crystal: "not enough crystal",
  invalid_plan: "invalid plan",
  invalid_commitment: "troops not paid for",
  attack_limit: "attack limit reached",
  unowned: "unowned — buy it instead",
  own_sub_parcel: "your own sub-parcel",
};

export interface SubParcelForecastRequestInput {
  attackerId: string;
  troops: number;
  cost: { iron: number; fuel: number; crystal: number };
  commanderId?: string;
}

/** Body for POST /api/sub-parcels/:id/forecast — same fields the strike sends. */
export function buildSubParcelForecastRequest(input: SubParcelForecastRequestInput) {
  return {
    attackerId: input.attackerId,
    troops: input.troops,
    iron: input.cost.iron,
    fuel: input.cost.fuel,
    crystal: input.cost.crystal,
    ...(input.commanderId ? { commanderId: input.commanderId } : {}),
  };
}

export function forecastSummary(f: BattleForecast): string {
  const pct = `${Math.round(f.winChance * 100)}%`;
  const odds =
    f.wins === 0 ? "no roll wins"
    : f.wins === f.rolls ? "wins on every roll"
    : `wins on ${f.wins} of ${f.rolls} rolls`;
  const blocked = f.blockers.length
    ? ` · blocked: ${f.blockers.map((b) => BLOCKER_LABEL[b] ?? b).join(", ")}`
    : "";
  return `${pct} · ${odds}${blocked}`;
}

/** Human labels for the modifiers that actually changed the powers. */
export function forecastFactors(f: BattleForecast): string[] {
  const b = f.breakdown;
  const out: string[] = [];
  if (b.commanderBonus) out.push(`Commander +${b.commanderBonus}`);
  if (b.moraleActive) out.push(`Morale −${Math.round(b.moralePenalty * 100)}%`);
  if (b.radarActive) out.push("Enemy radar −10%");
  if (b.biomeMod !== 1) out.push(`${b.biome.charAt(0).toUpperCase()}${b.biome.slice(1)} terrain ×${b.biomeMod}`);
  if (b.improvementBonus) out.push(`Defences +${b.improvementBonus}`);
  return out;
}

/**
 * apiRequest throws "400: {\"error\":\"…\"}". Show players the server's
 * sentence, not the status line and JSON.
 */
export function serverErrorText(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  const m = /^\d{3}: ([\s\S]*)$/.exec(msg);
  if (!m) return msg;
  try {
    const body = JSON.parse(m[1]);
    if (body && typeof body.error === "string") return body.error;
  } catch { /* not JSON */ }
  return m[1];
}
