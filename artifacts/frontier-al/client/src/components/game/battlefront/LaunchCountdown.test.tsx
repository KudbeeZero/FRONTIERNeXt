import { afterEach, describe, expect, it, vi } from "vitest";
import TestRenderer, { act } from "react-test-renderer";
import { LaunchCountdown } from "./LaunchCountdown";

afterEach(() => vi.unstubAllGlobals());

describe("the launch countdown by keyboard", () => {
  const mount = async () => {
    const launch = { isConnected: true, focus: vi.fn() }, abort = { focus: vi.fn() };
    let onKey: (e: unknown) => void = () => {};
    vi.stubGlobal("document", { activeElement: launch });
    vi.stubGlobal("window", { addEventListener: (_: string, f: typeof onKey) => { onKey = f; }, removeEventListener: () => {} });
    let root!: TestRenderer.ReactTestRenderer;
    await act(async () => { root = TestRenderer.create(<LaunchCountdown remaining={3} plotId={1} onAbort={() => {}} />, { createNodeMock: (el) => ((el.props as Record<string, unknown>)["data-testid"] === "command-countdown" ? { querySelector: () => abort } : null) }); });
    return { root, launch, abort, press: (key: string) => { const e = { key, preventDefault: vi.fn() }; onKey(e); return e; } };
  };
  it("keeps Tab on Abort, so nothing behind it can be reached", async () => {
    const { abort, press } = await mount();
    expect(press("Tab").preventDefault).toHaveBeenCalled();
    expect(abort.focus).toHaveBeenCalled();
  });
  it("gives focus back to where it was when it closes", async () => {
    const { root, launch } = await mount();
    await act(async () => { root.unmount(); });
    expect(launch.focus).toHaveBeenCalled();
  });
});
