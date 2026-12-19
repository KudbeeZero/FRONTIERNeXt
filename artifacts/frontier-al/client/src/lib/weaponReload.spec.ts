import { describe, expect, it } from "vitest";
import { getWeapon } from "@shared/weapons";
import { eligibleStrikes } from "./weaponStrike";

const spec = getWeapon("msl_ballistic_1")!;
const here = { id: "a", plotId: 1, lat: 0, lng: 0 };
const strike = (lastFired: Record<string, number>, now: number) =>
  eligibleStrikes([{ spec, owned: true, fireCost: 18 }], [here], { lat: 0, lng: 0.5 }, [], lastFired, now)[0];

describe("eligibleStrikes while a weapon reloads", () => {
  it("blocks the shot and says how long is left", () => {
    const option = strike({ [spec.id]: 1_000 }, 1_000 + spec.cooldownMs - 90_000);
    expect(option.canFire).toBe(false);
    expect(option.reason).toBe("Reloading — ready in 1m 30s");
  });

  it("allows it again once reloaded", () => {
    expect(strike({ [spec.id]: 1_000 }, 1_000 + spec.cooldownMs).canFire).toBe(true);
  });
});
