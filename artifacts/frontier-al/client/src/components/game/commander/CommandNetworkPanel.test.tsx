import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import type { CommanderAvatar } from "@shared/schema";
import type { PersonalCommander } from "@shared/personalCommander";
import { CommandNetworkPanel, type CommandNetworkPanelProps } from "./CommandNetworkPanel";

const officer: CommanderAvatar = {
  id: "officer-1", tier: "phantom", name: "Nyx-7", attackBonus: 18, defenseBonus: 6,
  specialAbility: "Cloak", mintedAt: 1, totalKills: 2,
};
const personal: PersonalCommander = { id: "pc-1", name: "Vesper", createdAt: 1, renamedAt: null, archetype: "architect" };

function render(props: Partial<CommandNetworkPanelProps>) {
  return renderToStaticMarkup(createElement(
    QueryClientProvider,
    { client: new QueryClient() },
    createElement(CommandNetworkPanel, { playerId: "player-1", personalCommander: personal, officers: [], territoryCount: 1, activeBattles: 0, ...props }),
  ));
}

describe("Command network", () => {
  it("puts the personal Commander first, then the Officers", () => {
    const html = render({ officers: [officer] });
    expect(html.indexOf("personal-commander-card")).toBeLessThan(html.indexOf("officers-list"));
    expect(html).toContain("Vesper");
    expect(html).toContain("Architect doctrine");
    expect(html).toContain("Nyx-7");
    expect(html).toContain("Phantom Officer");
    // Assignments are not built yet: say so instead of inventing one.
    expect(html).toContain("Unassigned");
  });

  it("asks a player without a Commander to name one, never to mint one", () => {
    const html = render({ personalCommander: null });
    expect(html).toContain("Name your Commander");
    expect(html).not.toMatch(/mint/i);
  });

  it("explains Officers as optional when the player has none", () => {
    const html = render({ officers: [] });
    expect(html).toContain("No Officers yet");
    expect(html).toContain("without one");
  });

  it("states the personal Commander cannot be sold, transferred or lost", () => {
    expect(render({})).toContain("cannot be bought, sold, transferred or lost");
  });
});
