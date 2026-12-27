import { afterEach, describe, expect, it, vi } from "vitest";
import TestRenderer, { act } from "react-test-renderer";
import { BattleTheatre, type BattleTheatreProps } from "./BattleTheatre";

const h = vi.hoisted(() => ({ stage: null as null | { biome?: string; improvements?: unknown }, briefing: {} as { data?: unknown; isError?: boolean } }));
vi.mock("./BattleView", () => ({ BattleView: (p: typeof h.stage) => { h.stage = p; return null; } }));
vi.mock("./Briefing", () => ({ DebriefCard: () => null, DefenderOrdersView: () => null, NextMovesView: () => null, Timeline: () => null, span: () => "" }));
vi.mock("@/lib/battlefront/useBriefing", () => ({ useBattleBriefing: () => h.briefing, refreshBriefings: () => {} }));
vi.mock("@/lib/battlefront/useTargetIntel", () => ({ useTargetIntel: () => [] }));
vi.mock("@/hooks/useGameState", () => ({ useBuild: () => ({ mutate: () => {} }), useCollectAll: () => ({ mutate: () => {} }) }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: () => {} }) }));
vi.mock("@/hooks/usePrefersReducedMotion", () => ({ usePrefersReducedMotion: () => true }));
vi.mock("@/hooks/useVisualPrefs", () => ({ useVisualPrefs: () => ({ battleSound: false }) }));
vi.mock("wouter/use-browser-location", () => ({ navigate: () => {} }));

// Since the battle, the plot was turned to desert and given a turret.
const today = { id: "t", plotId: 7, ownerId: "d", biome: "desert", improvements: [{ type: "turret", level: 3 }], lat: 0, lng: 0 };
const battle = { id: "b1", status: "resolved", outcome: "defender_wins", attackerId: "a", defenderId: "d", targetParcelId: "t", sourceParcelId: null, troopsCommitted: 1, resourcesBurned: { iron: 0, fuel: 0 }, crystalBurned: 0, attackerPower: 10, defenderPower: 20, startTs: 0, resolveTs: 1 };
const recorded = (atLaunch: unknown) => ({ battleId: "b1", events: [], next: [], startTs: 0, resolveTs: 1, result: { outcome: "defender_wins", atLaunch, randFactor: 0, attackerPower: 10, defenderPower: 20, spoils: { iron: 0, fuel: 0, crystal: 0 }, influenceDamage: 0, log: [], sequence: { durationMs: 1, biome: "forest", outcome: "defender_wins", beats: [{ kind: "aftermath", startMs: 0, durationMs: 1, caption: "" }] } } });

const render = async (over: Partial<typeof battle> = {}) => {
  const props = { battle: { ...battle, ...over }, viewer: { id: "a" }, players: [], parcels: [today], onClose: () => {}, onCounter: () => {} } as unknown as BattleTheatreProps;
  let root!: TestRenderer.ReactTestRenderer;
  await act(async () => { root = TestRenderer.create(<BattleTheatre {...props} />); });
  return root;
};
const note = (r: TestRenderer.ReactTestRenderer) => r.root.findAll((n) => typeof n.type === "string" && n.props["data-testid"] === "battle-unrecorded").map((n) => n.children.join("")).join("");

afterEach(() => { h.stage = null; h.briefing = {}; });
vi.stubGlobal("document", { activeElement: null });

describe("a finished battle's picture", () => {
  it("stands on the recorded terrain with the recorded works, not today's", async () => {
    h.briefing = { data: recorded({ defenceLevel: 2, improvements: [] }) };
    const root = await render();
    expect(h.stage).toMatchObject({ biome: "forest", improvements: [] });
    expect(note(root)).toBe("");
  });
  it("says what was not recorded instead of showing today's", async () => {
    h.briefing = { data: recorded(null) };
    const root = await render();
    expect(h.stage!.improvements).toBeUndefined();
    expect(note(root)).toBe("Buildings at the time of this battle were not recorded.");
  });
  it("shows neither today's terrain nor works when there is no record at all", async () => {
    h.briefing = { isError: true };
    const root = await render();
    expect(h.stage).toMatchObject({ biome: "unrecorded" });
    expect(h.stage!.improvements).toBeUndefined();
    expect(note(root)).toBe("Terrain and buildings at the time of this battle were not recorded.");
  });
  it("shows the plot as it is while the battle is still running", async () => {
    const root = await render({ status: "pending", resolveTs: Date.now() + 60_000 });
    expect(h.stage).toMatchObject({ biome: "desert", improvements: today.improvements });
    expect(note(root)).toBe("");
  });
});

describe("focus when the playback ends", () => {
  it("returns to the battle, because the button that had it is now disabled", async () => {
    const focus = vi.fn();
    vi.stubGlobal("document", { activeElement: { disabled: true }, body: {} });
    h.briefing = { data: recorded(null) };
    const props = { battle, viewer: { id: "a" }, players: [], parcels: [today], onClose: () => {}, onCounter: () => {} } as unknown as BattleTheatreProps;
    await act(async () => { TestRenderer.create(<BattleTheatre {...props} />, { createNodeMock: () => ({ focus }) }); });
    expect(focus.mock.calls.length).toBeGreaterThan(1);
  });
});
