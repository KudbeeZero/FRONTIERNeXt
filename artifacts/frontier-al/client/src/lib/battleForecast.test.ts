import { describe, it, expect } from "vitest";
import { buildForecastRequest, forecastSummary, forecastFactors, type BattleForecast } from "./battleForecast";

const base: BattleForecast = {
  wins: 10, rolls: 21, winChance: 10 / 21, minWinningRoll: 1,
  attackerPower: 108, defenderPower: 108,
  breakdown: {
    troops: 3, iron: 60, fuel: 45, crystal: 0, commanderBonus: 12,
    moraleActive: false, moralePenalty: 0, radarActive: false,
    biome: "plains", biomeMod: 1, defenseLevel: 4, improvementBonus: 0,
  },
  blockers: [],
  rule: "",
};

describe("buildForecastRequest", () => {
  it("sends the same totals the launch sends (base cost + extras)", () => {
    expect(buildForecastRequest({
      attackerId: "p1", targetParcelId: "t1", troops: 3,
      cost: { iron: 60, fuel: 45, crystal: 2 }, commanderId: "c1", sourceParcelId: "s1",
    })).toEqual({
      attackerId: "p1", targetParcelId: "t1", troopsCommitted: 3,
      resourcesBurned: { iron: 60, fuel: 45 }, crystalBurned: 2,
      commanderId: "c1", sourceParcelId: "s1",
    });
  });

  it("omits optional ids when not chosen", () => {
    const body = buildForecastRequest({
      attackerId: "p1", targetParcelId: "t1", troops: 1, cost: { iron: 20, fuel: 15, crystal: 0 },
    });
    expect(body).not.toHaveProperty("commanderId");
    expect(body).not.toHaveProperty("sourceParcelId");
  });
});

describe("forecastSummary", () => {
  it("states the exact roll count, not a rounded ratio", () => {
    expect(forecastSummary(base)).toBe("48% · wins on 10 of 21 rolls");
    expect(forecastSummary({ ...base, wins: 21, winChance: 1 })).toBe("100% · wins on every roll");
    expect(forecastSummary({ ...base, wins: 0, winChance: 0 })).toBe("0% · no roll wins");
  });

  it("says the plan cannot launch when the server lists blockers", () => {
    expect(forecastSummary({ ...base, blockers: ["attack_cooldown"] })).toBe("48% · wins on 10 of 21 rolls · blocked: attack cooldown");
  });
});

describe("forecastFactors", () => {
  it("lists only the modifiers that are active", () => {
    expect(forecastFactors(base)).toEqual(["Commander +12"]);
    const all = forecastFactors({
      ...base,
      breakdown: { ...base.breakdown, moraleActive: true, moralePenalty: 0.15, radarActive: true, biomeMod: 1.4, biome: "mountain", improvementBonus: 10 },
    });
    expect(all).toEqual(["Commander +12", "Morale −15%", "Enemy radar −10%", "Mountain terrain ×1.4", "Defences +10"]);
  });
});

describe("sub-parcel strike forecast", () => {
  it("sends the same fields the strike sends, totals included", async () => {
    const { buildSubParcelForecastRequest } = await import("./battleForecast");
    expect(buildSubParcelForecastRequest({ attackerId: "p1", troops: 2, cost: { iron: 70, fuel: 40, crystal: 3 }, commanderId: "c1" }))
      .toEqual({ attackerId: "p1", troops: 2, iron: 70, fuel: 40, crystal: 3, commanderId: "c1" });
  });
  it("labels the strike blockers", async () => {
    const { forecastSummary } = await import("./battleForecast");
    const f = { wins: 0, rolls: 21, winChance: 0, minWinningRoll: null, attackerPower: 0, defenderPower: 0,
      breakdown: {} as any, blockers: ["invalid_commitment", "own_sub_parcel"], rule: "" };
    expect(forecastSummary(f)).toBe("0% · no roll wins · blocked: troops not paid for, your own sub-parcel");
  });
});

describe("serverErrorText", () => {
  it("shows the server's sentence, not the status line and JSON", async () => {
    const { serverErrorText } = await import("./battleForecast");
    expect(serverErrorText(new Error('400: {"error":"Each troop needs 20 fuel","code":"fuel_below_troop_cost"}'))).toBe("Each troop needs 20 fuel");
    expect(serverErrorText(new Error("500: Internal Server Error"))).toBe("Internal Server Error");
    expect(serverErrorText(new Error("network down"))).toBe("network down");
  });
});
