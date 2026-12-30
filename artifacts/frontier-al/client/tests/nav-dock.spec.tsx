/**
 * The game menu: the same five choices on a phone (along the bottom) and on a wider screen (down the right edge).
 */
import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { NavDock } from "@/components/game/destination/NavDock";
import { RAIL_GROUPS } from "@/lib/railTabs";
import { RAIL_TABS } from "@/lib/railTabs";
import { sectionsOf } from "@/lib/destinations";

const render = (props: Partial<Parameters<typeof NavDock>[0]> = {}) =>
  renderToStaticMarkup(<NavDock openId={null} onPick={() => {}} {...props} />);

describe("the game menu", () => {
  it("offers My Land, War Room, Commander, Market and World", () => {
    const html = render();
    expect(html).toContain('data-testid="bottom-nav"');
    for (const g of RAIL_GROUPS) expect(html).toContain(`data-testid="rail-group-${g.id}"`);
    expect(RAIL_GROUPS.map((g) => g.id)).toEqual(["land", "battle", "commander", "market", "world"]);
  });

  it("leads to every screen of the game, so none is out of reach on any device", () => {
    const reachable = new Set(RAIL_GROUPS.flatMap((g) => sectionsOf(g.id).map((s) => s.tab)));
    expect([...reachable].sort()).toEqual(RAIL_TABS.map((t) => t.id).sort());
  });

  it("marks the open place, and only it", () => {
    const html = render({ openId: "market" });
    expect(html.match(/aria-current="true"/g)).toHaveLength(1);
  });

  it("marks a place that needs attention, with the reason", () => {
    const html = render({ alerts: { battle: "You are under attack." } });
    expect(html).toContain('data-testid="rail-alert-battle"');
    expect(html).toContain("You are under attack.");
  });
});
