import { afterEach, describe, expect, it, vi } from "vitest";
import TestRenderer, { act } from "react-test-renderer";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CommandTable, type CommandTableProps } from "./CommandTable";

vi.mock("./TacticalMap", () => ({ TacticalMap: (p: { callout?: { node: React.ReactNode } | null }) => <div data-testid="tactical-map">{p.callout?.node}</div> }));
vi.mock("./BattleView", () => ({ preloadScene: () => {} }));
vi.mock("@/lib/queryClient", () => ({ apiRequest: vi.fn(async () => ({ json: async () => ({ winChance: 0.81, attackerPower: 62, defenderPower: 40 }) })) }));
vi.mock("@/lib/battleForecast", () => ({ buildForecastRequest: () => ({}), forecastFactors: () => [], forecastSummary: () => "server odds", serverErrorText: () => "error" }));
vi.mock("@/lib/personalCommander", () => ({ usePersonalCommander: () => ({ data: null }), attackReadiness: () => ({ kind: "officers" }), requestCommanderNaming: () => {} }));
vi.mock("@/lib/battlefront/useTargetIntel", () => ({ useTargetIntel: () => [] }));
vi.mock("@/lib/battlefront/useBriefing", () => ({
  refreshBriefings: () => {}, useReadiness: () => null,
  useTargetBriefing: (id: string | null) => id && { parcelId: id, stores: { known: false }, terrainDefence: 1, radar: false, defenceLevel: 3, improvements: [], strikes: [{ type: "emp", name: "EMP Blast", cost: 40 }] },
}));
vi.mock("./Briefing", () => ({ ReadinessNotice: () => null, StrikeList: () => <div>strike list</div> }));
vi.mock("@/hooks/useGameState", () => ({ useSpecialAttack: () => ({ mutate: () => {}, isPending: false }) }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: () => {} }) }));

const plot = (id: string, plotId: number, ownerId: string) => ({ id, plotId, ownerId, lat: 0, lng: plotId / 100, biome: "forest", defenseLevel: 3, influence: 10, ironStored: 0, fuelStored: 0, crystalStored: 0, improvements: [] });
const mine = plot("a", 1, "me"), theirs = plot("b", 2, "them");
const player = { id: "me", iron: 500, fuel: 500, crystal: 5, attacksWon: 0, commanders: [{ id: "c1", name: "Ada", attackBonus: 5, defenseBonus: 0, specialAbility: "", tier: "sentinel", lockedUntil: 0 }] };

let keys: ((e: KeyboardEvent) => void)[] = [];
const press = () => { const e = { key: "Escape", defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } }; keys.forEach((k) => k(e as unknown as KeyboardEvent)); return e; };
const render = async (over: Partial<CommandTableProps> = {}) => {
  keys = [];
  vi.stubGlobal("window", { addEventListener: (t: string, f: (e: KeyboardEvent) => void) => { if (t === "keydown") keys.push(f); }, removeEventListener: (_: string, f: unknown) => { keys = keys.filter((k) => k !== f); } });
  vi.stubGlobal("document", { querySelector: () => null });
  const props = { player, allParcels: [mine, theirs], ownedParcels: [mine], selectedParcel: theirs, battles: [], onSelectTarget: () => {}, onClearTarget: vi.fn(), sourceParcelId: "a", onSourceParcelChange: () => {}, troops: 2, onTroopsChange: () => {}, extras: { iron: 0, fuel: 0, crystal: 0 }, onExtrasChange: () => {}, onAttack: () => {}, isAttacking: false, onOpenBattle: () => {}, ...over } as unknown as CommandTableProps;
  let root!: TestRenderer.ReactTestRenderer;
  await act(async () => { root = TestRenderer.create(<QueryClientProvider client={new QueryClient()}><CommandTable {...props} /></QueryClientProvider>); });
  return { root, props };
};
const all = (r: TestRenderer.ReactTestRenderer | TestRenderer.ReactTestInstance, id: string) => ("root" in r ? r.root : r).findAll((n) => typeof n.type === "string" && n.props["data-testid"] === id);
const click = async (r: TestRenderer.ReactTestRenderer, id: string) => { await act(async () => { all(r, id)[0].props.onClick(); }); };

afterEach(() => vi.unstubAllGlobals());

describe("orders given from the map", () => {
  it("has no standing orders column, and no card without an objective", async () => {
    const { root } = await render({ selectedParcel: null });
    expect(root.root.findAll((n) => n.type === "aside" && n.props["aria-label"] === "Orders")).toHaveLength(0);
    expect(all(root, "map-card")).toHaveLength(0);
    expect(all(root, "command-launch")).toHaveLength(0);
  });

  it("puts the odds, the force, the cost and the launch in one card beside the plot", async () => {
    const { root } = await render();
    const card = all(root, "map-card")[0];
    for (const id of ["command-forecast", "command-troops", "command-presets", "command-cost", "command-launch"]) expect(all(card, id), id).toHaveLength(1);
    expect(JSON.stringify(root.toJSON())).toContain("Win or lose");
  });

  it("keeps the commander, extra stores and strikes folded until asked for", async () => {
    const { root } = await render();
    expect(all(root, "command-officers")).toHaveLength(0);
    expect(all(root, "command-strikes")).toHaveLength(0);
    await click(root, "command-finetune");
    expect(all(root, "command-officers")).toHaveLength(1);
    await click(root, "command-arsenal");
    expect(all(root, "command-strikes")).toHaveLength(1);
  });

  it("closes the card on Escape before the page can leave", async () => {
    const { props } = await render();
    expect(press().defaultPrevented).toBe(true);
    expect(props.onClearTarget).toHaveBeenCalledTimes(1);
  });

  it("leaves Escape alone with no card open", async () => {
    const { props } = await render({ selectedParcel: null });
    expect(press().defaultPrevented).toBe(false);
    expect(props.onClearTarget).not.toHaveBeenCalled();
  });
});

describe("the panel beside an open card", () => {
  it("keeps only what the card does not say", async () => {
    const { root } = await render();
    const text = (n: TestRenderer.ReactTestInstance): string => n.children.map((c) => (typeof c === "string" ? c : text(c))).join(" ");
    const intel = text(all(root, "command-intel")[0]);
    for (const kept of ["Fortification levels", "Stored there now", "Terrain defence"]) expect(intel).toContain(kept);
    for (const said of ["Plot #", "Held by", "forest", "Defence level", "Influence", "Distance"]) expect(intel).not.toContain(said);
  });
});

describe("focus when the card closes", () => {
  const shut = async (how: "escape" | "button") => {
    const canvas = { focus: vi.fn() };
    const { root } = await render();
    vi.stubGlobal("document", { querySelector: (q: string) => (q.includes("canvas") ? canvas : null) });
    await act(async () => { if (how === "escape") press(); else root.root.findAll((n) => n.props["data-testid"] === "command-close")[0].props.onClick(); });
    return canvas;
  };
  it("goes back to the map, by Escape or the close button", async () => {
    expect((await shut("escape")).focus).toHaveBeenCalled();
    expect((await shut("button")).focus).toHaveBeenCalled();
  });
});
