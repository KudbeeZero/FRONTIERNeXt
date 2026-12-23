import { describe, it, expect } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ProductionOverview, formatMinutes } from "./ProductionOverview";
import type { TerritoryView } from "@shared/territory";

const zero = { iron: 0, fuel: 0, crystal: 0, food: 0, research: 0 };
const base = (id: string, plotId: number, o: { stock?: Partial<typeof zero>; buildings?: object; reward?: number; eff?: number } = {}) => ({
  parcelId: id, plotId, lat: 0, lng: 0, terrain: {} as never, influence: 100, defenseLevel: 1, underAttack: false,
  base: { buildings: o.buildings ?? { headquarters: 1, mine: 1, power_plant: 1 }, construction: null, stock: { ...zero, ...o.stock }, accruedAt: 0, rewardProgress: o.reward ?? 0 },
  rates: { ...zero, iron: 30, crystal: 3, fuel: 4 }, capacity: 300,
  power: { supply: 35, demand: 8, efficiency: o.eff ?? 1 }, advice: { code: "wait", title: "", detail: "" },
}) as unknown as TerritoryView;

const render = (territories: TerritoryView[]) =>
  renderToStaticMarkup(createElement(QueryClientProvider, { client: new QueryClient() }, createElement(ProductionOverview, { playerId: "p", territories, activeParcelId: "a" })));

describe("ProductionOverview", () => {
  it("shows empire per-hour totals, waiting stock, each base's status and rare progress", () => {
    const html = render([base("a", 8, { stock: { iron: 120 }, reward: 1.5 }), base("b", 9, { stock: { iron: 300, crystal: 300, fuel: 300 }, eff: 0.5 })]);
    expect(html).toContain('data-testid="production-overview"');
    expect(html).toContain("3,600"); // 30/min x 60 x 2 bases of iron per hour
    expect(html).toContain("420 waiting");
    expect(html).toContain("Producing");
    expect(html).toContain("Storage full");
    expect(html).toContain("a store is full");
    expect(html).toContain("Rare drops 1.5/6 rolls banked");
    expect(html).toContain("Collect all (2 bases)");
  });

  it("explains a base with no Mine and disables Collect all when nothing waits", () => {
    const html = render([base("a", 3, { buildings: { headquarters: 1 } })]);
    expect(html).toContain("No Mine");
    expect(html).toContain("Build a Mine");
    expect(html).toContain("Nothing to collect yet");
    expect(html).toMatch(/data-testid="button-collect-all-bases"[^>]*disabled|disabled[^>]*data-testid="button-collect-all-bases"/);
    expect(html).not.toContain("Rare drops");
  });

  it("renders nothing without bases", () => {
    expect(render([])).toBe("");
  });

  it("formats time to full", () => {
    expect(formatMinutes(null)).toBe("—");
    expect(formatMinutes(0)).toBe("now");
    expect(formatMinutes(0.4)).toBe("<1m");
    expect(formatMinutes(42)).toBe("42m");
    expect(formatMinutes(135)).toBe("2h 15m");
    expect(formatMinutes(59.6)).toBe("1h 0m");
    expect(formatMinutes(119.6)).toBe("2h 0m");
  });
});

describe("ProductionOverview partial and capped states", () => {
  it("flags a base whose iron store is full while crystal still fills, and a full rare bank", () => {
    const html = render([base("a", 4, { stock: { iron: 300 }, reward: 6 })]);
    expect(html).toContain("Partly full");
    expect(html).toContain("Iron storage is full");
    expect(html).toContain("bank full: collect to roll them");
    expect(html).not.toContain("full in full");
  });
});
