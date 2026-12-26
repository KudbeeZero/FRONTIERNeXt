import { afterEach, describe, expect, it, vi } from "vitest";
import TestRenderer, { act } from "react-test-renderer";
import { BattleView } from "./BattleView";

let drawn: () => void = () => {};
vi.mock("./BattleScene3D", () => ({ default: (props: { onDrawn: () => void }) => { drawn = props.onDrawn; return null; } }));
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
const withWebgl = () => vi.stubGlobal("document", { createElement: () => ({ getContext: () => ({ getExtension: () => null }) }) });

afterEach(() => vi.unstubAllGlobals());

describe("the battlefield before its first frame", () => {
  it("says it is loading, and is not ready until the 3D scene has drawn", async () => {
    withWebgl();
    const onReady = vi.fn(), root = await render(onReady);
    expect(loading(root)).toBe(1);
    expect(onReady).not.toHaveBeenCalled();
    await act(async () => drawn());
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
