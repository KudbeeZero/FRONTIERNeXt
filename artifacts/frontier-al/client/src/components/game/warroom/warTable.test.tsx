import { afterEach, describe, expect, it, vi } from "vitest";
import TestRenderer, { act } from "react-test-renderer";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { WarTable, type WarTableProps } from "./WarTable";

vi.mock("../battlefront/TacticalMap", () => ({ TacticalMap: () => <div data-testid="tactical-map" /> }));
vi.mock("@/lib/queryClient", () => ({ apiRequest: vi.fn(async () => ({ json: async () => ({ winChance: 0.81, attackerPower: 62, defenderPower: 40 }) })) }));
vi.mock("@/lib/battleForecast", () => ({ buildForecastRequest: () => ({}), forecastFactors: () => [], forecastSummary: () => "server odds", serverErrorText: () => "error" }));
const personal = vi.hoisted(() => ({ value: null as unknown }));
vi.mock("@/lib/personalCommander", () => ({ usePersonalCommander: () => ({ data: { commander: personal.value } }), attackReadiness: () => ({ kind: "officers" }), requestCommanderNaming: () => {} }));
vi.mock("@/lib/battlefront/useTargetIntel", () => ({ useTargetIntel: () => [] }));
const told = vi.hoisted(() => ({ stores: { known: false } as Record<string, unknown> }));
vi.mock("@/lib/battlefront/useBriefing", () => ({
  refreshBriefings: () => {}, useReadiness: () => null,
  useTargetBriefing: (id: string | null) => id && { parcelId: id, stores: told.stores, terrainDefence: 1, radar: false, defenceLevel: 3, improvements: [], strikes: [] },
}));
vi.mock("@/hooks/useGameState", () => ({ useSpecialAttack: () => ({ mutate: () => {}, isPending: false }) }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: () => {} }) }));
vi.mock("@/components/ui/slider", () => ({ Slider: () => <div /> }));

const plot = (id: string, plotId: number, ownerId: string) => ({ id, plotId, ownerId, lat: 0, lng: plotId / 100, biome: "forest", defenseLevel: 3, influence: 10, ironStored: 777, fuelStored: 0, crystalStored: 0, improvements: [] });
const mine = plot("a", 1, "me"), theirs = plot("b", 2, "them");
const officer = (id: string, name: string, lockedUntil = 0) => ({ id, name, attackBonus: 5, defenseBonus: 0, specialAbility: "", tier: "sentinel", lockedUntil });
const player = { id: "me", iron: 500, fuel: 500, crystal: 5, attacksWon: 0, commanders: [officer("c1", "Ada"), officer("c2", "Bo")] };

let keys: ((e: KeyboardEvent) => void)[] = [];
const press = () => { const e = { key: "Escape", defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopImmediatePropagation() {} }; act(() => { [...keys].forEach((k) => k(e as unknown as KeyboardEvent)); }); return e; };
const render = async (over: Partial<WarTableProps> = {}) => {
  keys = [];
  vi.stubGlobal("window", { addEventListener: (t: string, f: (e: KeyboardEvent) => void) => { if (t === "keydown") keys.push(f); }, removeEventListener: (_: string, f: unknown) => { keys = keys.filter((k) => k !== f); } });
  vi.stubGlobal("document", { querySelector: () => null, activeElement: null });
  const props = { player, parcels: [mine, theirs], ownerName: () => "Rival", target: theirs, battles: [], onTarget: vi.fn(), onAttack: vi.fn(), isAttacking: false, onFindLand: () => {}, ...over } as unknown as WarTableProps;
  let root!: TestRenderer.ReactTestRenderer;
  await act(async () => { root = TestRenderer.create(<QueryClientProvider client={new QueryClient()}><WarTable {...props} /></QueryClientProvider>); });
  return { root, props };
};
const all = (r: TestRenderer.ReactTestRenderer, id: string) => r.root.findAll((n) => typeof n.type === "string" && n.props["data-testid"] === id);
const click = async (r: TestRenderer.ReactTestRenderer, id: string) => { await act(async () => { all(r, id)[0].props.onClick(); }); };

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); told.stores = { known: false }; });

describe("the War Table", () => {
  it("starts with choosing an objective, and offers rival plots only", async () => {
    const { root, props } = await render({ target: null });
    expect(all(root, "war-review")[0].props.disabled).toBe(true);
    expect(all(root, "war-pick-1")).toHaveLength(0);
    await click(root, "war-pick-2");
    expect(props.onTarget).toHaveBeenCalledWith("b");
  });

  it("never accepts the player's own plot as the objective", async () => {
    const { root } = await render({ target: mine as never });
    expect(all(root, "war-target")).toHaveLength(0);
  });

  it("does not show stored resources the server did not disclose, even if the plot data holds them", async () => {
    expect(JSON.stringify((await render()).root.toJSON())).not.toContain("777");
    told.stores = { known: true, iron: 123, fuel: 0, crystal: 0 };
    expect(JSON.stringify((await render()).root.toJSON())).toMatch(/123|36/);
  });

  it("starts with the officer the player came with", async () => {
    const { root } = await render({ leaderId: "c2" });
    expect(all(root, "war-leader-c2")[0].props["aria-checked"] ?? all(root, "war-leader-c2")[0].props["aria-pressed"]).toBe(true);
  });

  it("starts with somebody who can lead now, not with an officer who is resting", async () => {
    const resting = officer("c1", "Ada", Date.now() + 9e6);
    const { root } = await render({ player: { ...player, commander: resting, commanders: [resting, officer("c2", "Bo")] } as never });
    expect(all(root, "war-leader-c2")[0].props["aria-checked"]).toBe(true);
    expect(all(root, "war-review")[0].props.disabled).toBe(false);
  });

  it("sends nothing before the confirmation and its countdown, then exactly one attack", async () => {
    const { root, props } = await render();
    expect(all(root, "war-launch")).toHaveLength(0);
    await click(root, "war-review");
    expect(all(root, "war-confirm")).toHaveLength(1);
    expect(props.onAttack).not.toHaveBeenCalled();
    vi.useFakeTimers();
    await click(root, "war-launch");
    expect(props.onAttack).not.toHaveBeenCalled();
    for (let i = 0; i < 5; i++) await act(async () => { vi.advanceTimersByTime(1_000); });
    expect(props.onAttack).toHaveBeenCalledTimes(1);
    expect((props.onAttack as ReturnType<typeof vi.fn>).mock.calls[0].slice(4)).toEqual(["c1", "a"]);
  });

  it("Escape leaves the confirmation, not the place around it", async () => {
    const { root, props } = await render();
    expect(press().defaultPrevented).toBe(false);
    await click(root, "war-review");
    expect(press().defaultPrevented).toBe(true);
    expect(all(root, "war-confirm")).toHaveLength(0);
    expect(props.onAttack).not.toHaveBeenCalled();
  });
});
