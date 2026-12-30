import { describe, expect, it } from "vitest";
import { historyStep } from "@/hooks/usePlaceHistory";
import { RAIL_GROUPS, RAIL_TABS } from "@/lib/railTabs";
import { THEME_ACCENT, placeOf, sectionsOf } from "./destinations";

describe("places", () => {
  it("every section of the game is reachable from exactly one place", () => {
    const tabs = RAIL_GROUPS.flatMap((g) => [...new Set(sectionsOf(g.id).map((s) => s.tab))]);
    expect([...tabs].sort()).toEqual(RAIL_TABS.map((t) => t.id).sort());
  });
  it("the Headquarters has its five rooms in order", () => {
    expect(sectionsOf("commander").map((s) => s.label)).toEqual(["Overview", "Officers", "Academy", "Armory", "Doctrine"]);
  });
  it("opens the room asked for, and keeps the same place around it", () => {
    expect(placeOf("commander").current.id).toBe("overview");
    expect(placeOf("commander", "doctrine").current.id).toBe("doctrine");
    expect(placeOf("armory", "doctrine")).toMatchObject({ id: "commander", theme: "armory", current: { id: "armory" } });
    expect(placeOf("university").id).toBe("commander");
    expect(placeOf("battles")).toMatchObject({ id: "battle", title: "War Room", theme: "war" });
  });
  it("keeps planning and running battles beside the War Room, in one place", () => {
    expect(sectionsOf("battle").map((s) => s.label)).toEqual(["War Room", "War Table", "Battlefront"]);
    expect(placeOf("battles", "doctrine", "table")).toMatchObject({ id: "battle", title: "War Table", current: { id: "war-table" } });
    expect(placeOf("battles", "overview", "front").title).toBe("Battlefront");
  });
  it("gives every place a colour, and every section a help line and its own test id", () => {
    const all = RAIL_GROUPS.flatMap((g) => sectionsOf(g.id));
    expect(new Set(all.map((s) => s.testId)).size).toBe(all.length);
    for (const g of RAIL_GROUPS) expect(THEME_ACCENT[placeOf(g.tabs[0]).theme]).toMatch(/^#/);
    for (const s of all) expect(s.help.length).toBeGreaterThan(10);
  });
});

describe("the browser's Back button", () => {
  it("adds one entry for a place, however many rooms are visited", () => {
    expect(historyStep("commander", null)).toBe("push");
    expect(historyStep("armory", "commander")).toBe("replace");
  });
  it("steps back when the place is closed another way", () => expect(historyStep(null, "armory")).toBe("back"));
  it("does nothing when Back already did it, or after a reload", () => {
    expect(historyStep(null, null)).toBe("none");
    expect(historyStep("trade", "trade")).toBe("none");
  });
});
