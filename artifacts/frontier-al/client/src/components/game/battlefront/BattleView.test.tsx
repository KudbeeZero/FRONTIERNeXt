import { afterEach, describe, expect, it, vi } from "vitest";
import TestRenderer, { act } from "react-test-renderer";
import { BattleView } from "./BattleView";

let drawn: () => void = () => {};
let lost: () => void = () => {};
let broken = false;
vi.mock("./BattleScene3D", () => ({ default: (props: { onDrawn: () => void; onLost: () => void }) => { if (broken) throw new Error("no context"); drawn = props.onDrawn; lost = props.onLost; return null; } }));
vi.mock("@/hooks/usePrefersReducedMotion", () => ({ usePrefersReducedMotion: () => false }));

const side = { name: "Ada", color: "#22d3ee", power: 62 };
const scene = <BattleView attacker={side} defender={side} travel={0} beat={null} fortLevels={0} outcome={null} />;
const render = async (onReady: () => void) => {
  let root!: TestRenderer.ReactTestRenderer;
  await act(async () => { root = TestRenderer.create(<BattleView {...scene.props} onReady={onReady} />); });
  await act(async () => { await vi.dynamicImportSettled(); });
  return root;
};
const loading = (root: TestRenderer.ReactTestRenderer) => root.root.findAll((n) => n.props["data-testid"] === "battle-loading").length;
const ready = (root: TestRenderer.ReactTestRenderer) => root.root.findAll((n) => typeof n.type === "string" && n.props["data-testid"] === "battle-stage")[0]?.props["data-ready"];
const withWebgl = () => vi.stubGlobal("document", { createElement: () => ({ getContext: () => ({ getExtension: () => null }) }) });

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); broken = false; });
const note = (root: TestRenderer.ReactTestRenderer) => root.root.findAll((n) => n.props["data-testid"] === "battle-flat-note").map((n) => n.children.join(""));

describe("the battlefield before its first frame", () => {
  it("says it is loading, and is not ready until the 3D scene has drawn", async () => {
    withWebgl();
    const onReady = vi.fn(), root = await render(onReady);
    expect(loading(root)).toBe(1);
    expect(onReady).not.toHaveBeenCalled();
    expect(ready(root)).toBeUndefined();
    await act(async () => drawn());
    expect(ready(root)).toBe(true);
    expect(loading(root)).toBe(0);
    expect(onReady).toHaveBeenCalled();
  });
  it("is ready at once where the flat scene is used", async () => {
    vi.stubGlobal("document", { createElement: () => ({ getContext: () => null }) });
    const onReady = vi.fn();
    await render(onReady);
    expect(onReady).toHaveBeenCalled();
  });
});

describe("a 3D scene that is slow or fails", () => {
  it("gives way to the flat scene, saying so, and lets playback start", async () => {
    withWebgl(); vi.useFakeTimers();
    const onReady = vi.fn(), root = await render(onReady);
    await act(async () => { vi.advanceTimersByTime(6_100); });
    expect(loading(root)).toBe(0);
    expect(note(root)[0]).toMatch(/slow/i);
    expect(onReady).toHaveBeenCalled();
  });
  it("falls back when it throws", async () => {
    withWebgl(); broken = true;
    vi.spyOn(console, "error").mockImplementation(() => {});
    const onReady = vi.fn(), root = await render(onReady);
    expect(note(root)[0]).toMatch(/could not/i);
    expect(onReady).toHaveBeenCalled();
    vi.restoreAllMocks();
  });
});

describe("a graphics context lost part way", () => {
  it("gives way to the flat scene and says so, instead of leaving the stage blank", async () => {
    withWebgl();
    const root = await render(() => {});
    await act(async () => { drawn(); });
    await act(async () => { lost(); });
    expect(note(root)).toEqual(["The 3D view stopped: showing the flat one."]);
  });
});
