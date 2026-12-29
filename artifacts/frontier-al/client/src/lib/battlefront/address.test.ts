import { describe, expect, it } from "vitest";
import { battleAddress, battleFromSearch } from "./address";

describe("the open battle in the address", () => {
  it("is read back from what was written", () => {
    expect(battleFromSearch(battleAddress("ab-12").slice("/battle-planner".length))).toBe("ab-12");
  });
  it("is absent when no battle is open", () => {
    expect(battleAddress(null)).toBe("/battle-planner");
    expect(battleFromSearch("")).toBeNull();
    expect(battleFromSearch("?battle=")).toBeNull();
  });
});
