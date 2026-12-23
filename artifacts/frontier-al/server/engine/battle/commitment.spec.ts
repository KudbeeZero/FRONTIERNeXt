import { describe, expect, it } from "vitest";
import { MAX_TROOPS_PER_ATTACK, validateCommitment } from "./commitment";

describe("validateCommitment", () => {
  it("accepts a fully paid commitment", () => {
    expect(validateCommitment({ troops: 3, iron: 90, fuel: 60 })).toBeNull();
    expect(validateCommitment({ troops: 1, iron: 500, fuel: 500 })).toBeNull();
  });
  it("rejects troops that were not paid for", () => {
    expect(validateCommitment({ troops: 10, iron: 0, fuel: 0 })).toBe("iron_below_troop_cost");
    expect(validateCommitment({ troops: 2, iron: 60, fuel: 20 })).toBe("fuel_below_troop_cost");
  });
  it("rejects out-of-range or fractional troops", () => {
    expect(validateCommitment({ troops: 0, iron: 0, fuel: 0 })).toBe("troops_out_of_range");
    expect(validateCommitment({ troops: MAX_TROOPS_PER_ATTACK + 1, iron: 1e6, fuel: 1e6 })).toBe("troops_out_of_range");
    expect(validateCommitment({ troops: 1.5, iron: 1e6, fuel: 1e6 })).toBe("troops_not_integer");
  });
});
