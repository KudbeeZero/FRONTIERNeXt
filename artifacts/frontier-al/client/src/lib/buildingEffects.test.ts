import { describe, expect, it } from "vitest";
import { terrainOf } from "@shared/territory";
import { buildingNext, buildingNow } from "./buildingEffects";

const plains = { ...terrainOf("plains", 100), ore: 1, crystal: 1, fuel: 1 };

describe("what a building does", () => {
  it("says nothing for a building that is not there", () => {
    expect(buildingNow({ headquarters: 1 }, "mine", plains)).toEqual([]);
  });
  it("matches the base's own production, power and storage", () => {
    const b = { headquarters: 1, mine: 1 };
    expect(buildingNow(b, "mine", plains)).toEqual(["Makes 8.0 iron, 1.0 crystal a minute", "Uses 8 power"]);
    expect(buildingNow(b, "headquarters", plains)).toEqual(["Supplies 10 power", "Holds 200 more of each resource"]);
  });
  it("shows the lower output of a base that is short of power", () => {
    // 16 wanted, 10 supplied: 62.5%.
    expect(buildingNow({ headquarters: 1, mine: 2 }, "mine", plains)[0]).toBe("Makes 10 iron, 1.3 crystal a minute");
  });
  it("warns before a building would leave the base short of power", () => {
    const b = { headquarters: 1, mine: 1 };
    expect(buildingNext(b, "farm", plains)?.warning).toBe("The base would run short of power. Powered buildings would work at 77%.");
    expect(buildingNext({ ...b, power_plant: 1 }, "farm", plains)?.warning).toBeNull();
    expect(buildingNext(b, "power_plant", plains)).toEqual({ gains: ["+4.0 fuel a minute", "+25 power"], warning: null });
  });
  it("says what the Headquarters unlocks, and stops at the highest level", () => {
    expect(buildingNext({ headquarters: 1 }, "headquarters", plains)?.gains).toContain("other buildings up to level 2");
    expect(buildingNext({ headquarters: 3 }, "headquarters", plains)).toBeNull();
  });
});
