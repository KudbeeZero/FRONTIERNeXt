import { afterEach, describe, expect, it, vi } from "vitest";
import TestRenderer, { act } from "react-test-renderer";
import { BattleTheatre, type BattleTheatreProps } from "./BattleTheatre";

const h = vi.hoisted(() => ({ stage: null as null | { biome?: string; improvements?: unknown }, briefing: {} as { data?: unknown; isError?: boolean }, still: true }));
vi.mock("./BattleView", () => ({ BattleView: (p: typeof h.stage) => { h.stage = p; return null; } }));
vi.mock("./Briefing", () => ({ DebriefCard: () => null, DefenderOrdersView: () => null, NextMovesView: () => null, Timeline: () => null, span: () => "" }));
vi.mock("@/lib/battlefront/useBriefing", () => ({ useBattleBriefing: () => h.briefing, refreshBriefings: () => {} }));
vi.mock("@/lib/battlefront/useTargetIntel", () => ({ useTargetIntel: () => [] }));
vi.mock("@/hooks/useGameState", () => ({ useBuild: () => ({ mutate: () => {} }), useCollectAll: () => ({ mutate: () => {} }) }));
vi.mock("@/hooks/use-toast", () => ({ useToast: () => ({ toast: () => {} }) }));
vi.mock("@/hooks/usePrefersReducedMotion", () => ({ usePrefersReducedMotion: () => h.still }));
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

afterEach(() => { h.stage = null; h.briefing = {}; h.still = true; vi.useRealTimers(); });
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

describe("while the record of a finished battle is on its way", () => {
  const underway = { battleId: "b1", events: [], next: [], startTs: 0, resolveTs: 1, phase: "underway", result: null };
  const element = (status: string) => <BattleTheatre {...({ battle: { ...battle, status, resolveTs: Date.now() + 60_000 }, viewer: { id: "a" }, players: [], parcels: [today], onClose: () => {}, onCounter: () => {} } as unknown as BattleTheatreProps)} />;
  const count = (r: TestRenderer.ReactTestRenderer, id: string) => r.root.findAll((n) => typeof n.type === "string" && n.props["data-testid"] === id).length;

  it("keeps the ground a watched battle was showing, and calls nothing unrecorded", async () => {
    h.briefing = { data: underway };
    const root = await render({ status: "pending", resolveTs: Date.now() + 60_000 });
    await act(async () => { root.update(element("resolved")); });
    expect(h.stage).toMatchObject({ biome: "desert", improvements: today.improvements });
    expect(note(root)).toBe("");
    h.briefing = { data: recorded({ defenceLevel: 2, improvements: [] }) };
    await act(async () => { root.update(element("resolved")); });
    expect(h.stage).toMatchObject({ biome: "forest", improvements: [] });
  });
  it("builds no scene on a guess for a battle opened after it ended", async () => {
    const root = await render();
    expect(h.stage).toBeNull();
    expect(count(root, "battle-loading")).toBe(1);
    expect(note(root)).toBe("");
  });
  it("calls it unrecorded once the server has answered for the finished battle without one", async () => {
    h.briefing = { data: { ...underway, phase: "resolved" } };
    const root = await render();
    expect(h.stage).toMatchObject({ biome: "unrecorded" });
    expect(note(root)).toBe("Terrain and buildings at the time of this battle were not recorded.");
  });
  it("still waits for the picture before playing, however long the record took", async () => {
    vi.useFakeTimers();
    h.still = false;
    const frame = vi.fn(() => 1);
    vi.stubGlobal("requestAnimationFrame", frame);
    vi.stubGlobal("cancelAnimationFrame", () => {});
    const root = await render();
    await act(async () => { vi.advanceTimersByTime(9_000); });
    h.briefing = { data: recorded(null) };
    await act(async () => { root.update(element("resolved")); });
    expect(h.stage).not.toBeNull();
    expect(frame).not.toHaveBeenCalled();
  });
});
