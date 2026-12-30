import { describe, expect, it } from "vitest";
import { RAIL_GROUPS, RAIL_TABS, groupOfTab } from "./railTabs";
import { isRailTab, type NavTab } from "./panelNav";

describe("desktop menu groups", () => {
  it("shows five top-level choices to a new player", () => {
    expect(RAIL_GROUPS.map((g) => g.label)).toEqual(["My Land", "War Room", "Commander", "Market", "World"]);
  });

  it("keeps every panel reachable from exactly one group", () => {
    const grouped = RAIL_GROUPS.flatMap((g) => g.tabs).sort();
    expect(grouped).toEqual(RAIL_TABS.map((t) => t.id).sort());
    for (const id of grouped) expect(isRailTab(id as NavTab)).toBe(true);
  });

  it("finds the group a panel belongs to", () => {
    expect(groupOfTab("armory").label).toBe("Commander");
    expect(groupOfTab("economics").label).toBe("Market");
    expect(groupOfTab("inventory").label).toBe("My Land");
  });

  it("describes every group and panel in a short plain sentence", () => {
    for (const item of [...RAIL_GROUPS, ...RAIL_TABS]) {
      expect(item.help.length).toBeGreaterThan(10);
      expect(item.help.length).toBeLessThanOrEqual(60);
    }
  });
});
