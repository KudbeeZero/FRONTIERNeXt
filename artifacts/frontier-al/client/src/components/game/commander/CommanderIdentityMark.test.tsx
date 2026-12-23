import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import type { CommanderAvatar } from "@shared/schema";
import { CommanderIdentityMark } from "./CommanderIdentityMark";

const commander: CommanderAvatar = {
  id: "commander-1",
  tier: "sentinel",
  name: "Aegis-4",
  attackBonus: 10,
  defenseBonus: 10,
  specialAbility: "Fortify",
  mintedAt: 1,
  totalKills: 0,
};

function render(value: unknown) {
  const client = new QueryClient();
  client.setQueryData(["commander-genesis", commander.id], value);
  return renderToStaticMarkup(createElement(
    QueryClientProvider,
    { client },
    createElement(CommanderIdentityMark, { commander, equipped: true }),
  ));
}

describe("equipped Commander identity mark", () => {
  it("uses the persisted doctrine and Genesis portrait for the equipped identity", () => {
    const html = render({ status: "seeded", profile: { archetype: "architect" } });
    expect(html).toContain("Aegis-4");
    expect(html).toContain("Architect");
    expect(html).toContain("Worldshaper");
    expect(html).toContain("commander-architect-768.webp");
    expect(html).toContain("Equipped Commander");
  });

  it("keeps existing commanders visible as legacy identities until Genesis is seeded", () => {
    const html = render({ status: "unseeded", profile: null });
    expect(html).toContain("Aegis-4");
    expect(html).toContain("Legacy Commander");
    expect(html).toContain("sentinel");
    expect(html).not.toContain("Worldshaper");
  });
});
