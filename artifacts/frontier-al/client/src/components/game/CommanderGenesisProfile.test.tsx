import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { act, create } from "react-test-renderer";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";
import { baseDna, dnaSha256 } from "@shared/commanderGenesis";
import type { CommanderAvatar } from "@shared/schema";
import { CommanderGenesisProfile } from "./CommanderGenesisProfile";

const commander: CommanderAvatar = {
  id: "8b06066e-29a4-4d31-b8bd-27c4f4cb9661",
  tier: "sentinel",
  name: "Sentinel #1",
  attackBonus: 10,
  defenseBonus: 10,
  specialAbility: "Fortify",
  mintedAt: 1_735_000_000_000,
  totalKills: 0,
};

function renderProfile(value: { status: "unseeded"; profile: null } | { status: "seeded"; profile: ReturnType<typeof makeProfile> }) {
  const client = new QueryClient();
  client.setQueryData(["commander-genesis", commander.id], value);
  return renderToStaticMarkup(createElement(
    QueryClientProvider,
    { client },
    createElement(CommanderGenesisProfile, { commander }),
  ));
}

function makeProfile() {
  const dna = baseDna("architect");
  return { generatorVersion: 1 as const, archetype: "architect" as const, dna, dnaHash: dnaSha256(dna) };
}

function textOf(value: unknown): string {
  if (typeof value === "string" || typeof value === "number") return String(value);
  if (Array.isArray(value)) return value.map(textOf).join(" ");
  if (value && typeof value === "object" && "props" in value) return textOf((value as { props: { children?: unknown } }).props.children);
  return "";
}

afterEach(() => vi.unstubAllGlobals());

describe("Commander Genesis profile in the existing Commander surface", () => {
  it("shows an explicit legacy state and all five doctrines without fictional profile data", () => {
    const html = renderProfile({ status: "unseeded", profile: null });
    expect(html).toContain("DNA not seeded");
    expect(html).toContain("Choose a doctrine");
    for (const name of ["Sentinel", "Phantom", "Reaper", "Architect", "Diplomat"]) expect(html).toContain(name);
    expect(html).not.toContain("Anika Rao");
    expect(html).not.toContain("29,700 XP");
    expect(html).toContain("Not recorded");
  });

  it("renders the persisted Commander identity, DNA budget and real traits without a seed", () => {
    const html = renderProfile({ status: "seeded", profile: makeProfile() });
    expect(html).toContain(commander.name);
    expect(html).toContain("Worldshaper");
    expect(html).toContain("500 / 500");
    expect(html).toContain("Engineering");
    expect(html).toContain("DNA modifiers are inactive");
    expect(html).not.toMatch(/privateSeed|"seed"/i);
    expect(html).not.toContain("Level 16");
  });

  it("requires a final one-time confirmation and sends only the selected doctrine to the owner route", async () => {
    const profile = makeProfile();
    const requests: Array<{ url: string; init?: RequestInit }> = [];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      requests.push({ url: String(input), init });
      return new Response(JSON.stringify({ status: "seeded", created: true, profile }), { status: 201, headers: { "Content-Type": "application/json" } });
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    client.setQueryData(["commander-genesis", commander.id], { status: "unseeded", profile: null });
    let root: ReturnType<typeof create>;
    await act(async () => {
      root = create(createElement(QueryClientProvider, { client }, createElement(CommanderGenesisProfile, { commander })));
    });

    const architectCard = root!.root.findAllByProps({ "aria-pressed": false }).find(button => textOf(button.props.children).includes("Architect"));
    expect(architectCard).toBeDefined();
    await act(async () => architectCard!.props.onClick());
    const review = root!.root.findByProps({ "data-testid": "genesis-review" });
    expect(review).toBeDefined();
    await act(async () => review!.props.onClick());

    const confirm = root!.root.findByProps({ "data-testid": "genesis-confirm" });
    expect(confirm).toBeDefined();
    await act(async () => confirm!.props.onClick());

    expect(requests).toHaveLength(1);
    expect(requests[0].url).toContain(`/api/commanders/${commander.id}/genesis`);
    expect(requests[0].init?.method).toBe("POST");
    expect(requests[0].init?.body).toBe(JSON.stringify({ archetype: "architect" }));
    expect(String(requests[0].init?.body)).not.toMatch(/seed/i);
    expect(JSON.stringify(root!.toJSON())).toContain("DNA modifiers are inactive");
    await act(async () => root!.unmount());
    client.clear();
  });
});
