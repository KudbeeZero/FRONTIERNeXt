import { describe, it, expect } from "vitest";
import { collectSummary, mergeCollections } from "./collectSummary";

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

describe("mergeCollections", () => {
  it("adds resources, minerals and loot boxes across bases", () => {
    const m = mergeCollections([
      { moved: { iron: 10.4, fuel: 2 }, rewards: { minerals: { xenorite: 1 }, lootBoxes: 1 } },
      { moved: { iron: 5, crystal: 3 }, rewards: { minerals: { xenorite: 2, void_shard: 1 } } },
      { moved: { iron: 0 } },
    ]);
    expect(m.moved).toEqual({ iron: 15, fuel: 2, crystal: 3 });
    expect(m.rewards).toEqual({ minerals: { xenorite: 3, void_shard: 1 }, lootBoxes: 1 });
    expect(collectSummary(m.moved, m.rewards).description).toContain("Rare find: 3 Xenorite, 1 Void Shard, 1 loot box");
  });
  it("is empty for no collections", () => {
    expect(mergeCollections([])).toEqual({ moved: {}, rewards: { minerals: {}, lootBoxes: 0 } });
  });
});

describe("collectSummary title", () => {
  it("says Collected when only a rare drop arrived", () => {
    expect(collectSummary({ iron: 0 }, { minerals: {}, lootBoxes: 1 }).title).toBe("Collected");
  });
});
