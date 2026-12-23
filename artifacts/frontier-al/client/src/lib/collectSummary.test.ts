import { describe, it, expect } from "vitest";
import { collectSummary } from "./collectSummary";

describe("collectSummary", () => {
  it("lists resources and nothing else when there are no rare drops", () => {
    expect(collectSummary({ iron: 80, fuel: 0, crystal: 8 })).toEqual({ title: "Collected", description: "80 iron, 8 crystal" });
  });
  it("adds rare minerals and loot boxes with readable names", () => {
    const s = collectSummary({ iron: 10 }, { minerals: { void_shard: 2, xenorite: 1 }, lootBoxes: 1 });
    expect(s.description).toBe("10 iron · Rare find: 2 Void Shard, 1 Xenorite, 1 loot box");
  });
  it("says there is nothing to collect when nothing moved", () => {
    expect(collectSummary({ iron: 0 })).toEqual({ title: "Nothing to collect yet", description: undefined });
  });
});
